import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, sep } from "node:path";
import { createProject } from "../cli/project.ts";
import { ensureHandler, loadProject, renameWidget, validate } from "../core/index.ts";
import { addWidget, deleteWidget, parseUi, registry, updateWidget, type Widget } from "../ui-xml/index.ts";

const { window, workspace, commands, Uri } = vscode;
type Document = vscode.TextDocument;
function projectRoot(file: string) {
  let folder = dirname(file);
  while (folder !== dirname(folder)) {
    if (existsSync(join(folder, "cuteforms.json")) || existsSync(join(folder, "qtforms.json"))) return folder;
    folder = dirname(folder);
  }
}

function requireTrust() {
  if (!workspace.isTrusted) throw Error("Open a trusted local project first.");
}

function checkSaved(root: string) {
  for (const doc of workspace.textDocuments) {
    if (doc.uri.scheme !== "file" || !doc.fileName.startsWith(root + sep)) continue;
    if (doc.isDirty) throw Error("Save changes in " + doc.fileName + " and try again.");
    if (!existsSync(doc.fileName) || readFileSync(doc.fileName, "utf8").replace(/^\uFEFF/, "") !== doc.getText())
      throw Error("Reload external changes in " + doc.fileName + " first.");
  }
}

// A clean handler file may already be open when the adapter appends a function.
// Let VS Code reload it via its file watcher, never replace a user buffer.
async function generatedSource(file: string) {
  const snapshot = () => readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const expected = snapshot();
  const source = await workspace.openTextDocument(Uri.file(file));
  if (!source.isDirty && source.getText() !== expected) {
    await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timeout);
        watcher.dispose();
        resolve();
      };
      const watcher = workspace.onDidChangeTextDocument(e => {
        if (e.document === source) finish();
      });
      const timeout = setTimeout(finish, 2000);
    });
  }
  if (source.isDirty || source.getText() !== expected || snapshot() !== expected)
    throw Error("Source changed externally. Reload it and retry navigation.");
  return source;
}

async function save(doc: Document, version: number) {
  if (doc.version !== version) throw Error("Form changed. Retry with the refreshed form.");
  if (doc.isDirty && !(await doc.save())) throw Error("Could not save " + doc.fileName);
  if (doc.version !== version) throw Error("Form changed on save. Retry.");
}

function guarded(fn: () => Promise<unknown>) {
  return async () => {
    try {
      requireTrust();
      await fn();
    } catch (error) {
      void window.showErrorMessage(String(error));
    }
  };
}

async function launch(command: "run" | "preview", selected?: Document) {
  const uri = (window.tabGroups.activeTabGroup.activeTab?.input as {uri?:vscode.Uri})?.uri;
  const file = selected?.fileName ?? uri?.fsPath ?? join(workspace.workspaceFolders?.[0]?.uri.fsPath ?? "", "cuteforms.json");
  const root = projectRoot(file);
  if (!root) throw Error("Open your CuteForms project first.");
  const doc = selected ?? workspace.textDocuments.find(d => d.fileName === file);
  if (doc) await save(doc, doc.version);
  checkSaved(root);
  const project = loadProject(root);
  if (selected && project.ui !== file) throw Error("Open the startup form first.");
  const cli = process.env.QTF_CLI ?? "qtf";
  if (cli !== "qtf" && !isAbsolute(cli)) throw Error("Set QTF_CLI to an absolute executable path.");
  const task = new vscode.Task({type:"cuteforms",command}, vscode.TaskScope.Workspace,
    command, "CuteForms", new vscode.ProcessExecution(cli, command === "preview" ? ["preview","Main"] : ["run"], {cwd:root}));
  await vscode.tasks.executeTask(task);
}

async function create() {
  const parent = await window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:"Choose parent directory"});
  if (!parent?.length) return;
  const name = await window.showInputBox({prompt:"New project name",value:"MyTool"});
  if (!name) return;
  if (!/^[A-Za-z_]\w*(?:-\w+)*$/.test(name)) throw Error("Invalid project name");
  const root = join(parent[0].fsPath, name);
  createProject(root, {empty:true});
  await commands.executeCommand("vscode.openWith", Uri.file(join(root, "forms/Main.ui")), "cuteforms.designer");
}

function page(webview: vscode.Webview, directory: vscode.Uri) {
  webview.options = {enableScripts:true,localResourceRoots:[directory]};
  const asset = (file:string) => webview.asWebviewUri(Uri.joinPath(directory,file));
  const nonce = randomBytes(18).toString("base64");
  return `<!doctype html><html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource};">
    <link rel="stylesheet" href="${asset("designer.css")}">
    </head><body>
    <header><strong>CuteForms</strong><nav></nav><button id="preview">Preview</button><button id="run">▶ Run</button></header>
    <div id="issues" role="alert"></div>
    <main><section><div id="caption"></div><div id="canvas"></div></section><aside></aside></main>
    <footer></footer>
    <script nonce="${nonce}" src="${asset("designer.js")}"></script></body></html>`;
}

function patch(value:unknown):Partial<Widget> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid update");
  for (const [k,v] of Object.entries(value)) {
    if (k === "text" && typeof v === "string" && v.length <= 65536) continue;
    if (["enabled","visible","checked"].includes(k) && typeof v === "boolean") continue;
    if (["x","y","width","height"].includes(k) && Number.isSafeInteger(v) && Math.abs(v)<=32767) continue;
    throw Error("Unsupported widget property " + k);
  }
  return value;
}

function resolve(doc:Document, panel:vscode.WebviewPanel, directory:vscode.Uri, diagnostics:vscode.DiagnosticCollection) {
  requireTrust();
  const view = panel.webview;
  const root = projectRoot(doc.fileName);
  let selection: string | undefined;
  function refresh() {
    let widgets:Widget[] = [], issue = "";
    try {
      widgets = parseUi(doc.getText());
      if (root && !doc.isDirty) validate(root);
    } catch (e) {
      issue = String(e);
    }
    diagnostics.set(doc.uri, issue ? [new vscode.Diagnostic(new vscode.Range(0,0,0,1),issue)] : []);
    void view.postMessage({version:doc.version,widgets,registry,issue,selection});
    selection = undefined;
  }
  const listeners = [
    workspace.onDidChangeTextDocument(e=>{ if(e.document===doc) refresh(); }),
    workspace.onDidSaveTextDocument(d=>{ if(d===doc || root && d.fileName.startsWith(root + sep)) refresh(); }),
    view.onDidReceiveMessage(async m => {
      try {
        requireTrust();
        if (!m || typeof m !== "object") return;
        if (m.action === "ready") return refresh();
        if (m.version !== doc.version) throw Error("Form changed. Retry with the refreshed form.");
        if (m.action === "run" || m.action === "preview") return await launch(m.action,doc);
        const xml = doc.getText();
        const widgets = parseUi(xml);
        const widget = widgets.find(w => w.name === m.name);
        let next:string;
        if (m.action === "add") {
          const meta = registry[m.className];
          if (typeof m.className !== "string" || !meta) throw Error("Unsupported control");
          const pos = patch({x:m.x,y:m.y});
          const stem = m.className[1].toLowerCase()+m.className.slice(2);
          let index = 1;
          while (widgets.some(w=>w.name===stem+index)) ++index;
          selection = stem+index;
          next = addWidget(xml,{className:m.className,name:selection!,editable:true,
            width:meta.width,height:meta.height,text:meta.text,enabled:true,visible:true,checked:false,x:pos.x!,y:pos.y!});
        } else {
          if (!widget?.editable) throw Error("Select an editable widget first.");
          if (m.action === "handler" || m.action === "rename" && root) {
            if (!root) throw Error("Open a form within a CuteForms project.");
            await save(doc,m.version);
            checkSaved(root);
            if (loadProject(root).ui !== doc.fileName) throw Error("Open the startup form first.");
            if (m.action === "rename") {
              if (typeof m.value !== "string") throw Error("Invalid object name");
              renameWidget(root,widget.name,m.value);
              selection = m.value;
              return;
            }
            const location = ensureHandler(root,widget.name);
            const cursor = new vscode.Position(location.line,location.column);
            const source = await generatedSource(location.file);
            await window.showTextDocument(source,{viewColumn:panel.viewColumn,preview:false,selection:new vscode.Range(cursor,cursor)});
            return;
          }
          if (m.action === "delete") next = deleteWidget(xml,widget.name);
          else if (m.action === "rename" && typeof m.value === "string") {
            next = updateWidget(xml,widget.name,{name:m.value});
            selection = m.value;
          } else if (m.action === "update") next = updateWidget(xml,widget.name,patch(m.patch));
          else throw Error("Unsupported editing action");
        }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(xml.length)),next);
        if (!await workspace.applyEdit(edit)) throw Error("Could not apply edit. Retry.");
      } catch (e) {
        selection = undefined;
        refresh();
        void window.showErrorMessage(String(e));
      }
    }),
  ];
  panel.onDidDispose(()=>{listeners.forEach(l=>l.dispose());diagnostics.delete(doc.uri);});
  view.html = page(view,directory);
}

export function activate(context:vscode.ExtensionContext) {
  const diagnostics = vscode.languages.createDiagnosticCollection("cuteforms");
  context.subscriptions.push(diagnostics,
    window.registerCustomEditorProvider("cuteforms.designer",{
      resolveCustomTextEditor(doc,panel){resolve(doc,panel,Uri.joinPath(context.extensionUri,"dist"),diagnostics);}
    }),
    commands.registerCommand("cuteforms.create",guarded(create)),
    commands.registerCommand("cuteforms.run",guarded(()=>launch("run"))),
    commands.registerCommand("cuteforms.preview",guarded(()=>launch("preview"))));
}

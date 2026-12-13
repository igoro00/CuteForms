import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import { createForm, createProject } from "../cli/project.ts";
import { bunFlags, exe, target } from "../cli/flags.ts";
import {
  disconnectHandler, ensureHandler, formOf, inspectProject, prepareRename, readProject, renameTouchesCode, syncFormTypes,
  type BindingIssue, type CodeIssue,
} from "../core/index.ts";
import { addWidget, deleteWidget, moveWidget, newWidget, reorderWidget, setLayout, parseUi, registry, updateWidget, updateWindow, type Widget } from "../ui-xml/index.ts";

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

async function launch(command: "run" | "preview" | "publish", selected?: Document) {
  const uri = (window.tabGroups.activeTabGroup.activeTab?.input as {uri?:vscode.Uri})?.uri;
  const file = selected?.fileName ?? uri?.fsPath ?? join(workspace.workspaceFolders?.[0]?.uri.fsPath ?? "", "cuteforms.json");
  const root = projectRoot(file);
  if (!root) throw Error("Open your CuteForms project first.");
  const doc = selected ?? workspace.textDocuments.find(d => d.fileName === file);
  if (doc) await save(doc, doc.version);
  checkSaved(root);
  const project = readProject(root);
  const form = formOf(root, file);
  if (selected && !form) throw Error("This form is not listed in cuteforms.json.");
  const cli = process.env.QTF_CLI;
  if (cli && !isAbsolute(cli)) throw Error("Set QTF_CLI to an absolute executable path.");
  const args = command === "preview" ? ["preview",form ?? project.startupForm] : command === "publish" ? ["publish","--target",target] : ["run"];
  if (!cli) args.unshift(...bunFlags,join(__dirname,"bin","qtf.mjs"));
  const task = new vscode.Task({type:"cuteforms",command}, vscode.TaskScope.Workspace,
    command, "CuteForms", new vscode.ProcessExecution(cli || "bun", args, {cwd:root}), ["$cuteforms"]);
  if (command === "publish") {
    // Registered before starting, so a fast failure is not missed.
    const ended = vscode.tasks.onDidEndTaskProcess(async e => {
      const definition = e.execution.task.definition;
      if (definition.type !== "cuteforms" || definition.command !== "publish") return;
      ended.dispose();
      if (e.exitCode !== 0) return void window.showErrorMessage("Publish failed. See the CuteForms terminal.");
      const answer = await window.showInformationMessage(`Published ${project.name} to dist/${project.name}.`, "Reveal");
      if (answer) await commands.executeCommand("revealFileInOS", Uri.file(join(root, "dist", project.name, project.name + exe)));
    });
  }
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

/** Add a form to the project of the active file (or the first workspace folder). */
async function addForm(name?: string) {
  const uri = (window.tabGroups.activeTabGroup.activeTab?.input as {uri?:vscode.Uri})?.uri;
  const root = projectRoot(uri?.fsPath ?? join(workspace.workspaceFolders?.[0]?.uri.fsPath ?? "", "cuteforms.json"));
  if (!root) throw Error("Open your CuteForms project first.");
  name ??= await window.showInputBox({prompt:"New form name", value:"Settings",
    validateInput: v => /^[A-Za-z_]\w*$/.test(v) ? undefined : "Use letters, digits and underscores"});
  if (!name) return;
  checkSaved(root);
  const created = createForm(root, name);
  await commands.executeCommand("vscode.openWith", Uri.file(created.ui), "cuteforms.designer");
}

function page(webview: vscode.Webview, directory: vscode.Uri) {
  webview.options = {enableScripts:true,localResourceRoots:[directory]};
  const asset = (file:string) => webview.asWebviewUri(Uri.joinPath(directory,file));
  const nonce = randomBytes(18).toString("base64");
  return `<!doctype html><html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource};">
    <link rel="stylesheet" href="${asset("designer.css")}">
    </head><body>
    <header><strong>CuteForms</strong><nav></nav><button id="preview">Preview</button><button id="publish">Publish</button><button id="run">▶ Run</button></header>
    <div id="issues" role="alert"></div>
    <main><section><div id="caption"></div><div id="frame"><div id="canvas"></div></div></section><aside></aside></main>
    <footer></footer>
    <script nonce="${nonce}" src="${asset("designer.js")}"></script></body></html>`;
}

function patch(value:unknown):Partial<Widget> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid update");
  for (const [k,v] of Object.entries(value)) {
    if (["text","toolTip","placeholderText"].includes(k) && typeof v === "string" && v.length <= 65536) continue;
    if (["enabled","visible","checked","readOnly"].includes(k) && typeof v === "boolean") continue;
    if (["value","minimum","maximum","currentIndex","currentRow"].includes(k) && Number.isInteger(v)) continue;
    if ((k === "items" || k === "columns" || k === "tabs") && Array.isArray(v) && v.every(i => typeof i === "string")) continue;
    if (k === "rows" && Array.isArray(v) && v.every(r => Array.isArray(r) && r.every(i => typeof i === "string"))) continue;
    if (["x","y","width","height"].includes(k) && Number.isSafeInteger(v) && Math.abs(v)<=32767) continue;
    throw Error("Unsupported widget property " + k);
  }
  return value;
}

function resolve(doc:Document, panel:vscode.WebviewPanel, directory:vscode.Uri, diagnostics:vscode.DiagnosticCollection) {
  requireTrust();
  const view = panel.webview;
  const root = projectRoot(doc.fileName);
  let selection: string | string[] | undefined;
  // The project form this document is (Main, Settings, ...), if any.
  const form = () => root ? formOf(root, doc.fileName) : undefined;
  // A deleted widget can still own an event. Do not silently attach its
  // callback to a new control when reusing an automatic name.
  function reservedNames(widgets: Widget[]) {
    const reserved = new Set(widgets.map(w=>w.name));
    const f = form();
    if (root && f) for (const binding of readProject(root, undefined, f).bindings) reserved.add(binding.widget);
    return reserved;
  }
  function freshName(className: string, reserved: Set<string>) {
    const stem = className[1].toLowerCase()+className.slice(2);
    let index = 1;
    while (reserved.has(stem+index)) ++index;
    return stem+index;
  }
  let draftTypes = false;
  let sourceDiagnostics = new Set<string>();
  function syncTypes(xml?: string) {
    if (!root || !workspace.isTrusted) return;
    const generated = join(root,"src","generated");
    const dirty = workspace.textDocuments.find(d=>d.isDirty && dirname(d.fileName)===generated);
    if (dirty) throw Error(`Save or discard changes to ${dirty.fileName} to refresh form types.`);
    syncFormTypes(root,doc.fileName,xml);
    draftTypes = xml !== undefined && doc.isDirty;
  }
  function refresh() {
    let widgets:Widget[] = [], issue = "";
    let problems: BindingIssue[] = [];
    let warnings: CodeIssue[] = [];
    try {
      const xml = doc.getText();
      widgets = parseUi(xml);
      syncTypes(xml);
      const f = root && !doc.isDirty ? form() : undefined;
      if (f) ({ issues: problems, warnings } = inspectProject(root!, f));
    } catch (e) {
      issue = String(e);
    }
    const messages = issue ? [issue] : [...problems, ...warnings].map(p => p.message);
    diagnostics.set(doc.uri, messages.map(message=>new vscode.Diagnostic(new vscode.Range(0,0,0,1),message)));
    // Also mark the code itself, so the Problems entry opens the method.
    const code = new Map<string, vscode.Diagnostic[]>();
    for (const { message, at } of [...problems, ...warnings]) {
      if (!at) continue;
      const pos = new vscode.Position(at.line, at.column);
      code.set(at.file, [...code.get(at.file) ?? [], new vscode.Diagnostic(new vscode.Range(pos, pos.translate(0, 1)), message, vscode.DiagnosticSeverity.Warning)]);
    }
    for (const file of sourceDiagnostics) if (!code.has(file)) diagnostics.delete(Uri.file(file));
    for (const [file, list] of code) diagnostics.set(Uri.file(file), list);
    sourceDiagnostics = new Set(code.keys());
    void view.postMessage({version:doc.version,widgets,registry,issue,problems,warnings:warnings.map(w=>w.message),selection});
    selection = undefined;
  }
  async function rename(root: string, from: string, to: string, reconnect: boolean, version: number) {
    const plan = prepareRename(root, from, to, reconnect, form());
    if (plan.references) {
      const answer = await window.showQuickPick(["Update References", "Cancel"], {
        title: `Rename ${from} to ${to} and update ${plan.references} reference(s) in src/${form()}.ts?`,
      });
      if (answer !== "Update References") return refresh();
    }
    requireTrust();
    if (doc.version !== version) throw Error("Form changed. Retry with the refreshed form.");
    checkSaved(root);
    const before = doc.getText();
    const setForm = async (xml: string) => {
      if (doc.getText() === xml) return;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),xml);
      if (!await workspace.applyEdit(edit) || !await doc.save()) throw Error("Could not save " + doc.fileName);
    };
    // Save the form through VS Code, then write bindings and code.
    await setForm(plan.ui);
    try {
      plan.commit(true, true);
    } catch (error) {
      await setForm(before).catch(() => {});
      throw error;
    }
    selection = to;
    refresh();
  }
  async function navigate(root: string, name: string, restore = false) {
    const location = ensureHandler(root,name,undefined,restore,form());
    const cursor = new vscode.Position(location.line,location.column);
    const source = await generatedSource(location.file);
    refresh();
    await window.showTextDocument(source,{viewColumn:panel.viewColumn,preview:false,selection:new vscode.Range(cursor,cursor)});
  }
  // Another tool (usually Qt Designer) saved the form while designer edits are
  // unsaved. Ask once instead of letting the next save hit a file conflict.
  const watcher = workspace.createFileSystemWatcher(new vscode.RelativePattern(Uri.file(dirname(doc.fileName)), basename(doc.fileName)));
  let asking = false;
  async function externalChange() {
    if (asking || !doc.isDirty || !existsSync(doc.fileName)) return;
    const disk = readFileSync(doc.fileName, "utf8").replace(/^\uFEFF/, "");
    if (disk === doc.getText()) return;
    asking = true;
    try {
      const answer = await window.showWarningMessage(
        `${basename(doc.fileName)} was changed by another program while it has unsaved designer edits.`,
        "Load from Disk", "Keep My Changes");
      if (!answer || !doc.isDirty) return;
      // Activate this form so the revert applies to it.
      panel.reveal(panel.viewColumn, false);
      if (answer === "Keep My Changes") await workspace.fs.writeFile(doc.uri, Buffer.from(doc.getText(), "utf8"));
      await commands.executeCommand("workbench.action.files.revert");
    } finally {
      asking = false;
    }
  }
  const listeners = [
    watcher, watcher.onDidChange(() => void externalChange()),
    workspace.onDidChangeTextDocument(e=>{ if(e.document===doc) refresh(); }),
    workspace.onDidSaveTextDocument(d=>{ if(d===doc || root && d.fileName.startsWith(root + sep)) refresh(); }),
    view.onDidReceiveMessage(async m => {
      try {
        requireTrust();
        if (!m || typeof m !== "object") return;
        if (m.action === "ready") return refresh();
        if (m.version !== doc.version) throw Error("Form changed. Retry with the refreshed form.");
        if (m.action === "run" || m.action === "preview" || m.action === "publish") return await launch(m.action,doc);
        if (m.action === "repair") {
          if (!root || doc.isDirty) throw Error("Save the form before repairing events.");
          checkSaved(root);
          const { project, issues } = inspectProject(root, form());
          const problem = issues.find(({binding:b,kind}) => kind === m.kind && b.widget === m.binding?.widget
            && b.signal === m.binding?.signal && b.handler === m.binding?.handler);
          if (!problem || project.ui !== doc.fileName) throw Error("Binding changed. Review the refreshed form.");
          const { widget, signal, handler } = problem.binding;
          if (m.operation === "disconnect") {
            disconnectHandler(root,widget,signal,handler,form());
            return refresh();
          }
          if (m.operation === "restore" && problem.kind === "missing") return await navigate(root,widget,true);
          if (m.operation === "reconnect" && problem.kind === "orphan") {
            const targets = project.widgets.filter(w=>registry[w.className]?.signal === signal
              && !project.bindings.some(b=>b.widget===w.name)).map(w=>w.name);
            if (!targets.length) throw Error("Add an unbound widget with signal " + signal + " first.");
            const target = await window.showQuickPick(targets,{title:`Reconnect ${handler} from ${widget}`});
            if (!target) return;
            if (doc.version !== m.version || doc.isDirty || !inspectProject(root, form()).issues.some(i =>
                i.kind === "orphan" && i.binding.widget === widget && i.binding.handler === handler && i.binding.signal === signal))
              throw Error("Binding changed. Review the refreshed form.");
            return await rename(root,widget,target,true,m.version);
          }
          throw Error("Unsupported repair");
        }
        const xml = doc.getText();
        const widgets = parseUi(xml);
        const widget = widgets.find(w => w.name === m.name);
        let next:string;
        if (m.action === "window") {
          next = updateWindow(xml,m.patch);
          selection = "";
        } else if (m.action === "add") {
          const meta = registry[m.className];
          if (typeof m.className !== "string" || !meta) throw Error("Unsupported control");
          const pos = patch({x:m.x,y:m.y});
          selection = freshName(m.className, reservedNames(widgets));
          next = addWidget(xml,{...newWidget(m.className,selection!,pos.x!,pos.y!),parent:String(m.parent ?? "")});
        } else if (m.action === "layout") {
          if (typeof m.parent !== "string" || !["","QVBoxLayout","QHBoxLayout","QGridLayout"].includes(m.kind)) throw Error("Invalid layout");
          next = setLayout(xml,m.parent,m.kind);
        } else if (m.action === "reorder") {
          if (!widget?.editable || (m.delta !== 1 && m.delta !== -1)) throw Error("Select a control in a layout first.");
          next = reorderWidget(xml,widget.name,m.delta);
        } else if (m.action === "move") {
          if (!widget?.editable) throw Error("Select an editable widget first.");
          const pos = patch({x:m.x,y:m.y});
          next = moveWidget(xml,widget.name,String(m.parent ?? ""),pos.x!,pos.y!);
        } else if (m.action === "batch") {
          if (!Array.isArray(m.changes) || m.changes.length > 1000) throw Error("Invalid update");
          next = xml;
          for (const c of m.changes) next = updateWidget(next, String(c?.name), patch(c?.patch));
        } else if (m.action === "deleteMany") {
          if (!Array.isArray(m.names) || !m.names.length) throw Error("Select controls first.");
          next = xml;
          for (const name of m.names) next = deleteWidget(next, String(name));
          selection = "";
        } else if (m.action === "duplicate" || m.action === "paste") {
          // Copies get new automatic names and no events; duplicates sit 10 px lower right.
          const sources:Widget[] = m.action === "duplicate"
            ? (Array.isArray(m.names) ? m.names : []).map((n:unknown)=>widgets.find(w=>w.name===n && w.editable)!).filter(Boolean)
            : Array.isArray(m.widgets) ? m.widgets.slice(0,1000) : [];
          if (!sources.length) throw Error("Nothing to paste.");
          const reserved = reservedNames(widgets);
          const offset = m.action === "duplicate" || sources.every(s=>widgets.some(w=>w.x===s?.x && w.y===s?.y)) ? 10 : 0;
          const added:string[] = [];
          next = xml;
          for (const source of sources) {
            if (!source || typeof source.className !== "string" || !registry[source.className]) throw Error("Unsupported control");
            const name = freshName(source.className, reserved);
            reserved.add(name);
            const fields = registry[source.className].properties.map(k=>[k,(source as Record<string,unknown>)[k]]);
            // Keep the group box if this form has it (duplicate, paste into the same form).
            const parent = widgets.some(w=>w.name===source.parent && w.container) ? source.parent : "";
            const copy = {...newWidget(source.className,name,0,0), parent,
              ...patch(Object.fromEntries(fields.filter(([,v])=>v !== undefined))),
              ...patch({x:source.x+offset,y:source.y+offset,width:source.width,height:source.height})};
            next = addWidget(next,copy);
            added.push(name);
          }
          selection = added;
        } else {
          if (!widget?.editable) throw Error("Select an editable widget first.");
          if (m.action === "handler" || m.action === "rename" && root && typeof m.value === "string" &&
              form() && renameTouchesCode(root,widget.name,m.value,form())) {
            if (!root) throw Error("Open a form within a CuteForms project.");
            await save(doc,m.version);
            checkSaved(root);
            if (!form()) throw Error("This form is not listed in cuteforms.json.");
            if (m.action === "rename") {
              if (typeof m.value !== "string") throw Error("Invalid object name");
              return await rename(root,widget.name,m.value,false,m.version);
            }
            return await navigate(root,widget.name);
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
  panel.onDidDispose(()=>{
    listeners.forEach(l=>l.dispose());
    diagnostics.delete(doc.uri);
    for (const file of sourceDiagnostics) diagnostics.delete(Uri.file(file));
    // VS Code can close a discarded draft without another document change.
    if (draftTypes) {
      try { syncTypes(); }
      catch (error) { void window.showErrorMessage(String(error)); }
    }
  });
  view.html = page(view,directory);
}

export function activate(context:vscode.ExtensionContext) {
  const diagnostics = vscode.languages.createDiagnosticCollection("cuteforms");
  context.subscriptions.push(diagnostics,
    window.registerCustomEditorProvider("cuteforms.designer",{
      resolveCustomTextEditor(doc,panel){resolve(doc,panel,Uri.joinPath(context.extensionUri,"dist"),diagnostics);}
    }),
    commands.registerCommand("cuteforms.create",guarded(create)),
    commands.registerCommand("cuteforms.addForm",(name?: string)=>guarded(()=>addForm(name))()),
    commands.registerCommand("cuteforms.run",guarded(()=>launch("run"))),
    commands.registerCommand("cuteforms.preview",guarded(()=>launch("preview"))),
    commands.registerCommand("cuteforms.publish",guarded(()=>launch("publish"))));
}

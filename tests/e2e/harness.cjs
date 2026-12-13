const vscode = require("vscode");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const run = promisify(execFile);
process.env.PATH = process.env.QTF_TEST_PATH;
const temp = process.env.DEMO_DIR;
const root = path.join(temp,"Reader");
const ui = vscode.Uri.file(path.join(root,"forms/Main.ui"));
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn, tries=100) {
  for (let i=0;i<tries;i++) {
    if (fn()) return;
    await pause(100);
  }
  throw Error("Timeout: " + fn);
}
exports.run = async () => {
  const cmd = vscode.commands.executeCommand;
  const open = () => cmd("vscode.openWith",ui,"cuteforms.designer");
  await open();
  const mouse = async action => {
    const {stdout} = await run("node",[path.join(__dirname,"mouse.mjs"),action],{timeout:25000});
    console.log(stdout);
  };
  await mouse("design");
  await waitFor(()=>vscode.window.activeTextEditor?.document.fileName.endsWith("/src/Main.ts"));
  assert.match(fs.readFileSync(ui.fsPath,"utf8"), /<string>Read file<\/string>/);
  const editor = vscode.window.activeTextEditor;
  assert.match(editor.document.getText(),/override async pushButton1_Click\(checked: boolean\)/);
  await waitFor(()=>editor.selection.active.character===4);
  const callback = [
    "const path = await this.lineEdit1.getText();",
    "const contents = await Bun.file(path).text();",
    "await this.textEdit1.setText(contents);",
    'await Bun.write("result.txt", await this.textEdit1.getText());',
    'await Bun.sleep(400);',
    'await this.quit();'
  ].join("\n  ");
  assert(await editor.edit(edit=>edit.insert(editor.selection.active,callback)));
  const binding = path.join(root,"forms/Main.events.json");
  const before = fs.readFileSync(binding,"utf8");
  // Choose a custom method name: replace the override with a typed decorator.
  const text = editor.document.getText();
  const change = new vscode.WorkspaceEdit();
  change.replace(editor.document.uri,new vscode.Range(editor.document.positionAt(0),editor.document.positionAt(text.length)),
    text.replace("{ MainForm }","{ MainForm, events }").replace("override async pushButton1_Click","@events.pushButton1.clicked\n  async readFile"));
  assert(await vscode.workspace.applyEdit(change));
  assert(await editor.document.save());
  assert.equal(fs.readFileSync(binding,"utf8"),before);
  const saved = editor.document.getText();
  const result = path.join(root,"result.txt");
  async function check() {
    await run("xdotool",["search","--sync","--onlyvisible","--name","^Reader$","windowfocus","%1","mousemove","--window","%1","80","36","click","1","key","ctrl+a","type","--delay","15","input.txt"],{timeout:10000});
    await run("xdotool",["search","--onlyvisible","--name","^Reader$","mousemove","--window","%1","80","96","click","1"],{timeout:10000});
    await waitFor(()=>fs.existsSync(result) && fs.readFileSync(result,"utf8")==="Hello from Bun\n");
    fs.unlinkSync(result);
  }
  // Wait for the previous Qt process to exit before looking for another
  // window with the same title. Publishing can finish before the UI closes.
  async function runInEditor() {
    let finished;
    const listener = vscode.tasks.onDidEndTaskProcess(event => {
      if (event.execution.task.definition.type === "cuteforms") finished = event;
    });
    try {
      await cmd("cuteforms.run");
      await check();
      const callbackTime = Date.now();
      await waitFor(()=>finished);
      assert.equal(finished.exitCode,0);
      return callbackTime;
    } finally {
      listener.dispose();
    }
  }
  const elapsed = (await runInEditor()-Number(process.env.STARTED_MS))/1000;
  console.log("First callback seconds",elapsed);
  await open();
  await mouse("again");
  await waitFor(()=>vscode.window.activeTextEditor?.document.fileName.endsWith("/src/Main.ts"));
  assert.equal(vscode.window.activeTextEditor.document.getText(),saved);
  await open();
  await run("bash",[path.join(__dirname,"refine.sh"),ui.fsPath],{timeout:14000});
  const form = await vscode.workspace.openTextDocument(ui);
  await waitFor(()=>form.getText()===fs.readFileSync(ui.fsPath,"utf8"));
  await mouse("refined");
  await runInEditor();
  let published;
  const ended = vscode.tasks.onDidEndTaskProcess(e => { if (e.execution.task.definition.command === "publish") published = e; });
  await cmd("cuteforms.publish");
  await waitFor(()=>published, 600);
  ended.dispose();
  assert.equal(published.exitCode,0);
  const app = run(path.join(root,"dist/Reader/Reader"),[],{cwd:root,timeout:14000,env:{...process.env,PATH:"/usr/bin"}});
  await check();
  await app;
  fs.writeFileSync(path.join(temp,"pass"),"PASS: first callback "+elapsed+"s, repeat navigation, Designer roundtrip, rerun and published callback\n");
};

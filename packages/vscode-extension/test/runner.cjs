const vscode=require("vscode");
const {strict: assert}=require("node:assert");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {readFileSync,writeFileSync}=require("node:fs");
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const cmd=vscode.commands.executeCommand;

async function mouse(action) {
  const {stdout}=await promisify(execFile)("node",[__dirname+"/mouse.mjs",action],{timeout:30000});
  console.log(stdout);
}

exports.run=async function() {
  const root=vscode.workspace.workspaceFolders[0].uri;
  const ui=vscode.Uri.joinPath(root,"forms/Main.ui");
  const source=vscode.Uri.joinPath(root,"src/Main.ts");
  const open=()=>cmd("vscode.openWith",ui,"qtforms.designer");
  await open();
  const doc=await vscode.workspace.openTextDocument(ui);
  await mouse("design");
  console.log(doc.getText());
  assert.match(doc.getText(),/Hello Qt/);
  const design=doc.getText();
  await cmd("undo");
  assert.notEqual(doc.getText(),design);
  await cmd("redo");
  assert.equal(doc.getText(),design);
  assert(await doc.save());
  await cmd("workbench.action.closeActiveEditor");
  await open();
  await mouse("handler");
  const editor=vscode.window.activeTextEditor;
  assert.equal(editor?.document.fileName,source.fsPath);
  assert.match(editor.document.getText(),/export async function pushButton1_Click\(checked: boolean\)/);
  assert.equal(editor.selection.active.character,2);
  assert(await editor.edit(edit=>edit.insert(editor.selection.active,"console.log('body');")));
  await open();
  await mouse("handler");
  assert(editor.document.isDirty);
  assert(!readFileSync(source.fsPath,"utf8").includes("console.log"));
  assert(await editor.document.save());
  const body=editor.document.getText();
  await mouse("handler");
  assert.equal(vscode.window.activeTextEditor.document.fileName,source.fsPath);
  assert.equal(readFileSync(source.fsPath,"utf8"),body);
  await open();
  await pause(500);
  writeFileSync(ui.fsPath,design.replace("pushButton1","external"));
  await pause(2000);
  assert.match(vscode.languages.getDiagnostics(ui).map(d=>d.message).join(" "),/orphan/i);
  console.log("QtForms VSIX integration passed");
};

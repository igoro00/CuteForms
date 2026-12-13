const vscode=require("vscode");
const {strict: assert}=require("node:assert");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {readFileSync,writeFileSync,existsSync,unlinkSync}=require("node:fs");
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
  const open=()=>cmd("vscode.openWith",ui,"cuteforms.designer");
  const main=await vscode.workspace.openTextDocument(source);
  const mainEditor=await vscode.window.showTextDocument(main, {preview:false});
  const end=main.positionAt(main.getText().length);
  assert(await mainEditor.edit(edit=>edit.insert(end,"new Main().label1.")));
  await open();
  const doc=await vscode.workspace.openTextDocument(ui);
  const generated=root.fsPath+"/src/generated/Main.generated.ts";
  const events=root.fsPath+"/forms/Main.events.json";
  const originalEvents=readFileSync(events,"utf8");
  const originalSource=readFileSync(source.fsPath,"utf8");
  await mouse("design");
  console.log("Dragged five controls, resized button and entered text");
  assert(doc.isDirty);
  const liveTypes=readFileSync(generated,"utf8");
  for (const name of ["pushButton1","lineEdit1","label1","checkBox1","textEdit1"])
    assert(liveTypes.includes(`["${name}"]`),`Missing form.${name} before first save`);
  assert.match(liveTypes,/\["label1"\].*"setText"/);
  assert.equal(readFileSync(events,"utf8"),originalEvents);
  assert.equal(readFileSync(source.fsPath,"utf8"),originalSource);
  assert.equal(main.getText(),originalSource+"new Main().label1.");
  const cursor=main.positionAt(main.getText().length);
  const completions=await cmd("vscode.executeCompletionItemProvider",source,cursor,".");
  assert(completions.items.some(item=>(item.label.label??item.label)==="setText"),
    "Expected TypeScript completion for label1.setText before saving the form");
  const cleanup=new vscode.WorkspaceEdit();
  cleanup.delete(source,new vscode.Range(end,cursor));
  assert(await vscode.workspace.applyEdit(cleanup));
  assert.equal(main.getText(),originalSource);
  assert(await main.save());
  console.log("All five typed controls available before save or callback generation");
  // Snapped to the 10 px grid: dropped at x=25 -> 30, resized by +35/+12 -> 160 x 40.
  assert.match(doc.getText(),/<widget class="QPushButton" name="pushButton1">\s*<property name="geometry"><rect><x>30<\/x><y>20<\/y><width>160<\/width><height>40<\/height>/);
  assert.match(doc.getText(),/Hello Qt/);
  const design=doc.getText();
  await cmd("undo");
  assert.notEqual(doc.getText(),design);
  await cmd("redo");
  assert.equal(doc.getText(),design);
  assert(await doc.save());
  await mouse("deleteLabel");
  assert(!doc.getText().includes('name="label1"'));
  assert(!readFileSync(generated,"utf8").includes('["label1"]'));
  await cmd("undo");
  assert.equal(readFileSync(generated,"utf8"),liveTypes);
  await cmd("redo");
  assert(!readFileSync(generated,"utf8").includes('["label1"]'));
  await cmd("undo");
  assert.equal(readFileSync(generated,"utf8"),liveTypes);
  assert(await doc.save());
  console.log("Live label types followed deletion, undo and redo");
  // A control without events or code is renamed like any other property:
  // no save, no disk write behind VS Code, ordinary undo.
  const onDisk=readFileSync(ui.fsPath,"utf8");
  await mouse("renameLabel");
  assert(doc.isDirty);
  assert.match(doc.getText(),/name="status"/);
  assert.equal(readFileSync(ui.fsPath,"utf8"),onDisk);
  assert(readFileSync(generated,"utf8").includes('["status"]'));
  await cmd("undo");
  assert.equal(doc.getText(),onDisk);
  await cmd("redo");
  assert(await doc.save());
  assert.match(readFileSync(ui.fsPath,"utf8"),/name="status"/);
  await cmd("undo");
  assert(await doc.save());
  assert.equal(readFileSync(ui.fsPath,"utf8"),onDisk);
  console.log("Unbound rename stayed an undoable form edit");
  await mouse("choices");
  const widgetXml=name=>doc.getText().match(new RegExp('<widget class="\\w+" name="'+name+'">[\\s\\S]*?</widget>'))?.[0]??"";
  assert.match(widgetXml("comboBox1"),/<property name="currentIndex"><number>0<\/number>[\s\S]*<item><property name="text"><string>Rot<\/string><\/property><\/item>\n<item><property name="text"><string>Grün &amp; &lt;Blau&gt;<\/string>/);
  assert.match(widgetXml("spinBox1"),/<property name="minimum"><number>0<\/number>[\s\S]*<property name="maximum"><number>99<\/number>[\s\S]*<property name="value"><number>7<\/number>/);
  assert.match(widgetXml("progressBar1"),/<property name="maximum"><number>100<\/number>/);
  assert.equal(widgetXml("listWidget1").match(/<item>/g)?.length,3);
  assert.match(widgetXml("tableWidget1"),/<row\/>\n<row\/>\n<column><property name="text"><string>Column 1<\/string><\/property><\/column>\n<column>[\s\S]*<item row="0" column="0"><property name="text"><string>Ala<\/string>[\s\S]*<item row="1" column="1"><property name="text"><string>&lt;x&gt;<\/string>/);
  assert.match(readFileSync(generated,"utf8"),/\["comboBox1"\].*"setItems"/);
  assert(await doc.save());
  console.log("Combo box items, spin box value and progress bar edited in the designer");
  const geom=name=>widgetXml(name).match(/<x>(-?\d+)<\/x><y>(-?\d+)<\/y>/)?.slice(1).map(Number);
  await mouse("multiMove");
  assert.deepEqual([geom("comboBox1"),geom("spinBox1"),geom("progressBar1")],[[340,270],[340,320],[300,360]]);
  const moved=doc.getText();
  await mouse("duplicate");
  assert.deepEqual([geom("comboBox2"),geom("spinBox2")],[[350,280],[350,330]]);
  assert.match(widgetXml("comboBox2"),/<string>Grün &amp; &lt;Blau&gt;<\/string>/);
  await cmd("undo");
  assert.equal(doc.getText(),moved);
  await mouse("clipboard");
  assert.deepEqual(geom("listWidget2"),[310,420]);
  assert.equal(widgetXml("listWidget2").match(/<item>/g)?.length,3);
  await mouse("band");
  assert(!/name="comboBox1"|name="spinBox1"/.test(doc.getText()));
  assert.match(doc.getText(),/name="progressBar1"/);
  await cmd("undo");
  assert.match(doc.getText(),/name="comboBox1"[\s\S]*name="spinBox1"/);
  assert(await doc.save());
  console.log("Multi-selection move, arrow nudge, duplicate, undo, copy/paste and band delete passed");
  // Nesting: which widget element directly contains `name`.
  const parentOf=(text,name)=>{
    const stack=[];
    for(const m of text.matchAll(/<widget\b[^>]*name="([^"]+)"[^>]*?(\/?)>|<\/widget>/g)){
      if(!m[1]){stack.pop();continue;}
      if(m[1]===name) return stack.at(-1);
      if(!m[2]) stack.push(m[1]);
    }
  };
  await mouse("groupIn");
  assert.equal(parentOf(doc.getText(),"label2"),"groupBox1");
  assert.deepEqual(geom("label2"),[40,50]);
  assert.match(widgetXml("groupBox1"),/<property name="title"><string>GroupBox<\/string>/);
  const inside=doc.getText();
  await mouse("groupOut");
  assert.equal(parentOf(doc.getText(),"label2"),"Main");
  await cmd("undo");
  assert.equal(doc.getText(),inside);
  assert(await doc.save());
  console.log("Group box: drop into, drag out, undo passed");
  await mouse("tabs");
  const tabsXml=doc.getText();
  assert.equal(parentOf(tabsXml,"checkBox2"),"tab2");
  assert.deepEqual(["tab1","tab2","tab3"].map(n=>parentOf(tabsXml,n)),["tabWidget1","tabWidget1","tabWidget1"],
    tabsXml.slice(tabsXml.indexOf('name="tabWidget1"'), tabsXml.indexOf('name="tabWidget1"')+900));
  assert.match(tabsXml,/<attribute name="title"><string>Sieć &amp; Co<\/string><\/attribute>/);
  assert.match(tabsXml,/<widget class="QTabWidget" name="tabWidget1">[\s\S]*?<property name="currentIndex"><number>0<\/number>/);
  assert.match(readFileSync(generated,"utf8"),/\["tabWidget1"\].*"setTabs"/);
  assert(await doc.save());
  console.log("Tab widget: switch page, drop onto a page, add a page passed");
  // Qt Designer saves while the designer has unsaved edits: keep ours, then load theirs.
  async function conflict(choice) {
    const edit=new vscode.WorkspaceEdit();
    const at=doc.getText().indexOf("Ogólne</string>");
    assert(at>0);
    edit.insert(ui,doc.positionAt(at),"Mine ");
    assert(await vscode.workspace.applyEdit(edit));
    assert(doc.isDirty);
    const theirs=readFileSync(ui.fsPath,"utf8").replace("Ogólne</string>","Theirs</string>");
    writeFileSync(ui.fsPath,theirs);
    await mouse("notify:"+choice);
    for(let i=0;i<50 && doc.isDirty;i++) await pause(100);
    assert(!doc.isDirty);
    return theirs;
  }
  await conflict("Keep My Changes");
  assert.match(doc.getText(),/<string>Mine Ogólne<\/string>/);
  assert.equal(readFileSync(ui.fsPath,"utf8"),doc.getText());
  const theirs=await conflict("Load from Disk");
  assert.equal(doc.getText(),theirs);
  console.log("External save during unsaved edits: keep mine and load from disk passed");
  await mouse("window");
  const resized=doc.getText();
  assert.match(resized,/<string>Reader &amp; Writer<\/string>/);
  assert.match(resized,/<width>544<\/width><height>414<\/height>/);
  assert.match(resized,/<width>380<\/width><height>0<\/height>/);
  await cmd("undo");
  assert.match(doc.getText(),/<width>520<\/width><height>450<\/height>/);
  await cmd("redo");
  assert.equal(doc.getText(),resized);
  assert(await doc.save());
  await cmd("workbench.action.closeActiveEditor");
  await open();
  assert.equal((await vscode.workspace.openTextDocument(ui)).getText(),resized);
  const cli=promisify(execFile);
  const marker=root.fsPath+"/executed";
  writeFileSync(root.fsPath+"/src/start.ts", 'throw new Error(await Bun.write("executed","preview ran code"));');
  await cmd("cuteforms.preview");
  await pause(2500);
  const {stdout}=await cli(process.env.QTF_TEST_XDO,["search","--sync","--onlyvisible","--name","^Reader & Writer$"],{timeout:10000});
  const geometry=await cli(process.env.QTF_TEST_XDO,["getwindowgeometry",stdout.trim()]);
  assert.match(geometry.stdout,/544x414/);
  console.log("Window title, constraints, drag, undo, redo, reopen and installed native preview passed");
  assert(!existsSync(marker));
  await cli(process.env.QTF_TEST_XDO,["windowclose",stdout.trim()]);
  await pause(500);
  await mouse("handler");
  const editor=vscode.window.activeTextEditor;
  assert.equal(editor?.document.fileName,source.fsPath);
  assert.match(editor.document.getText(),/  override async pushButton1_Click\(checked: boolean\): Promise<void> \{/);
  assert.equal(editor.selection.active.character,4);
  assert(await editor.edit(edit=>edit.insert(editor.selection.active,"console.log('body'); await this.pushButton1.setText('ok');")));
  await open();
  await mouse("handler");
  assert(editor.document.isDirty);
  assert(!readFileSync(source.fsPath,"utf8").includes("console.log"));
  assert(await editor.document.save());
  const body=editor.document.getText();
  const types=readFileSync(generated,"utf8");
  unlinkSync(generated);
  await mouse("handler");
  assert.equal(vscode.window.activeTextEditor.document.fileName,source.fsPath);
  assert.equal(readFileSync(source.fsPath,"utf8"),body);
  assert.equal(readFileSync(generated,"utf8"),types);
  await open();
  await mouse("rename");
  const renamed=readFileSync(ui.fsPath,"utf8");
  assert.match(renamed,/name="renamedButton"/);
  assert.match(readFileSync(root.fsPath+"/forms/Main.events.json","utf8"),/renamedButton/);
  assert.equal(readFileSync(source.fsPath,"utf8"),body.replaceAll("pushButton1","renamedButton"));
  assert.match(readFileSync(root.fsPath+"/forms/Main.events.json","utf8"),/Main\.renamedButton_Click/);
  writeFileSync(ui.fsPath,renamed.replace("renamedButton","external"));
  await pause(2000);
  assert.match(vscode.languages.getDiagnostics(ui).map(d=>d.message).join(" "),/orphan/i);
  assert(readFileSync(generated,"utf8").includes('["external"]'));
  await mouse("reconnect");
  assert.equal(readFileSync(source.fsPath,"utf8"),body.replaceAll("pushButton1","external"));
  assert.equal(vscode.languages.getDiagnostics(ui).length,0);
  async function removeCallback() {
    const sourceDoc=await vscode.workspace.openTextDocument(source);
    const change=new vscode.WorkspaceEdit();
    const text=sourceDoc.getText();
    change.delete(source,new vscode.Range(sourceDoc.positionAt(text.indexOf("  override async")),sourceDoc.positionAt(text.lastIndexOf("}"))));
    assert(await vscode.workspace.applyEdit(change));
    assert(await sourceDoc.save());
    await pause(300);
    assert.match(vscode.languages.getDiagnostics(ui).map(d=>d.message).join(" "),/Missing handler/);
  }
  await removeCallback();
  await mouse("restore");
  assert.equal(vscode.window.activeTextEditor.document.fileName,source.fsPath);
  assert.match(readFileSync(source.fsPath,"utf8"),/override async external_Click\(checked: boolean\)/);
  await open();
  await removeCallback();
  const beforeDisconnect=readFileSync(source.fsPath,"utf8");
  await mouse("disconnect");
  assert.equal(readFileSync(source.fsPath,"utf8"),beforeDisconnect);
  assert.deepEqual(JSON.parse(readFileSync(root.fsPath+"/forms/Main.events.json","utf8")).bindings,[]);
  assert.equal(vscode.languages.getDiagnostics(ui).length,0);
  console.log("Rename references, reconnect, restore and disconnect passed");
  await cmd("workbench.action.closeAllEditors");
  const complex=readFileSync(__dirname+"/../../../tests/qt-roundtrip/Complex.ui","utf8");
  const extra=vscode.Uri.joinPath(root,"Complex.ui");
  writeFileSync(extra.fsPath,complex);
  await cmd("vscode.openWith",extra,"cuteforms.designer");
  const complexDoc=await vscode.workspace.openTextDocument(extra);
  await mouse("complex");
  assert(await complexDoc.save());
  assert.equal(readFileSync(extra.fsPath,"utf8"),complex.replace("<x>12</x>","<x>20</x>"));
  // Add Form: a second form with its own class file, events and handler.
  await cmd("workbench.action.closeAllEditors");
  const mainSource=readFileSync(source.fsPath,"utf8");
  await cmd("cuteforms.addForm","Settings");
  await pause(500);
  await mouse("secondForm");
  const settingsSource=vscode.Uri.joinPath(root,"src/Settings.ts");
  for(let i=0;i<50 && vscode.window.activeTextEditor?.document.fileName!==settingsSource.fsPath;i++) await pause(100);
  assert.equal(vscode.window.activeTextEditor?.document.fileName,settingsSource.fsPath);
  assert.match(vscode.window.activeTextEditor.document.getText(),/export default class Settings extends SettingsForm \{\n  override async pushButton1_Click\(checked: boolean\): Promise<void> \{/);
  assert.deepEqual(JSON.parse(readFileSync(root.fsPath+"/forms/Settings.events.json","utf8")).bindings,
    [{widget:"pushButton1",signal:"clicked(bool)",handler:"Settings.pushButton1_Click"}]);
  assert.equal(readFileSync(source.fsPath,"utf8"),mainSource);
  assert.match(readFileSync(root.fsPath+"/cuteforms.json","utf8"),/"Settings": \{\s*"ui": "forms\/Settings.ui"/);
  await cmd("workbench.action.closeAllEditors");
  console.log("Add Form: second form, double-click handler in src/Settings.ts passed");
  // A failing handler is reported in Problems at the user's line and in a
  // native dialog; the application keeps running and exits normally.
  writeFileSync(root.fsPath+"/src/start.ts",'import { start } from "./generated/runtime";\nawait start(() => import("./generated/registry"));\n');
  const sourceDoc=await vscode.workspace.openTextDocument(source);
  const failing=new vscode.WorkspaceEdit();
  failing.replace(source,new vscode.Range(sourceDoc.positionAt(0),sourceDoc.positionAt(sourceDoc.getText().length)),
    'import { MainForm } from "./generated/Main.generated";\n\nexport default class Main extends MainForm {\n'+
    '  override async onShown() {\n    setTimeout(() => this.quit(), 2500);\n    throw new Error("Broken on purpose");\n  }\n'+
    '  override async label_Clik() {}\n}\n');
  assert(await vscode.workspace.applyEdit(failing));
  assert(await sourceDoc.save());
  let finished;
  const ended=vscode.tasks.onDidEndTaskProcess(e=>{ if(e.execution.task.definition.command==="run") finished=e; });
  await cmd("cuteforms.run");
  await cli(process.env.QTF_TEST_XDO,["search","--sync","--onlyvisible","--name","^Error in onShown$"],{timeout:10000});
  for(let i=0;i<100 && !finished;i++) await pause(100);
  ended.dispose();
  assert.equal(finished?.exitCode,0);
  let problem;
  for(let i=0;i<50 && !problem;i++){
    problem=vscode.languages.getDiagnostics(source).find(d=>d.message.includes("Broken on purpose"));
    if(!problem) await pause(100);
  }
  assert(problem,"Expected the runtime error in Problems: "+JSON.stringify(vscode.languages.getDiagnostics().map(([u,d])=>[u.fsPath,d.map(x=>x.message)])));
  assert.equal(problem.message,"onShown: Broken on purpose");
  assert.equal(problem.range.start.line,5);
  const typo=vscode.languages.getDiagnostics(source).find(d=>d.message.includes("Unknown override label_Clik"));
  assert(typo && typo.severity===vscode.DiagnosticSeverity.Warning && typo.range.start.line===7,"Expected a located typo warning");
  console.log("Runtime error and override typo reported in Problems; app kept running");
  console.log("CuteForms VSIX integration passed");
};

// Playwright drives actual input in the workbench. VS Code hosts the webview in
// another renderer process, so read its layout from its own DevTools target.
import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
import {strict as assert} from "node:assert";
import {setTimeout as delay} from "node:timers/promises";
const port=readFileSync(process.env.QTF_TEST_PROFILE+"/DevToolsActivePort","utf8").split("\n")[0];
const endpoint="http://127.0.0.1:"+port;
const browser=await chromium.connectOverCDP(endpoint);
const page=browser.contexts()[0].pages()[0];
try{
 const frame=page.locator("iframe.webview").first();
 await frame.waitFor({timeout:5000});
 const bounds=await frame.boundingBox();
 const info=await fetch(endpoint+"/json/list").then(r=>r.json());
 const target=info.find(t=>t.type==="iframe" && t.url.includes("cuteforms-local.cuteforms"));
 const ws=new WebSocket(target.webSocketDebuggerUrl);
 await new Promise(resolve=>ws.onopen=resolve);
 async function point(selector,x,y){
   const expr='document.querySelector("iframe")?.contentDocument?.querySelector('+JSON.stringify(selector)+')?.getBoundingClientRect().toJSON()';
   for(let i=0;i<50;i++){
     ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression:expr,returnByValue:true}}));
     const r=await new Promise(resolve=>ws.onmessage=m=>resolve(JSON.parse(m.data)));
     const box=r.result.result.value;
     if (box?.width) return [bounds.x+box.x+(x??box.width/2),bounds.y+box.y+(y??box.height/2)];
     await delay(100);
   }
   throw Error("No matching webview control: "+selector);
 }
 const mouse=page.mouse;
 const button="[data-widget=pushButton1]";
 if(process.argv[2]==="design"){
   let y=20;
   for(const tool of ["QPushButton","QLineEdit","QLabel","QCheckBox","QTextEdit"]){
     await mouse.move(...await point("[data-tool="+tool+"]"));await mouse.down();
     await mouse.move(...await point("#canvas",25,y),{steps:16});await mouse.up();
     await delay(300);
     await point("[data-widget="+tool[1].toLowerCase()+tool.slice(2)+"1]");
     y+=50;
   }
   await mouse.click(...await point(button));
   const [x0,y0]=await point(".resize");
   await mouse.move(x0,y0);await mouse.down();await mouse.move(x0+35,y0+12,{steps:10});await mouse.up();
   await delay(300);
   const [x1,y1]=await point(".resize");
   assert(x1>x0 && y1>y0);
   await mouse.click(...await point("[name=text]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("Hello Qt");await page.keyboard.press("Enter");
 }else if(process.argv[2]==="window"){
   await mouse.click(...await point("#canvas",330,70));
   for (const [name,value] of [["windowTitle","Reader & Writer"],["minimumWidth","380"],["maximumHeight","450"],["width","520"]]){
     await mouse.click(...await point(`[name=${name}]`));
     await page.keyboard.press("Control+a");
     await page.keyboard.insertText(value);
     await page.keyboard.press("Enter");
     await delay(250);
   }
   const [x,y]=await point("[data-edge=corner]");
   await mouse.move(x,y);await mouse.down();await mouse.move(x+24,y-36,{steps:10});await mouse.up();
 }else if(process.argv[2]==="choices"){
   let y=260;
   for(const tool of ["QComboBox","QSpinBox","QProgressBar","QListWidget","QTableWidget"]){
     await mouse.move(...await point("[data-tool="+tool+"]"));await mouse.down();
      // Keep the table away from the list and the bottom resize handle.
      const drop=tool==="QTableWidget"?[520,370]:[300,y];
      await mouse.move(...await point("#canvas",...drop),{steps:16});await mouse.up();
      await point("[data-widget="+tool[1].toLowerCase()+tool.slice(2)+"1]");
     y+=50;
   }
   await mouse.click(...await point("[data-widget=comboBox1]"));
   await mouse.click(...await point("textarea[name=items]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("Rot\nGrün & <Blau>");await page.keyboard.press("Control+Enter");
   await delay(300);
   await mouse.click(...await point("[data-widget=tableWidget1]",20,10));
   await mouse.click(...await point("textarea[name=rows]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("Ala | 7\n | <x>");await page.keyboard.press("Control+Enter");
   await delay(300);
   await mouse.click(...await point("[data-widget=spinBox1]"));
   await mouse.click(...await point("input[name=value]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("7");await page.keyboard.press("Enter");
 }else if(process.argv[2]==="multiMove"){
   await mouse.click(...await point("[data-widget=comboBox1]"));
   await page.keyboard.down("Control");
   await mouse.click(...await point("[data-widget=spinBox1]"));
   await page.keyboard.up("Control");
   const [x,y]=await point("[data-widget=comboBox1]");
   await mouse.move(x,y);await mouse.down();await mouse.move(x+40,y,{steps:10});await mouse.up();
   await delay(400);
   await page.keyboard.press("ArrowDown");
 }else if(process.argv[2]==="duplicate"){
   await page.keyboard.press("Control+d");
 }else if(process.argv[2]==="clipboard"){
   await mouse.click(...await point("[data-widget=listWidget1]"));
   await page.keyboard.press("Control+c");
   await delay(200);
   await page.keyboard.press("Control+v");
 }else if(process.argv[2]==="band"){
   const [x,y]=await point("#canvas",260,250);
   await mouse.move(x,y);await mouse.down();await mouse.move(x+260,y+95,{steps:10});await mouse.up();
   await delay(200);
   await page.keyboard.press("Delete");
 }else if(process.argv[2]==="groupIn"){
   for(const [tool,x,y] of [["QGroupBox",20,340],["QLabel",60,390]]){
     await mouse.move(...await point("[data-tool="+tool+"]"));await mouse.down();
     await mouse.move(...await point("#canvas",x,y),{steps:16});await mouse.up();
     await delay(400);
   }
 }else if(process.argv[2]==="groupOut"){
   const [x,y]=await point("[data-widget=label2]");
   const [tx,ty]=await point("#canvas",300,200);
   await mouse.move(x,y);await mouse.down();await mouse.move(tx,ty,{steps:12});await mouse.up();
 }else if(process.argv[2]==="tabs"){
   await mouse.move(...await point("[data-tool=QTabWidget]"));await mouse.down();
   await mouse.move(...await point("#canvas",400,20),{steps:16});await mouse.up();
   await delay(400);
   await mouse.click(...await point("[data-widget=tabWidget1] [data-tab='1']"));
   await delay(400);
   await mouse.move(...await point("[data-tool=QCheckBox]"));await mouse.down();
   await mouse.move(...await point("#canvas",420,80),{steps:16});await mouse.up();
   await delay(400);
   await mouse.click(...await point("[data-widget=tabWidget1] [data-tab='0']"));
   await delay(400);
   await mouse.click(...await point("textarea[name=tabs]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("Ogólne\nSieć & Co\nTrzecia");await page.keyboard.press("Control+Enter");
 }else if(process.argv[2].startsWith("notify:")){
   await page.locator(".notifications-toasts").getByRole("button",{name:process.argv[2].slice(7)}).click({timeout:10000});
 }else if(process.argv[2]==="secondForm"){
   await mouse.move(...await point("[data-tool=QPushButton]"));await mouse.down();
   await mouse.move(...await point("#canvas",40,40),{steps:16});await mouse.up();
   await delay(400);
   await mouse.dblclick(...await point("[data-widget=pushButton1]"));
 }else if(process.argv[2]==="layout"){
   const group=async()=>{ await mouse.click(...await point("#canvas",200,346)); await delay(300); };
   await group();
   await mouse.click(...await point("[data-layout=QVBoxLayout]"));
   await delay(400);
   await mouse.move(...await point("[data-tool=QPushButton]"));await mouse.down();
   await mouse.move(...await point("#canvas",60,450),{steps:16});await mouse.up();
   await delay(400);
   await mouse.click(...await point("[data-widget=pushButton2]"));
   await mouse.click(...await point("aside .layouts button"));
   await delay(400);
 }else if(process.argv[2]==="breakLayout"){
   await mouse.click(...await point("#canvas",200,346));
   await delay(300);
   await mouse.click(...await point("[data-layout=break]"));
 }else if(process.argv[2]==="renameLabel"){
   await mouse.click(...await point("[data-widget=label1]"));
   await mouse.click(...await point("[name=name]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("status");await page.keyboard.press("Enter");
 }else if(process.argv[2]==="deleteLabel"){
   await mouse.click(...await point("[data-widget=label1]"));
   await page.keyboard.press("Delete");
 }else if(process.argv[2]==="complex"){
   const [x,y]=await point("[data-widget=run]");
   await mouse.move(x,y);
   await mouse.down();
   await mouse.move(x+8,y,{steps:8});
   await mouse.up();
 }else if(process.argv[2]==="rename"){
   await mouse.click(...await point(button));
   await mouse.click(...await point("[name=name]"));
   await page.keyboard.press("Control+a");await page.keyboard.insertText("renamedButton");await page.keyboard.press("Enter");
   await page.locator(".quick-input-widget").getByText("Update References",{exact:true}).click({timeout:5000});
 }else if(process.argv[2]==="reconnect"){
   await mouse.click(...await point("[data-repair=reconnect]"));
   await page.locator(".quick-input-widget").getByText("external",{exact:true}).click({timeout:5000});
   await page.locator(".quick-input-widget").getByText("Update References",{exact:true}).click({timeout:5000});
 }else if(process.argv[2]==="restore" || process.argv[2]==="disconnect"){
   await mouse.click(...await point("[data-repair="+process.argv[2]+"]"));
 }else{
   await mouse.dblclick(...await point(button));
 }
 await delay(1200);
 ws.close();
}finally{
 await page.screenshot({path:process.env.QTF_TEST_PROFILE+"/result.png"});
 await browser.close();
}

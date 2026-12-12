import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import {readFileSync} from "node:fs";
const port = readFileSync(process.env.DEMO_DIR+"/user/DevToolsActivePort","utf8").split("\n")[0];
const endpoint = "http://127.0.0.1:"+port;
const browser = await chromium.connectOverCDP(endpoint);
const page = browser.contexts()[0].pages()[0];
const action = process.argv[2];

// Electron puts webviews in a separate renderer. Read bounds there, but use
// real pointer and keyboard input against the top-level VS Code window.
async function bounds(selector) {
  for (let i=0;i<50;i++) {
    await sleep(100);
    const targets = await fetch(endpoint+"/json/list").then(r=>r.json());
    const frame = targets.find(t=>t.type==="iframe" && t.url.includes("cuteforms-local"));
    if (!frame) continue;
    const rect = await new Promise(resolve=>{
      const ws = new WebSocket(frame.webSocketDebuggerUrl);
      const expression = 'document.querySelector("iframe")?.contentDocument?.querySelector('+
        JSON.stringify(selector)+')?.getBoundingClientRect()?.toJSON()';
      ws.onopen = ()=>ws.send(JSON.stringify({id:1,method:"Runtime.evaluate",params:{expression,returnByValue:true}}));
      ws.onmessage = m=>{resolve(JSON.parse(m.data).result?.result?.value);ws.close()};
      ws.onerror = ()=>resolve(null);
    });
    if (rect?.width) {
      const offset = await page.locator("iframe.webview").first().boundingBox();
      if (offset) return {...rect,x:offset.x+rect.x,y:offset.y+rect.y};
    }
  }
  throw Error("Missing "+selector);
}
async function point(selector) {
  const b = await bounds(selector);
  return [b.x+b.width/2,b.y+b.height/2];
}
async function drop(tool, name, x, y) {
  const origin = await bounds("#canvas");
  await page.mouse.move(...await point("[data-tool="+tool+"]"));
  await page.mouse.down();
  await page.mouse.move(origin.x+x,origin.y+y,{steps:20});
  await page.mouse.move(origin.x+x,origin.y+y);
  await page.mouse.up();
  const actual = await bounds("[data-widget="+name+"]");
  assert(Math.abs(actual.x-origin.x-x)<2 && Math.abs(actual.y-origin.y-y)<2);
}
try {
  if (action==="design") {
    await drop("QLineEdit","lineEdit1",20,20);
    await drop("QTextEdit","textEdit1",20,140);
    await drop("QPushButton","pushButton1",20,80);
    await sleep(350);
    await page.mouse.click(...await point("input[name=text]"));
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("Read file");
    await page.keyboard.press("Enter");
    await sleep(250);
    await page.screenshot({path:process.env.DEMO_DIR+"/editor.png"});
  }
  if (action==="refined") {
    const field = await bounds("[data-widget=lineEdit1]");
    assert.equal(field.x-(await bounds("#canvas")).x,30);
  } else {
    await page.mouse.dblclick(...await point("[data-widget=pushButton1]"));
  }
} catch (error) {
  await page.screenshot({path:process.env.DEMO_DIR+"/error.png"});
  throw error;
} finally {
  await browser.close();
}

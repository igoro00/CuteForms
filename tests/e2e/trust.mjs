import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const port = readFileSync(process.env.PROFILE+"/user/DevToolsActivePort","utf8").split("\n")[0];
const browser = await chromium.connectOverCDP("http://127.0.0.1:"+port);
try {
  const page = browser.contexts()[0].pages()[0] || await browser.contexts()[0].waitForEvent("page");
  await page.waitForTimeout(5000);

  await page.getByText(/No, I don.t trust/).first().click({timeout:6000});
  await page.waitForFunction(()=>document.body.innerText.includes("Restricted Mode"),null,{timeout:10000});
  await page.waitForTimeout(1000);
  const targets = await fetch("http://127.0.0.1:"+port+"/json/list").then(r=>r.json());
  assert(!targets.some(t=>t.url.includes("cuteforms-local")));
  console.log("Restricted Mode left the installed CuteForms webview inactive");
} finally {
  await browser.close();
}

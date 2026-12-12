import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const port = readFileSync(process.env.PROFILE+"/user/DevToolsActivePort","utf8").split("\n")[0];
const browser = await chromium.connectOverCDP("http://127.0.0.1:"+port);
try {
  const page = browser.contexts()[0].pages()[0] || await browser.contexts()[0].waitForEvent("page");
  // Some releases open untrusted folders directly in Restricted Mode.
  const decline = page.getByText(/No, I don.t trust|Open in Restricted Mode/i).first();
  const restricted = page.getByText("Restricted Mode", {exact:true}).first();
  await decline.or(restricted).first().waitFor({timeout:15000});
  if (await decline.isVisible()) await decline.click();
  await restricted.waitFor({timeout:10000});
  await page.locator(".monaco-editor .view-lines").getByText(/QWidget/).first().waitFor({timeout:10000});
  const targets = await fetch("http://127.0.0.1:"+port+"/json/list").then(r=>r.json());
  assert(!targets.some(t=>t.url.includes("cuteforms-local")));
  console.log("Restricted Mode left the installed CuteForms webview inactive");
} catch (error) {
  for (const [index, page] of browser.contexts()[0].pages().entries())
    await page.screenshot({path:`${process.env.PROFILE}/trust-${index}.png`});
  throw error;
} finally {
  await browser.close();
}

import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Bun handles split UTF-8 frames, log isolation and two serial async callbacks", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "qtf sdk "));
  copyFileSync(join(import.meta.dir, "runtime.txt"), join(cwd, "runtime.ts"));
  writeFileSync(join(cwd, "start.ts"), `
    import { start, control } from "./runtime";
    await start(async () => {
      console.log("ordinary log");
      const output = control("output");
      return { startup: "Main", forms: { Main: async () => ({ routes: [{ widget:"btnRun", signal:"clicked(bool)",
        handler:"Main.btnRun_Click", invoke: async (checked: boolean) => {
          const value = await output.getText();
          await output.setText(checked + value);
        }
      }] }) } };
    });
  `);
  const child = Bun.spawn([process.execPath, "start.ts"], { cwd, stdin: "pipe", stderr: "pipe" });
  const errors = new Response(child.stderr).text();
  const reader = child.stdout.getReader();
  function send(data: string | Buffer) { child.stdin.write(data); child.stdin.flush(); }
  async function request(method: string) {
    const message = JSON.parse(new TextDecoder().decode((await reader.read()).value));
    expect(message.method).toBe(method);
    return message;
  }
  const reply = (id: number, result: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n";
  try {
    send(reply((await request("initialize")).id, { version: 1 }));
    const event = JSON.stringify({ jsonrpc: "2.0", method: "event.dispatch",
      params: { formId: "main-1", widget: "btnRun", signal: "clicked(bool)",
        handler: "Main.btnRun_Click", args: [false] } }) + "\n";
    send(reply((await request("form.open")).id, null) + event + event);
    for (let i = 0; i < 2; i++) {
      const frame = Buffer.from(reply((await request("widget.get")).id, "🌳"));
      const split = frame.indexOf("🌳") + 1;
      send(frame.subarray(0, split));
      send(frame.subarray(split));
      const message = await request("widget.set");
      expect(message.params.value).toBe("false🌳");
      send(reply(message.id, null));
    }
    child.stdin.end();
    expect(await child.exited).toBe(0);
    expect(await errors).toContain("ordinary log");
  } finally {
    child.kill();
    rmSync(cwd, { force: true, recursive: true });
  }
});

test("handler and background errors are reported with a source location; the app keeps running", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "qtf errors "));
  copyFileSync(join(import.meta.dir, "runtime.txt"), join(cwd, "runtime.ts"));
  writeFileSync(join(cwd, "start.ts"), `import { start, control } from "./runtime";
let calls = 0;
async function saveFile(checked: boolean) {
  if (!calls++) throw new Error("Kaboom");
  await control("output").setText("still alive");
}
setTimeout(() => { throw new Error("Timer broke"); }, 1);
await start(async () => ({ startup: "Main", forms: { Main: async () => ({ routes: [{ widget: "btnRun",
  signal: "clicked(bool)", handler: "Main.btnRun_Click", invoke: saveFile.bind(null) }] }) } }));
`);
  const child = Bun.spawn([process.execPath, "start.ts"], { cwd, stdin: "pipe", stderr: "pipe" });
  const errors = new Response(child.stderr).text();
  const reader = child.stdout.getReader();
  const send = (data: string) => { child.stdin.write(data); child.stdin.flush(); };
  const next = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value));
  const reply = (id: number, result: unknown) => JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n";
  const event = JSON.stringify({ jsonrpc: "2.0", method: "event.dispatch", params: { formId: "main-1",
    widget: "btnRun", signal: "clicked(bool)", handler: "Main.btnRun_Click", args: [false] } }) + "\n";
  try {
    send(reply((await next()).id, { version: 1, capabilities: [] }));
    send(reply((await next()).id, null) + event + event);
    const set = await next();
    expect(set.params.value).toBe("still alive");
    send(reply(set.id, null));
    child.stdin.end();
    expect(await child.exited).toBe(0);
    const log = await errors;
    expect(log).toContain(join(realpathSync.native(cwd), "start.ts") + ":4:27: error: saveFile: Kaboom");
    expect(log).toMatch(/start\.ts:7:\d+: error: background task: Timer broke/);
  } finally {
    child.kill();
    rmSync(cwd, { force: true, recursive: true });
  }
});

test("runProcess captures stdout and stderr, streams them and returns the exit code", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "qtf process "));
  try {
    copyFileSync(join(import.meta.dir, "runtime.txt"), join(cwd, "runtime.ts"));
    const { runProcess } = await import(join(cwd, "runtime.ts"));
    const shown: string[] = [];
    const output = { appendText: async (text: string) => { shown.push(text); } };
    const script = "process.stdout.write('Zażółć\\n'); process.stderr.write('err\\n'); process.exit(3)";
    const result = await runProcess([process.execPath, "-e", script], { output, cwd });
    expect(result.exitCode).toBe(3);
    expect(result.output.split("\n").sort()).toEqual(["", "Zażółć", "err"]);
    expect(shown.join("")).toBe(result.output);
    expect((await runProcess([process.execPath, "-e", ""])).exitCode).toBe(0);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

test("malformed, oversized or interrupted replies fail the Bun backend", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "qtf protocol "));
  try {
    copyFileSync(join(import.meta.dir, "runtime.txt"), join(cwd, "runtime.ts"));
    writeFileSync(join(cwd, "start.ts"), `
      import { start } from "./runtime";
      await start(async () => ({ startup: "Main", forms: { Main: async () => ({ routes: [] }) } }));
    `);
    for (const [frame, diagnostic] of [
      ["", "disconnected"],
      ["{", "Truncated"],
      ["null\n", "envelope"],
      ['{"jsonrpc":"2.0","id":9,"result":false}\n', "Unexpected RPC response"],
      ["x".repeat(1024 * 1024 + 1), "exceeds 1 MiB"],
    ]) {
      const file = join(cwd, "input");
      writeFileSync(file, frame);
      const child = Bun.spawn([process.execPath, "start.ts"], {
        cwd, stdin: Bun.file(file), stderr: "pipe",
      });
      const errors = await new Response(child.stderr).text();
      expect(await child.exited).not.toBe(0);
      expect(errors).toContain(diagnostic);
    }
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

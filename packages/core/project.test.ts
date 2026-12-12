import { test, expect, afterEach } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProject } from "./project.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "qtf model "));
  roots.push(root);
  const write = (file: string, value: string) => writeFileSync(join(root, file), value);
  mkdirSync(join(root, "src"));
  write("src/start.ts", "");
  write("src/Main.ts", "");
  const manifest = JSON.stringify({
    schemaVersion: 1, name: "Hello", version: "0.1.0", backend: "bun", entrypoint: "src/start.ts",
    startupForm: "Main", forms: { Main: { ui: "Main.ui", events: "Main.events.json" } },
  });
  const events = JSON.stringify({ schemaVersion: 1, form: "Main.ui", bindings: [
    { widget: "btnRun", signal: "clicked(bool)", handler: "Main.btnRun_Click" },
  ] });
  write("cuteforms.json", manifest);
  write("Main.events.json", events);
  write("Main.ui", '<ui version="4.0"><widget name="Main" class="QWidget"><widget name="btnRun" class="QPushButton"/></widget></ui>');
  return { root, manifest, events, write };
}

test("project resolves references from its own root and rejects unsafe outputs", () => {
  const { root } = fixture();
  expect(loadProject(root).ui).toBe(join(root, "Main.ui"));
  symlinkSync(tmpdir(), join(root, "src/generated"));
  expect(() => loadProject(root)).toThrow(/Symlink/);
});

test("manifest rejects ambiguous form IDs, invalid names, versions and path escapes", () => {
  const { root, manifest, write } = fixture();
  for (const bad of [
    manifest.replace('"forms":{', '"forms":{"Ma\\u0069n":{},'),
    manifest.replace("Hello", "../tool"),
    manifest.replace("src/start.ts", "../src/start.ts"),
    manifest.replace("src/start.ts", "/etc/passwd"),
    manifest.replace('Version":1', 'Version":2'),
  ]) {
    write("cuteforms.json", bad);
    expect(() => loadProject(root)).toThrow();
  }
});

test("invalid binding references yield repairable errors", () => {
  const { root, events, write } = fixture();
  for (const [pattern, invalid] of [
    [/Orphan binding/, events.replace("btnRun", "absent")],
    [/signal/, events.replace("clicked(bool)", "clicked")],
    [/reference/, events.replace("Main.ui", "Old.ui")],
  ] as const) {
    write("Main.events.json", invalid);
    expect(() => loadProject(root)).toThrow(pattern);
  }
});

import { readFileSync } from "node:fs";
import { ensureHandler, renameWidget } from "./index.ts";

test("rename stages generated types and events without changing the user source", () => {
  const { root, write } = fixture();
  const source = "export async function btnRun_Click(checked: boolean) { console.log(checked); }";
  write("src/Main.ts", source);
  renameWidget(root, "btnRun", "btnStart");
  expect(loadProject(root).bindings[0]).toMatchObject({ widget: "btnStart", handler: "Main.btnRun_Click" });
  expect(ensureHandler(root, "btnStart", "clicked").created).toBe(false);
  expect(readFileSync(join(root, "src/Main.ts"), "utf8")).toBe(source);
  const output = join(root, "src/generated/Main.generated.ts");
  expect(readFileSync(output, "utf8")).toContain("btnStart");
  writeFileSync(output, "user code");
  expect(() => renameWidget(root, "btnStart", "btnBroken")).toThrow();
  expect(loadProject(root).bindings[0]?.widget).toBe("btnStart");
});

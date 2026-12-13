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
import { disconnectHandler, ensureHandler, inspectProject, prepareRename, prepareRun, renameWidget, validate } from "./index.ts";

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

test("rename only edits references to the imported form after consent, with stale plan protection", () => {
  const { root, write } = fixture();
  const source = `import { form as ui } from "./generated/Main.generated";
export async function btnRun_Click(checked: boolean) {
  await ui.btnRun.setText("ui.btnRun");
  await ui['btnRun'].setVisible(checked);
  const btnRun = "enabled";
  console.log(ui[btnRun]); // ui.btnRun
}
function unrelated(ui: any) { return ui.btnRun; }
`;
  write("src/Main.ts", source);
  const plan = prepareRename(root, "btnRun", "start");
  expect(plan.references).toBe(2);
  expect(() => plan.commit()).toThrow(/update-references/);
  write("src/Main.ts", source + "// new work\n");
  expect(() => plan.commit(true)).toThrow(/changed/);
  expect(loadProject(root).bindings[0].widget).toBe("btnRun");
  prepareRename(root, "btnRun", "start").commit(true);
  expect(readFileSync(join(root, "src/Main.ts"), "utf8")).toBe(
    source.replace("await ui.btnRun", "await ui.start").replace("ui['btnRun']", "ui['start']") + "// new work\n");
  expect(validate(root).bindings[0].handler).toBe("Main.btnRun_Click");
});

test("stale controls in helpers are located against the current UI without touching user files", () => {
  const { root, write } = fixture();
  write("src/Main.ts", `import { MainForm } from "./generated/Main.generated";
export default class Main extends MainForm {
  title = "";
  override async btnRun_Click() {}
}`);
  mkdirSync(join(root, "src/helpers"));
  const helper = `import { form as ui, events } from "../generated/Main.generated";
import type Main from "../Main";
export function update(window: Main, key: string) {
  ui.btnRun;
  events["btnRun"];
  window.btnRun;
  window.title;
  window.close();
  ui[key];
}
function unrelated(ui: any) { return ui.btnRun; }`;
  write("src/helpers/update.ts", helper);
  expect(inspectProject(root).warnings).toEqual([]);
  prepareRename(root, "btnRun", "start").commit(true);
  const file = join(root, "src/helpers/update.ts");
  expect(inspectProject(root).warnings.map(w => w.at)).toEqual([
    { file, line: 3, column: 5 }, { file, line: 4, column: 9 }, { file, line: 5, column: 9 },
  ]);
  expect(() => validate(root)).toThrow(/update.ts:4:6: Unknown member Main.btnRun/);
  expect(prepareRun(root).warnings).toHaveLength(3);
  expect(readFileSync(file, "utf8")).toBe(helper);
  write("src/helpers/update.ts", helper.replaceAll("btnRun", "start"));
  expect(validate(root).form).toBe("Main");
});

test("missing and orphan events are isolated without editing the author files", () => {
  const { root, write, events } = fixture();
  const file = (name:string) => readFileSync(join(root,name),"utf8");
  const data = JSON.parse(events);
  data.bindings.push({ widget:"gone", signal:"clicked(bool)", handler:"Main.gone_Click" });
  const before = JSON.stringify(data);
  write("Main.events.json", before);
  expect(() => validate(root)).toThrow(/Orphan binding.*\n.*Missing handler/);
  expect(prepareRun(root).project.bindings).toHaveLength(0);
  expect(file("Main.events.json")).toBe(before);
  expect(file("src/Main.ts")).toBe("");
  expect(() => disconnectHandler(root,"gone","clicked(bool)","Main.other")).toThrow();
  expect(() => ensureHandler(root,"btnRun")).toThrow(/restore/);
  expect(ensureHandler(root,"btnRun",undefined,true).created).toBe(true);
  expect(file("Main.events.json")).toBe(before);
  expect(file("src/generated/Main.registry.ts")).not.toContain("gone");
  expect(() => ensureHandler(root,"btnRun",undefined,true)).toThrow();
  const saved = file("src/Main.ts");
  disconnectHandler(root,"gone");
  expect(validate(root).bindings).toHaveLength(1);
  expect(file("src/Main.ts")).toBe(saved);
});

test("reconnect an external rename, preserve the handler ID, refuse unsafe callback repairs", () => {
  const { root, write } = fixture();
  write("Main.ui", '<ui version="4.0"><widget name="Main" class="QWidget"><widget name="start" class="QPushButton"/></widget></ui>');
  write("src/Main.ts", "const btnRun_Click = 42;");
  prepareRename(root,"btnRun","start",true).commit();
  expect(() => ensureHandler(root,"start",undefined,true)).toThrow(/existing declaration/);
  expect(readFileSync(join(root,"src/Main.ts"),"utf8")).toBe("const btnRun_Click = 42;");
  write("src/Main.ts", "export function btnRun_Click(text: string) {}");
  expect(inspectProject(root).issues[0].kind).toBe("signature");
  expect(() => ensureHandler(root,"start",undefined,true)).toThrow();
  write("src/Main.ts", "// removed\n");
  ensureHandler(root,"start",undefined,true);
  expect(validate(root).bindings[0]).toMatchObject({widget:"start",handler:"Main.btnRun_Click"});
  expect(readFileSync(join(root,"src/Main.ts"),"utf8")).toContain("btnRun_Click(checked: boolean)");
});

test("generating an unrelated callback never claims a missing handler's logical ID", () => {
  const { root, events, write } = fixture();
  write("Main.events.json", events.replace('"btnRun"', '"gone"').replace("Main.btnRun_Click", "Main.event_1"));
  expect(ensureHandler(root,"btnRun").created).toBe(true);
  const { active, issues } = inspectProject(root);
  expect(active.bindings.map(b => b.handler)).toEqual(["Main.event_2"]);
  expect(issues[0].binding.handler).toBe("Main.event_1");
  expect(issues[0].kind).toBe("orphan");
});

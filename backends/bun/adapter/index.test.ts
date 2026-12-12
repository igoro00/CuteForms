import { test, afterEach, expect } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ensureHandler, generate, syncFormTypes, validate } from "../../../packages/core/index.ts";
import { entrySource } from "./index.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "qtf generator "));
  roots.push(root);
  const write = (file: string, value: string) => writeFileSync(join(root, file), value);
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  mkdirSync(join(root, "src"));
  write("src/start.ts", entrySource);
  write("src/Main.ts", 'import { form } from "./generated/Main.generated";\n');
  write("cuteforms.json", JSON.stringify({
    schemaVersion: 1, name: "Hello", version: "0.1.0", backend: "bun", entrypoint: "src/start.ts",
    startupForm: "Main", forms: { Main: { ui: "Main.ui", events: "Main.events.json" } },
  }));
  write("Main.events.json", JSON.stringify({ schemaVersion: 1, form: "Main.ui", bindings: [] }));
  write("Main.ui", `<ui version="4.0"><widget name="Main" class="QWidget">
    <widget name="btnRun" class="QPushButton"/><widget name="check" class="QCheckBox"/>
    <widget name="input" class="QLineEdit"/><widget name="body" class="QTextEdit"/>
    <widget name="label" class="QLabel"/></widget></ui>`);
  return { root, read, write };
}

test("collision-safe, idempotent navigation inside user code; stable generated files", () => {
  const { root, read, write } = fixture();
  const old = read("src/Main.ts") + "const btnRun_Click = '🌳';\r\n";
  write("src/Main.ts", old);
  const first = ensureHandler(root, "btnRun", "clicked");
  expect(first.created).toBe(true);
  const source = read("src/Main.ts");
  expect(source.startsWith(old)).toBe(true);
  expect(source).toContain("btnRun_Click2(checked: boolean)");
  expect(source.split("\r\n").at(-2)).toBe("}");
  const edited = source.replace("  \r\n}", "  await form.btnRun.setText('ok');\r\n}");
  write("src/Main.ts", edited);
  const again = ensureHandler(root, "btnRun");
  expect(again).toEqual({ ...first, created: false });
  expect(edited.split("\n")[again.line].slice(again.column)).toStartWith("await ");
  expect(read("src/Main.ts")).toEqual(edited);
  expect(validate(root).bindings).toHaveLength(1);
  for (const widget of ["check", "input", "body"]) ensureHandler(root, widget);
  expect(read("src/Main.ts")).toContain("input_TextChanged(text: string)");
  expect(read("src/Main.ts")).toContain("body_TextChanged()");
  const files = () => readdirSync(join(root, "src/generated")).map(name => read("src/generated/" + name));
  const generated = files();
  expect(generated.join("")).not.toContain("await form.btnRun");
  generate(root);
  generate(root);
  expect(files()).toEqual(generated);
});

test("reopening a bound handler after checkout restores types for the current form", () => {
  const { root, read, write } = fixture();
  const first = ensureHandler(root, "btnRun");
  const user = read("src/Main.ts").replace("  \n}", "  await form.btnRun.setText('ready');\n}");
  write("src/Main.ts", user);
  const events = read("Main.events.json");
  const registry = read("src/generated/registry.ts");
  rmSync(join(root, "src/generated"), { recursive: true });

  expect(ensureHandler(root, "btnRun")).toEqual({ ...first, created: false });
  expect(read("src/generated/registry.ts")).toBe(registry);
  expect(read("src/generated/runtime.ts")).toContain("export function control");
  write("Main.ui", read("Main.ui").replace('name="label"', 'name="status"'));
  expect(ensureHandler(root, "btnRun").created).toBe(false);
  expect(read("src/generated/Main.generated.ts")).toContain('["status"]');
  expect(read("src/Main.ts")).toBe(user);
  expect(read("Main.events.json")).toBe(events);
});

test("draft form types follow the live document independently of unfinished user code", () => {
  const { root, read, write } = fixture();
  ensureHandler(root, "btnRun");
  const ui = join(root, "Main.ui");
  const facade = "src/generated/Main.generated.ts";
  const saved = read("Main.ui");
  const types = read(facade);
  const events = read("Main.events.json");
  const routes = read("src/generated/registry.ts");
  const unfinished = read("src/Main.ts") + "const temporary = (";
  write("src/Main.ts", unfinished);
  const draft = saved.replace('name="label"', 'name="status"');
  syncFormTypes(root, join(root, "Other.ui"), draft);
  expect(read(facade)).toBe(types);
  syncFormTypes(root, ui, draft);
  const live = read(facade);
  expect(live).toContain('["status"]');
  expect(live).not.toContain('["label"]');
  expect(() => syncFormTypes(root, ui, draft.replace("status", "btnRun"))).toThrow(/Duplicate/);
  expect(read(facade)).toBe(live);
  expect(read("Main.ui")).toBe(saved);
  expect(read("Main.events.json")).toBe(events);
  expect(read("src/Main.ts")).toBe(unfinished);
  expect(read("src/generated/registry.ts")).toBe(routes);
  syncFormTypes(root, ui);
  expect(read(facade)).toBe(types);
  write(facade, "// handwritten");
  expect(() => syncFormTypes(root, ui, draft)).toThrow(/unmarked/);
  expect(read(facade)).toBe("// handwritten");
});

test("broken or deleted handlers require explicit repair", () => {
  const { root, read, write } = fixture();
  ensureHandler(root, "btnRun");
  const source = read("src/Main.ts");
  for (const bad of [source + "(", source.replace("btnRun_Click", "renamed"), source.replace("boolean", "string")]) {
    write("src/Main.ts", bad);
    expect(() => ensureHandler(root, "btnRun")).toThrow();
    expect(read("src/Main.ts")).toBe(bad);
  }
});

test("failed generation preflight leaves source and bindings untouched", () => {
  const { root, read, write } = fixture();
  generate(root);
  const source = read("src/Main.ts");
  const events = read("Main.events.json");
  write("src/generated/registry.ts", "my own file");
  expect(() => ensureHandler(root, "btnRun")).toThrow(/unmarked/);
  expect(read("src/Main.ts")).toBe(source);
  expect(read("Main.events.json")).toBe(events);
});

test("an externally removed binding cannot duplicate an existing exported handler", () => {
  const { root, read, write } = fixture();
  const events = read("Main.events.json");
  ensureHandler(root, "btnRun");
  const source = read("src/Main.ts");
  write("Main.events.json", events);
  expect(() => ensureHandler(root, "btnRun")).toThrow(/Unbound export/);
  expect(read("src/Main.ts")).toBe(source);
  expect(read("Main.events.json")).toBe(events);
});

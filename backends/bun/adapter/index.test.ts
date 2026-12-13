import { test, afterEach, expect } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ensureHandler, generate, position, prepareRename, prepareRun, renameWidget, syncFormTypes, validate } from "../../../packages/core/index.ts";
import { mainSource } from "../codegen/classes.ts";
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
  const old = read("src/Main.ts") + "const onBtnRunClick = '🌳', event_1 = 1;\r\n";
  write("src/Main.ts", old);
  const first = ensureHandler(root, "btnRun", "clicked");
  expect(first.created).toBe(true);
  const source = read("src/Main.ts");
  expect(source.startsWith(old)).toBe(true);
  expect(source).toContain("export const event_2 = async function onBtnRunClick2(checked: boolean)");
  expect(source.split("\r\n").at(-2)).toBe("};");
  const edited = source.replace("  \r\n}", "  await form.btnRun.setText('ok');\r\n}");
  write("src/Main.ts", edited);
  const again = ensureHandler(root, "btnRun");
  expect(again).toEqual({ ...first, created: false });
  expect(edited.split("\n")[again.line].slice(again.column)).toStartWith("await ");
  expect(read("src/Main.ts")).toEqual(edited);
  expect(validate(root).bindings).toHaveLength(1);
  for (const widget of ["check", "input", "body"]) ensureHandler(root, widget);
  expect(read("src/Main.ts")).toContain("onInputTextChanged(text: string)");
  expect(read("src/Main.ts")).toContain("onBodyTextChanged()");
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
  const registry = read("src/generated/Main.registry.ts");
  rmSync(join(root, "src/generated"), { recursive: true });

  expect(ensureHandler(root, "btnRun")).toEqual({ ...first, created: false });
  expect(read("src/generated/Main.registry.ts")).toBe(registry);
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
  const routes = read("src/generated/Main.registry.ts");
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
  expect(read("src/generated/Main.registry.ts")).toBe(routes);
  syncFormTypes(root, ui);
  expect(read(facade)).toBe(types);
  write(facade, "// handwritten");
  expect(() => syncFormTypes(root, ui, draft)).toThrow(/unmarked/);
  expect(read(facade)).toBe("// handwritten");
});

test("renaming a callback preserves its route, body and navigation; ambiguous exports fail safely", () => {
  const { root, read, write } = fixture();
  ensureHandler(root, "btnRun");
  const events = read("Main.events.json");
  const registry = read("src/generated/Main.registry.ts");
  const renamed = read("src/Main.ts").replace("onBtnRunClick", "calculateTotal")
    .replace("  \n}", "  await form.btnRun.setText('ok');\n}");
  write("src/Main.ts", renamed);
  const location = ensureHandler(root,"btnRun");
  expect(location.created).toBe(false);
  expect(renamed.split("\n")[location.line].slice(location.column)).toStartWith("await ");
  expect(read("src/Main.ts")).toBe(renamed);
  expect(read("Main.events.json")).toBe(events);
  expect(read("src/generated/Main.registry.ts")).toBe(registry);
  write("src/Main.ts", renamed + "\nexport { form as event_1 };\n");
  expect(() => validate(root)).toThrow(/Duplicate export/);
});

test("class forms: override stubs, typed decorators, conflicts and this-references", async () => {
  const { root, read, write } = fixture();
  write("src/Main.ts", mainSource);
  const created = ensureHandler(root, "btnRun");
  expect(read("src/Main.ts")).toContain("  override async btnRun_Click(checked: boolean): Promise<void> {");
  expect(ensureHandler(root, "btnRun")).toEqual({ ...created, created: false });
  // A decorator binds a freely named method without touching the events file by hand.
  write("src/Main.ts", read("src/Main.ts").replace('import { MainForm }', 'import { MainForm, events }')
    .replace(/\n}\n$/, `
  @events.input.textChanged
  async filterRows(text: string) {
    await this.label.setText(text);
  }
}
`));
  generate(root);
  const bindings = JSON.parse(read("Main.events.json")).bindings;
  expect(bindings.map((b: { widget: string }) => b.widget)).toEqual(["btnRun", "input"]);
  expect(read("src/generated/Main.registry.ts")).toContain('handlers["filterRows"].bind(handlers)');
  const source = read("src/Main.ts");
  expect(ensureHandler(root, "input").created).toBe(false);
  expect(read("src/Main.ts")).toBe(source);
  generate(root);
  expect(read("Main.events.json")).toBe(JSON.stringify({ schemaVersion: 1, form: "Main.ui", bindings }, null, 2) + "\n");
  expect(() => renameWidget(root, "label", "status")).toThrow(/update-references/);
  const plan = prepareRename(root, "input", "query");
  expect(plan.references).toBe(1);
  plan.commit(true);
  expect(read("src/Main.ts")).toContain("@events.query.textChanged");
  expect(read("src/Main.ts")).toContain("this.label.setText");
  // Strict tools reject conflicts and typos; Run disables only the conflicting event.
  const renamed = read("src/Main.ts");
  write("src/Main.ts", renamed.replace("@events.query.textChanged", "@events.btnRun.clicked"));
  expect(() => validate(root)).toThrow(/Multiple handlers/);
  write("src/Main.ts", renamed.replace("@events.query.textChanged", "@events.missing.clicked"));
  expect(() => validate(root)).toThrow(/Unknown event missing.clicked/);
  write("src/Main.ts", renamed.replace("btnRun_Click", "btnRun_Clik"));
  expect(() => validate(root)).toThrow(/Unknown override btnRun_Clik/);
  // Run still works: the typo is a located warning and only btnRun is disabled.
  const typo = read("src/Main.ts");
  const lines = typo.slice(0, typo.indexOf("btnRun_Clik")).split("\n");
  const run = prepareRun(root);
  expect(run.warnings.map(w => position(w.at) + w.message)).toEqual([
    `${join(root, "src/Main.ts")}:${lines.length}:${lines.at(-1)!.length + 1}: Unknown override btnRun_Clik. Use @events.control.signal for a custom method name.`]);
  expect(run.issues.map(i => [i.kind, i.binding.widget, i.at!.line])).toEqual([["missing", "btnRun", 2]]);
  expect(run.project.bindings.map(b => b.widget)).toEqual(["query"]);
  write("src/Main.ts", renamed.replace("filterRows", "body"));
  expect(() => validate(root)).toThrow(/conflicts with a form member/);
  // Renaming a control renames its default-named override and calls to it.
  write("src/Main.ts", renamed.replace("await this.label.setText(text);",
    "await this.label.setText(text);\n    await this.btnRun_Click(true);"));
  const button = prepareRename(root, "btnRun", "start");
  expect(button.references).toBe(2);
  button.commit(true);
  const moved = read("src/Main.ts");
  expect(moved).toContain("override async start_Click(checked: boolean)");
  expect(moved).toContain("await this.start_Click(true);");
  expect(moved).not.toContain("btnRun");
  expect(validate(root).bindings.map(b => b.handler)).toEqual(["Main.start_Click", "Main.query_TextChanged"]);
  expect(read("src/generated/Main.generated.ts")).toContain("protected async start_Click(");
  expect(read("src/generated/Main.registry.ts")).toContain('handlers["start_Click"]');
});

test("combo box, spin box and progress bar get typed members and handlers", () => {
  const { root, read, write } = fixture();
  write("Main.ui", read("Main.ui").replace("</widget></ui>", `<widget name="pick" class="QComboBox"/>
    <widget name="count" class="QSpinBox"/><widget name="progress" class="QProgressBar"/>
    <widget name="rows" class="QListWidget"/><widget name="grid" class="QTableWidget"/></widget></ui>`));
  write("src/Main.ts", mainSource);
  ensureHandler(root, "pick");
  ensureHandler(root, "count");
  ensureHandler(root, "rows");
  ensureHandler(root, "grid");
  expect(() => ensureHandler(root, "progress")).toThrow(/signal/);
  const source = read("src/Main.ts");
  expect(source).toContain("override async pick_CurrentIndexChanged(index: number): Promise<void> {");
  expect(source).toContain("override async count_ValueChanged(value: number): Promise<void> {");
  expect(source).toContain("override async rows_CurrentRowChanged(row: number): Promise<void> {");
  expect(source).toContain("override async grid_CellClicked(row: number, column: number): Promise<void> {");
  const types = read("src/generated/Main.generated.ts");
  const line = (name: string) => types.split("\n").find(l => l.startsWith(`  ["${name}"]: control(`))!;
  expect(line("pick")).toEndWith('"getItems" | "setItems" | "getCurrentIndex" | "setCurrentIndex">,');
  expect(line("progress")).toEndWith('"getMinimum" | "setMinimum" | "getMaximum" | "setMaximum" | "getValue" | "setValue">,');
  expect(types).toContain('["count"]: { valueChanged: EventMarker<[value: number]> };');
  expect(line("grid")).toEndWith('"getColumns" | "setColumns" | "getRows" | "setRows">,');
  expect(line("rows")).toEndWith('"getItems" | "setItems" | "getCurrentRow" | "setCurrentRow">,');
  expect(validate(root).bindings.map(b => b.signal)).toEqual(["currentIndexChanged(int)", "valueChanged(int)", "currentRowChanged(int)", "cellClicked(int,int)"]);
});

test("broken or deleted handlers require explicit repair", () => {
  const { root, read, write } = fixture();
  ensureHandler(root, "btnRun");
  const source = read("src/Main.ts");
  for (const bad of [source + "(", source.replace("event_1", "renamed"), source.replace("boolean", "string")]) {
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
  write("src/generated/Main.registry.ts", "my own file");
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

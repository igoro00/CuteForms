import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { parseUi, registry, type Widget } from "../ui-xml/index.ts";

export type Binding = { widget: string; signal: string; handler: string };
export type BindingIssue = {
  binding: Binding;
  kind: "orphan" | "signal" | "missing" | "signature" | "conflict";
  message: string;
  at?: SourceLocation;
};
/** Zero-based UTF-16 position in a project source file. */
export type SourceLocation = { file: string; line: number; column: number };
/** A problem in user code that does not affect any binding. */
export type CodeIssue = { message: string; at: SourceLocation };
export type Project = {
  root: string;
  name: string;
  entrypoint: string;
  ui: string;
  events: string;
  widgets: Widget[];
  bindings: Binding[];
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

// Check each component, including dangling links in paths not yet created.
// Never use project inputs as output locations.
function safePath(root: string, path: unknown, outputDir = false) {
  check(typeof path === "string" && !isAbsolute(path) && !/[\\:\0]/.test(path), "Expected relative project path: " + path);
  const parts = path.split("/");
  check(parts.every(p => p && p !== "." && p !== ".."), "Unsafe project path " + path);
  if (!outputDir) check(parts[0] !== "dist" && !path.startsWith("src/generated/"), "Input in output directory " + path);
  let file = root;
  for (const [i, part] of parts.entries()) {
    file = join(file, part);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat && outputDir) break;
    check(stat, "Missing " + file);
    check(!stat.isSymbolicLink(), "Symlink in project path " + file);
    if (i < parts.length - 1 || outputDir) check(stat.isDirectory(), "Expected directory " + file);
    else check(stat.isFile() && stat.nlink === 1, "Expected regular unlinked file " + file);
  }
  return join(root, path);
}

function readJson(file: string) {
  const text = readFileSync(file, "utf8");
  try {
    const value = JSON.parse(text);
    // JSON.parse silently uses the last occurrence. Inspect keys in the
    // validated token stream, including escaped spellings of the same key.
    const objects: Set<string>[] = [];
    for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
      if (token === "{") objects.push(new Set());
      else if (token === "}") objects.pop();
      else if (token.endsWith(":")) {
        const key = JSON.parse(token.slice(0, -1));
        const keys = objects.at(-1)!;
        check(!keys.has(key), "Duplicate key " + key);
        keys.add(key);
      }
    }
    return value;
  } catch (error) {
    throw Error(file + " " + error);
  }
}

function keys(value: unknown, fields: string[], context: string) {
  check(value && typeof value === "object" && Object.keys(value).length === fields.length &&
    fields.every(f => Object.hasOwn(value, f)), "Expected " + fields.join(", ") + " in " + context);
}

// Structural errors are always fatal. Keep broken links intact for inspection
// and explicit repair, even when the corresponding widget no longer exists.
export function readProject(dir: string, draft?: { file: string; xml: string }): Project {
  const root = realpathSync(dir);
  const current = lstatSync(join(root, "cuteforms.json"), { throwIfNoEntry: false });
  const legacy = lstatSync(join(root, "qtforms.json"), { throwIfNoEntry: false });
  check(!(current && legacy), "Two manifests found. Keep only cuteforms.json.");
  const manifest = readJson(safePath(root, legacy ? "qtforms.json" : "cuteforms.json"));
  keys(manifest, ["schemaVersion", "name", "version", "backend", "entrypoint", "startupForm", "forms"], "cuteforms.json");
  const { schemaVersion, name, version, backend, forms, startupForm } = manifest;
  check(schemaVersion === 1, "Unsupported manifest schemaVersion");
  check(typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(name), "Invalid project name");
  check(typeof version === "string" && /^\d+\.\d+\.\d+$/.test(version), "Invalid project version");
  check(backend === "bun", "Expected Bun backend");
  check(startupForm === "Main", "Expected startupForm Main");
  keys(forms, ["Main"], "forms");
  keys(forms.Main, ["ui", "events"], "forms.Main");
  const entrypoint = safePath(root, manifest.entrypoint);
  const ui = safePath(root, forms.Main.ui);
  const events = safePath(root, forms.Main.events);
  check(basename(ui) === "Main.ui" && basename(events) === "Main.events.json", "Expected Main.ui and Main.events.json");
  check(entrypoint !== ui && entrypoint !== events, "Invalid backend entrypoint");
  safePath(root, "src/Main.ts");
  safePath(root, "dist", true);
  const generated = safePath(root, "src/generated", true);
  if (lstatSync(generated, { throwIfNoEntry: false })) {
    for (const item of readdirSync(generated)) {
      const file = join(generated, item);
      const stat = lstatSync(file);
      check(stat.isFile() && stat.nlink === 1, "Unsafe generated file " + file);
    }
  }

  const widgets = parseUi(draft?.file === ui ? draft.xml : readFileSync(ui, "utf8"));
  check(widgets[0]?.className === "QWidget", "Expected a QWidget root");
  for (const { name } of widgets)
    check(/^[A-Za-z_]\w*$/.test(name) && name !== "__proto__", "Invalid widget name " + name);

  const document = readJson(events);
  keys(document, ["schemaVersion", "form", "bindings"], events);
  check(document.schemaVersion === 1, "Unsupported events schemaVersion");
  check(document.form === basename(ui), "Events must reference " + basename(ui));
  check(Array.isArray(document.bindings), "Expected bindings array");
  const seen = new Set<string>();
  for (const binding of document.bindings) {
    keys(binding, ["widget", "signal", "handler"], "binding");
    const { widget, signal, handler } = binding;
    check(typeof widget === "string" && /^[A-Za-z_]\w*$/.test(widget), "Invalid binding widget");
    check(typeof signal === "string" && signal.length, "Missing signal on " + widget);
    check(typeof handler === "string" && handler.length, "Missing handler for " + widget);
    check(!seen.has(widget + "/" + signal), "Duplicate binding for " + widget);
    seen.add(widget + "/" + signal);
  }
  return { root, name, entrypoint, ui, events, widgets, bindings: document.bindings };
}

export function bindingIssues(project: Project): BindingIssue[] {
  const byName = new Map(project.widgets.map(w => [w.name, w]));
  const issues: BindingIssue[] = [];
  for (const binding of project.bindings) {
    const { widget, signal, handler } = binding;
    const target = byName.get(widget);
    if (!target) issues.push({ binding, kind: "orphan",
      message: `Orphan binding for ${widget} → ${handler}. Restore the widget, reconnect or disconnect this event.` });
    else if (signal !== registry[target.className]?.signal) issues.push({ binding, kind: "signal",
      message: `Unsupported signal ${signal} on ${widget}. Fix the signal in Main.events.json or disconnect it.` });
  }
  return issues;
}

export function loadProject(dir: string): Project {
  const project = readProject(dir);
  const [issue] = bindingIssues(project);
  if (issue) throw Error(issue.message);
  return project;
}

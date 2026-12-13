import { readFileSync } from "node:fs";
import { adapter } from "../../backends/bun/adapter/index.ts";
import { parseUi, registry, updateWidget } from "../ui-xml/index.ts";
import { readProject, type Binding, type Project, type SourceLocation } from "./project.ts";

export { loadProject, readProject, type Project, type Binding, type BindingIssue, type CodeIssue, type SourceLocation } from "./project.ts";

function strict(...lists: { message: string }[][]) {
  const problems = lists.flat();
  if (problems.length) throw Error(problems.map(i => i.message).join("\n"));
}

/** "file:line:col: " with one-based numbers, as compilers print it. */
export function position(at?: SourceLocation) {
  return at ? `${at.file}:${at.line + 1}:${at.column + 1}: ` : "";
}

export function inspectProject(root: string) {
  return adapter.inspect(readProject(root));
}

// A designer draft can be ahead of the .ui on disk. Its typed form is useful
// even while a callback is incomplete or an event needs repair.
export function syncFormTypes(root: string, file: string, xml?: string): void {
  const project = readProject(root, xml === undefined ? undefined : { file, xml });
  if (project.ui === file) adapter.generateFormTypes(project);
}

export function ensureHandler(root: string, widget: string, signal?: string, restore = false) {
  const project = readProject(root);
  const target = project.widgets.find(w => w.name === widget);
  if (!target) throw Error("Unknown widget " + widget);
  const signature = registry[target.className]?.signal;
  if (!signature || (signal !== undefined && signal !== signature && signal !== signature.split("(")[0])) {
    throw Error("Unsupported signal on " + widget + (signature ? ". Expected " + signature : ""));
  }
  return adapter.ensureHandler(project, widget, signature, restore);
}

export function validate(root: string) {
  const { project, issues, warnings } = inspectProject(root);
  strict(issues, warnings);
  return project;
}

export function prepareRun(root: string) {
  const saved = readProject(root);
  const { project, active, issues, warnings } = adapter.inspect(saved);
  adapter.generate(active, issues.length ? [] : [eventsEdit(saved, project.bindings)], project);
  return { project: active, issues, warnings };
}

export function generate(root: string): void {
  const saved = readProject(root);
  const {project, issues, warnings} = adapter.inspect(saved);
  strict(issues, warnings);
  adapter.generate(project, [eventsEdit(saved,project.bindings)]);
}

function eventsEdit(project: Project, bindings: Binding[]) {
  const before = readFileSync(project.events, "utf8");
  const document = JSON.parse(before);
  if (JSON.stringify(project.bindings) !== JSON.stringify(document.bindings))
    throw Error("Bindings changed. Reload and retry.");
  const after = JSON.stringify(project.bindings) === JSON.stringify(bindings)
    ? before : JSON.stringify({ ...document, bindings }, null, 2) + "\n";
  return { path: project.events, before, after };
}

export function disconnectHandler(root: string, widget: string, signal?: string, expectedHandler?: string) {
  const project = readProject(root);
  const matches = project.bindings.filter(b => b.widget === widget && (signal === undefined || b.signal === signal));
  if (matches.length !== 1 || (expectedHandler !== undefined && matches[0].handler !== expectedHandler))
    throw Error("Expected one matching binding. Check Main.events.json and specify the full signal.");
  const bindings = project.bindings.filter(b => b !== matches[0]);
  const result = adapter.inspect({ ...project, bindings });
  if (result.project.bindings.some(b=>b.widget===widget && b.signal===matches[0].signal))
    throw Error("Remove the override or decorator in src/Main.ts before disconnecting this event.");
  adapter.generate(result.active, [eventsEdit(project, bindings)], result.project);
  return { disconnected: matches[0] };
}

// Keep the logical handler ID stable. Stage the UI and binding alongside the
// regenerated facade/registry, so on-disk failures use the same rollback path.
export function prepareRename(root: string, oldName: string, newName: string, reconnect = false) {
  const saved = readProject(root);
  const {project} = adapter.inspect(saved);
  const xml = readFileSync(project.ui, "utf8");
  const links = project.bindings.filter(b => b.widget === oldName);
  if (project.bindings.some(b => b.widget === newName))
    throw Error(`An event already references ${newName}. Resolve that binding first.`);
  if (reconnect) {
    const target = project.widgets.find(w => w.name === newName);
    if (project.widgets.some(w => w.name === oldName) || links.length !== 1 ||
        !target || registry[target.className]?.signal !== links[0].signal)
      throw Error("Choose an unbound widget with the same signal as the orphan binding.");
  }
  const after = reconnect ? xml : updateWidget(xml, oldName, { name: newName });
  const source = adapter.renameReferences(project, oldName, newName);
  const bindings = project.bindings.map(b => b.widget === oldName
    ? { ...b, widget: newName, handler: source.handlers[b.handler] ?? b.handler } : b);
  const next = { ...project, widgets: parseUi(after), bindings };
  const events = eventsEdit(saved, bindings);
  return {
    references: source.count,
    ui: after,
    // An editor saves `ui` through its own document first (uiSaved), so the
    // .ui file is never rewritten behind its back.
    commit(updateReferences = false, uiSaved = false) {
      if (source.count && !updateReferences)
        throw Error(`${source.count} reference(s) in src/Main.ts. Use --update-references to rename them.`);
      // The confirmation may have been open while files changed externally.
      const current = readProject(root);
      if (current.ui !== project.ui || current.events !== project.events ||
          readFileSync(project.ui, "utf8") !== (uiSaved ? after : xml) ||
          readFileSync(project.events, "utf8") !== events.before ||
          readFileSync(source.path, "utf8") !== source.before)
        throw Error("Project changed during rename. Reload and retry.");
      const { active } = adapter.inspect(next,source.after);
      const ui = uiSaved ? [] : [{ path: project.ui, before: xml, after }];
      adapter.generate(active, [...ui, events, source], next);
    },
  };
}

// True when a rename must touch more than the form: an event binding or code
// referring to the control. Otherwise it is an ordinary, undoable form edit.
export function renameTouchesCode(root: string, oldName: string, newName: string) {
  try {
    const { project } = adapter.inspect(readProject(root));
    return project.bindings.some(b => b.widget === oldName || b.widget === newName) ||
      adapter.renameReferences(project, oldName, newName).count > 0;
  } catch {
    return true; // Let the full rename report the actual problem.
  }
}

export function renameWidget(root: string, oldName: string, newName: string): void {
  prepareRename(root, oldName, newName).commit();
}

import { readFileSync } from "node:fs";
import { adapter } from "../../backends/bun/adapter/index.ts";
import { parseUi, registry, updateWidget } from "../ui-xml/index.ts";
import { readProject, type Binding, type Project, type SourceLocation } from "./project.ts";

export { loadProject, readProject, type Project, type Binding, type BindingIssue, type CodeIssue, type SourceLocation } from "./project.ts";

function strict(...lists: { message: string; at?: SourceLocation }[][]) {
  const problems = lists.flat();
  if (problems.length) throw Error(problems.map(i => position(i.at) + i.message).join("\n"));
}

/** "file:line:col: " with one-based numbers, as compilers print it. */
export function position(at?: SourceLocation) {
  return at ? `${at.file}:${at.line + 1}:${at.column + 1}: ` : "";
}

/** Inspect one form (default: the startup form). */
export function inspectProject(root: string, form?: string) {
  return adapter.inspect(readProject(root, undefined, form));
}

/** The form whose .ui is `file`, if any. */
export function formOf(root: string, file: string) {
  return readProject(root).forms.find(f => readProject(root, undefined, f).ui === file);
}

const allForms = (root: string) => readProject(root).forms;

// A designer draft can be ahead of the .ui on disk. Its typed form is useful
// even while a callback is incomplete or an event needs repair.
export function syncFormTypes(root: string, file: string, xml?: string): void {
  const form = formOf(root, file);
  if (form) adapter.generateFormTypes(readProject(root, xml === undefined ? undefined : { file, xml }, form));
}

/** Generate one form's files without requiring the whole project to be valid. */
export function generateForm(root: string, form: string): void {
  const { active, project } = adapter.inspect(readProject(root, undefined, form));
  adapter.generate(active, [], project);
}

export function ensureHandler(root: string, widget: string, signal?: string, restore = false, form?: string) {
  const project = readProject(root, undefined, form);
  const target = project.widgets.find(w => w.name === widget);
  if (!target) throw Error("Unknown widget " + widget);
  const signature = registry[target.className]?.signal;
  if (!signature || (signal !== undefined && signal !== signature && signal !== signature.split("(")[0])) {
    throw Error("Unsupported signal on " + widget + (signature ? ". Expected " + signature : ""));
  }
  return adapter.ensureHandler(project, widget, signature, restore);
}

/** Strict check of every form; returns the startup form. */
export function validate(root: string) {
  const checked = allForms(root).map(form => inspectProject(root, form));
  strict(...checked.flatMap(c => [c.issues, c.warnings]));
  return checked.find(c => c.project.form === c.project.startupForm)!.project;
}

/** Development run: generate every form with only its working events. */
export function prepareRun(root: string) {
  const runs = allForms(root).map(form => {
    const saved = readProject(root, undefined, form);
    const { project, active, issues, warnings } = adapter.inspect(saved);
    adapter.generate(active, issues.length ? [] : [eventsEdit(saved, project.bindings)], project);
    return { project: active, issues, warnings };
  });
  const startup = runs.find(r => r.project.form === r.project.startupForm)!;
  return { project: startup.project, forms: runs.map(r => r.project),
    issues: runs.flatMap(r => r.issues), warnings: runs.flatMap(r => r.warnings) };
}

export function generate(root: string): void {
  const forms = allForms(root).map(form => {
    const saved = readProject(root, undefined, form);
    return { saved, ...adapter.inspect(saved) };
  });
  strict(...forms.flatMap(f => [f.issues, f.warnings]));
  for (const { saved, project } of forms) adapter.generate(project, [eventsEdit(saved, project.bindings)]);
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

export function disconnectHandler(root: string, widget: string, signal?: string, expectedHandler?: string, form?: string) {
  const project = readProject(root, undefined, form);
  const matches = project.bindings.filter(b => b.widget === widget && (signal === undefined || b.signal === signal));
  if (matches.length !== 1 || (expectedHandler !== undefined && matches[0].handler !== expectedHandler))
    throw Error(`Expected one matching binding. Check ${project.form}.events.json and specify the full signal.`);
  const bindings = project.bindings.filter(b => b !== matches[0]);
  const result = adapter.inspect({ ...project, bindings });
  if (result.project.bindings.some(b=>b.widget===widget && b.signal===matches[0].signal))
    throw Error(`Remove the override or decorator in src/${project.form}.ts before disconnecting this event.`);
  adapter.generate(result.active, [eventsEdit(project, bindings)], result.project);
  return { disconnected: matches[0] };
}

// Keep the logical handler ID stable. Stage the UI and binding alongside the
// regenerated facade/registry, so on-disk failures use the same rollback path.
export function prepareRename(root: string, oldName: string, newName: string, reconnect = false, form?: string) {
  const saved = readProject(root, undefined, form);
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
        throw Error(`${source.count} reference(s) in src/${project.form}.ts. Use --update-references to rename them.`);
      // The confirmation may have been open while files changed externally.
      const current = readProject(root, undefined, project.form);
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
export function renameTouchesCode(root: string, oldName: string, newName: string, form?: string) {
  try {
    const { project } = adapter.inspect(readProject(root, undefined, form));
    return project.bindings.some(b => b.widget === oldName || b.widget === newName) ||
      adapter.renameReferences(project, oldName, newName).count > 0;
  } catch {
    return true; // Let the full rename report the actual problem.
  }
}

export function renameWidget(root: string, oldName: string, newName: string, form?: string): void {
  prepareRename(root, oldName, newName, false, form).commit();
}

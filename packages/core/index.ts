import { readFileSync } from "node:fs";
import { adapter } from "../../backends/bun/adapter/index.ts";
import { parseUi, registry, updateWidget } from "../ui-xml/index.ts";
import { loadProject } from "./project.ts";

export { loadProject, type Project, type Binding } from "./project.ts";

export function ensureHandler(root: string, widget: string, signal?: string) {
  const project = loadProject(root);
  const target = project.widgets.find(w => w.name === widget);
  if (!target) throw Error("Unknown widget " + widget);
  const signature = registry[target.className]?.signal;
  if (!signature || (signal !== undefined && signal !== signature && signal !== signature.split("(")[0])) {
    throw Error("Unsupported signal on " + widget + (signature ? ". Expected " + signature : ""));
  }
  return adapter.ensureHandler(project, widget, signature);
}

export function validate(root: string) {
  const project = loadProject(root);
  adapter.validateHandlers(project);
  return project;
}

export function generate(root: string): void {
  adapter.generate(validate(root));
}

// Keep the logical handler ID stable. Stage the UI and binding alongside the
// regenerated facade/registry, so on-disk failures use the same rollback path.
export function renameWidget(root: string, oldName: string, newName: string): void {
  const project = loadProject(root);
  const xml = readFileSync(project.ui, "utf8");
  const events = readFileSync(project.events, "utf8");
  const document = JSON.parse(events);
  if (JSON.stringify(project.bindings) !== JSON.stringify(document.bindings))
    throw Error("Bindings changed during rename. Reload and retry.");
  const after = updateWidget(xml, oldName, { name: newName });
  const changed = project.bindings.some(b => b.widget === oldName);
  const bindings = project.bindings.map(b => b.widget === oldName ? { ...b, widget: newName } : b);
  const next = { ...project, widgets: parseUi(after), bindings };
  adapter.validateHandlers(next);
  adapter.generate(next, [
    { path: project.ui, before: xml, after },
    {
      path: project.events,
      before: events,
      after: changed ? JSON.stringify({ ...document, bindings }, null, 2) + "\n" : events,
    },
  ]);
}

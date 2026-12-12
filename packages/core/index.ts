import { adapter } from "../../backends/bun/adapter/index.ts";
import { registry } from "../ui-xml/index.ts";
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

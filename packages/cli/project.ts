import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { entrySource } from "../../backends/bun/adapter/index.ts";
import { mainSource } from "../../backends/bun/codegen/classes.ts";
import { generate, generateForm, readProject } from "../core/index.ts";
import { checkFormName } from "../core/project.ts";
import { formSource } from "../../backends/bun/codegen/classes.ts";
import { readFileSync, renameSync } from "node:fs";

/** Add an empty form: forms/NAME.ui, its events, src/NAME.ts and a manifest entry. */
export function createForm(dir: string, name: string) {
  checkFormName(name);
  const project = readProject(dir);
  if (project.forms.some(f => f.toLowerCase() === name.toLowerCase())) throw Error("Form " + name + " already exists");
  const { root } = project;
  const file = (path: string, content: string) => writeFileSync(join(root, path), content, { flag: "wx" });
  mkdirSync(join(root, "forms"), { recursive: true });
  file(`forms/${name}.ui`, form(name, true, name, [400, 300]));
  file(`forms/${name}.events.json`, JSON.stringify({ schemaVersion: 1, form: name + ".ui", bindings: [] }, null, 2) + "\n");
  file(`src/${name}.ts`, formSource(name));
  const manifest = join(root, "cuteforms.json");
  const data = JSON.parse(readFileSync(manifest, "utf8"));
  data.forms[name] = { ui: `forms/${name}.ui`, events: `forms/${name}.events.json` };
  writeFileSync(manifest + ".tmp", JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  renameSync(manifest + ".tmp", manifest);
  generateForm(root, name);
  return { form: name, ui: join(root, `forms/${name}.ui`), source: join(root, `src/${name}.ts`) };
}

function form(name: string, empty: boolean, className = "Main", size = [640, 480]): string {
  const button = empty ? "" : `
  <widget class="QPushButton" name="btnRun">
   <property name="geometry">
    <rect><x>20</x><y>20</y><width>120</width><height>32</height></rect>
   </property>
   <property name="text"><string>Run</string></property>
  </widget>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<ui version="4.0">
 <class>${className}</class>
 <widget class="QWidget" name="${className}">
  <property name="geometry">
   <rect><x>0</x><y>0</y><width>${size[0]}</width><height>${size[1]}</height></rect>
  </property>
  <property name="windowTitle"><string>${name}</string></property>${button}
 </widget>
 <resources/>
 <connections/>
</ui>
`;
}

/** Shared by the command line and the extension. Never replace an existing file. */
export function createProject(root: string, options: { empty?: boolean } = {}): void {
  root = resolve(root);
  const name = basename(root);
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name))
    throw Error("Use a project directory name starting with a letter or underscore, followed by letters, digits, underscores or hyphens.");
  if (existsSync(root) && (!lstatSync(root).isDirectory() || readdirSync(root).length))
    throw Error("Choose a new or empty project directory.");
  mkdirSync(root, { recursive: true });
  for (const dir of ["src", "forms", "resources"]) mkdirSync(join(root, dir));
  const file = (path: string, content: string) => writeFileSync(join(root, path), content, { flag: "wx" });
  const json = (path: string, value: object) => file(path, JSON.stringify(value, null, 2) + "\n");
  json("cuteforms.json", {
    schemaVersion: 1, name, version: "0.1.0", backend: "bun",
    entrypoint: "src/start.ts", startupForm: "Main",
    forms: { Main: { ui: "forms/Main.ui", events: "forms/Main.events.json" } },
  });
  json("forms/Main.events.json", { schemaVersion: 1, form: "Main.ui", bindings: [] });
  file("forms/Main.ui", form(name, options.empty ?? false));
  file("src/start.ts", entrySource);
  file("src/Main.ts", mainSource);
  json("package.json", {
    name: name.toLowerCase(), private: true, type: "module", devDependencies: { "@types/bun": "1.3.5" },
  });
  file(".gitignore", "node_modules/\ndist/\nsrc/generated/\n");
  generate(root);
}

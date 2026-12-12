import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { entrySource } from "../../backends/bun/adapter/index.ts";
import { mainSource } from "../../backends/bun/codegen/classes.ts";
import { generate } from "../core/index.ts";

function form(name: string, empty: boolean): string {
  const button = empty ? "" : `
  <widget class="QPushButton" name="btnRun">
   <property name="geometry">
    <rect><x>20</x><y>20</y><width>120</width><height>32</height></rect>
   </property>
   <property name="text"><string>Run</string></property>
  </widget>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<ui version="4.0">
 <class>Main</class>
 <widget class="QWidget" name="Main">
  <property name="geometry">
   <rect><x>0</x><y>0</y><width>640</width><height>480</height></rect>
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

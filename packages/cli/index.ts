#!/usr/bin/env -S bun --no-env-file --config=/dev/null --no-install
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { disconnectHandler, ensureHandler, generate, prepareRename, validate } from "../core/index.ts";
import { createForm, createProject } from "./project.ts";
import { adapter } from "../../backends/bun/adapter/index.ts";
import { build, doctor, launch, target } from "./platform.ts";

const usage = `CuteForms for ${target}
  qtf init DIRECTORY [--lang bun] [--empty]
  qtf doctor
  qtf backends list
  qtf validate
  qtf form add NAME
  qtf handler ensure FORM WIDGET [SIGNAL]
  qtf handler restore FORM WIDGET [SIGNAL]
  qtf handler disconnect FORM WIDGET [SIGNAL]
  qtf widget rename FORM OLD NEW [--update-references]
  qtf widget reconnect FORM OLD NEW [--update-references]
  qtf generate
  qtf preview FORM
  qtf run
  qtf build
  qtf publish --target ${target} [--archive]
Use --json for automation. Handler positions are zero-based UTF-16.`;

function main(args: string[]) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true, options: {
      json: { type: "boolean" }, help: { type: "boolean", short: "h" },
      lang: { type: "string" }, empty: { type: "boolean" }, target: { type: "string" }, archive: { type: "boolean" },
      "update-references": { type: "boolean" },
    },
  });
  const [command, arg, form, widget, signal] = positionals;
  const root = process.cwd();
  if (values.help || !command) return { help: usage };
  if ((command !== "init" && (values.lang || values.empty)) || (command !== "publish" && (values.target || values.archive))
      || (command !== "widget" && values["update-references"]))
    throw Error(usage);
  switch (command) {
    case "init":
      if (!arg || form || (values.lang !== undefined && values.lang !== "bun")) break;
      createProject(arg, { empty: values.empty });
      return { path: resolve(arg) };
    case "handler":
      if (!form || !widget || positionals.length > 5) break;
      if (arg === "disconnect") return disconnectHandler(root, widget, signal, undefined, form);
      if (arg === "ensure" || arg === "restore") return ensureHandler(root, widget, signal, arg === "restore", form);
      break;
    case "widget": {
      if ((arg !== "rename" && arg !== "reconnect") || !form || !widget || !signal || positionals.length !== 5) break;
      const rename = prepareRename(root, widget, signal, arg === "reconnect", form);
      rename.commit(values["update-references"]);
      return { widget: signal, references: rename.references };
    }
    case "form":
      if (arg === "add" && form && !widget) return createForm(root, form);
      break;
    case "backends":
      // One built-in adapter for now; the manifest's "backend" field selects it.
      if (arg === "list" && !form) return { backends: [{ id: adapter.id, name: "Bun (TypeScript)", builtIn: true }] };
      break;
    case "doctor":
      if (!arg) return doctor();
      break;
    case "validate":
      if (!arg) return { project: validate(root).name };
      break;
    case "generate":
      if (arg) break;
      generate(root);
      return {};
    case "preview":
      if (!arg || form) break;
      return launch(root, "preview", arg);
    case "run":
      if (!arg) return launch(root, "run");
      break;
    case "build":
      if (!arg) return build(root, false);
      break;
    case "publish":
      if (!arg && values.target === target) return build(root, true, values.archive);
  }
  throw Error(usage);
}

const args = process.argv.slice(2);
const json = args.includes("--json");
try {
  const result = main(args);
  if (json) console.log(JSON.stringify({ ok: true, ...result }));
  else if ("help" in result) console.log(result.help);
  else console.log("OK", result);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error("qtf:", message);
  if (json) console.log(JSON.stringify({ ok: false, error: message }));
  process.exitCode ||= 1;
}

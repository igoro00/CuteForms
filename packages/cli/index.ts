#!/usr/bin/env -S bun --no-env-file --config=/dev/null --no-install
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { ensureHandler, generate, validate } from "../core/index.ts";
import { createProject } from "./project.ts";
import { build, doctor, launch } from "./linux.ts";

const usage = `CuteForms for Linux x64
  qtf init DIRECTORY [--lang bun] [--empty]
  qtf doctor
  qtf validate
  qtf handler ensure Main WIDGET [SIGNAL]
  qtf generate
  qtf preview Main
  qtf run
  qtf build
  qtf publish --target linux-x64
Use --json for automation. Handler positions are zero-based UTF-16.`;

function main(args: string[]) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true, options: {
      json: { type: "boolean" }, help: { type: "boolean", short: "h" },
      lang: { type: "string" }, empty: { type: "boolean" }, target: { type: "string" },
    },
  });
  const [command, arg, form, widget, signal] = positionals;
  const root = process.cwd();
  if (values.help || !command) return { help: usage };
  if ((command !== "init" && (values.lang || values.empty)) || (command !== "publish" && values.target))
    throw Error(usage);
  switch (command) {
    case "init":
      if (!arg || form || (values.lang !== undefined && values.lang !== "bun")) break;
      createProject(arg, { empty: values.empty });
      return { path: resolve(arg) };
    case "handler":
      if (arg !== "ensure" || form !== "Main" || !widget || positionals.length > 5) break;
      return ensureHandler(root, widget, signal);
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
      if (arg !== "Main" || form) break;
      return launch(root, "preview");
    case "run":
      if (!arg) return launch(root, "run");
      break;
    case "build":
      if (!arg) return build(root, false);
      break;
    case "publish":
      if (!arg && values.target === "linux-x64") return build(root, true);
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

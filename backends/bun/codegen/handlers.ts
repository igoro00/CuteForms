import ts from "typescript";
import type { Project } from "../../../packages/core/index.ts";
import { registry } from "../../../packages/ui-xml/index.ts";

export function parse(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const options = { noResolve: true, noLib: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = path => path === file ? source : undefined;
  const program = ts.createProgram([file], options, host);
  const [problem] = program.getSyntacticDiagnostics(source);
  if (problem) throw Error(file + ": " + ts.flattenDiagnosticMessageText(problem.messageText, "\n"));

  const names = new Set<string>();
  const functions = new Map<string, ts.FunctionDeclaration>();
  function visit(node: ts.Node) {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const statement of source.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body) continue;
    const name = statement.name.text;
    if (functions.has(name)) throw Error("Duplicate function in src/Main.ts: " + name);
    if (statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) &&
        !statement.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword))
      functions.set(name, statement);
  }
  return { source, names, functions };
}

export function check(project: Project, parsed: ReturnType<typeof parse>) {
  for (const { widget, handler } of project.bindings) {
    const name = /^Main\.([A-Za-z_][A-Za-z_0-9]*)$/.exec(handler)?.[1];
    const fn = name && parsed.functions.get(name);
    if (!fn) throw Error("Missing handler " + handler + ". Restore its exported function in src/Main.ts or repair the binding.");
    const params = metadata(project, widget).params;
    if (fn.asteriskToken || fn.parameters.length > params.length ||
        fn.parameters.some((p, i) => p.dotDotDotToken || !p.type ||
          p.type.getText() !== params[i].split(": ")[1]))
      throw Error("Invalid signature for " + handler + ". Expected (" + params.join(", ") + ")");
  }
}

function metadata(project: Project, widget: string) {
  const item = project.widgets.find(w => w.name === widget);
  const meta = item && registry[item.className];
  if (!meta?.signal) throw Error("No default signal for " + widget);
  return meta;
}

export function append(project: Project, widget: string, signal: string, parsed: ReturnType<typeof parse>) {
  const meta = metadata(project, widget);
  if (signal !== meta.signal || !/^[A-Za-z_]\w*$/.test(widget)) throw Error("Invalid event target");
  const suffix = signal.startsWith("clicked") ? "Click" : signal.startsWith("toggled") ? "Toggled" : "TextChanged";
  const base = widget + "_" + suffix;
  if (parsed.functions.has(base) && !project.bindings.some(b => b.handler === "Main." + base)) {
    throw Error("Unbound export " + base + " already exists. Restore its event binding or rename the function.");
  }
  let name = base;
  for (let n = 2; parsed.names.has(name); n++) name = base + n;
  const nl = parsed.source.text.includes("\r\n") ? "\r\n" : "\n";
  const text = parsed.source.text + [
    "", "", "export async function " + name + "(" + meta.params.join(", ") + "): Promise<void> {",
    "  ", "}", "",
  ].join(nl);
  return { text, binding: { widget, signal, handler: "Main." + name } };
}

export function cursor(parsed: ReturnType<typeof parse>, handler: string) {
  const body = parsed.functions.get(handler.slice(5))!.body!;
  const text = parsed.source.text;
  let offset = body.getStart() + 1;
  offset += /^(?:[ \t]*\r?\n)?[ \t]*/.exec(text.slice(offset))![0].length;
  return parsed.source.getLineAndCharacterOfPosition(offset);
}

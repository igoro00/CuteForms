import ts from "typescript";
import type { BindingIssue, Project } from "../../../packages/core/index.ts";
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
  return { source, names, functions, program };
}

export function handlerIssues(project: Project, parsed: ReturnType<typeof parse>): BindingIssue[] {
  const issues: BindingIssue[] = [];
  for (const binding of project.bindings) {
    const { widget, handler } = binding;
    const name = /^Main\.([A-Za-z_][A-Za-z_0-9]*)$/.exec(handler)?.[1];
    const fn = name && parsed.functions.get(name);
    if (!fn) {
      issues.push({ binding, kind: "missing",
        message: `Missing handler ${handler} for ${widget}. Restore its export in src/Main.ts or disconnect this event.` });
      continue;
    }
    const params = metadata(project, widget).params;
    if (fn.asteriskToken || fn.parameters.length > params.length ||
        fn.parameters.some((p, i) => p.dotDotDotToken || !p.type ||
          p.type.getText() !== params[i].split(": ")[1]))
      issues.push({ binding, kind: "signature",
        message: `Invalid signature for ${handler} on ${widget}. Expected (${params.join(", ")}) in src/Main.ts.` });
  }
  return issues;
}

// Only touch references to the imported form symbol. Similar-looking strings,
// comments, local variables shadowing the import and handler names are unrelated.
export function renameReferences(file: string, before: string, oldName: string, newName: string) {
  const { source, program } = parse(file, before);
  const checker = program.getTypeChecker();
  const forms = new Set<ts.Symbol>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
        || !/^\.\/generated\/Main\.generated(?:\.ts)?$/.test(statement.moduleSpecifier.text)) continue;
    const imports = statement.importClause?.namedBindings;
    if (!imports || !ts.isNamedImports(imports)) continue;
    for (const item of imports.elements) {
      const symbol = checker.getSymbolAtLocation(item.name);
      if (symbol && (item.propertyName ?? item.name).text === "form") forms.add(symbol);
    }
  }
  const edits: { start: number; end: number; text: string }[] = [];
  function visit(node: ts.Node) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const symbol = checker.getSymbolAtLocation(node.expression);
      if (symbol && forms.has(symbol)) {
        const key = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
        if (ts.isPropertyAccessExpression(node) && node.name.text === oldName)
          edits.push({ start: key.getStart(source), end: key.end, text: newName });
        else if (ts.isStringLiteralLike(key) && key.text === oldName)
          edits.push({ start: key.getStart(source) + 1, end: key.end - 1, text: newName });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  let after = before;
  for (const edit of edits.reverse()) after = after.slice(0, edit.start) + edit.text + after.slice(edit.end);
  return { path: file, before, after, count: edits.length };
}

function metadata(project: Project, widget: string) {
  const item = project.widgets.find(w => w.name === widget);
  const meta = item && registry[item.className];
  if (!meta?.signal) throw Error("No default signal for " + widget);
  return meta;
}

export function append(project: Project, widget: string, signal: string, parsed: ReturnType<typeof parse>, restore?: string) {
  const meta = metadata(project, widget);
  if (signal !== meta.signal || !/^[A-Za-z_]\w*$/.test(widget)) throw Error("Invalid event target");
  const suffix = signal.startsWith("clicked") ? "Click" : signal.startsWith("toggled") ? "Toggled" : "TextChanged";
  const base = restore === undefined ? widget + "_" + suffix : restore.slice(5);
  if (restore !== undefined && (!/^Main\.[A-Za-z_]\w*$/.test(restore) || parsed.names.has(base)))
    throw Error(`Cannot recreate ${restore} safely. Check for an existing declaration or fix the binding.`);
  if (parsed.functions.has(base) && !project.bindings.some(b => b.handler === "Main." + base)) {
    throw Error("Unbound export " + base + " already exists. Restore its event binding or rename the function.");
  }
  let name = base;
  const reserved = new Set(project.bindings.map(b => b.handler));
  for (let n = 2; parsed.names.has(name) || (!restore && reserved.has("Main." + name)); n++) name = base + n;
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

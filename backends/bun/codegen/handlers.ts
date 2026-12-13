import ts from "typescript";
import type { Binding, BindingIssue, Project } from "../../../packages/core/index.ts";
import { registry } from "../../../packages/ui-xml/index.ts";
import { basename } from "node:path";
import { appendOverride, candidates, defaultHandler, formClass, methodOf } from "./classes.ts";

export function parse(path: string, text: string) {
  const form = basename(path, ".ts");
  // TypeScript works with forward slashes, also on Windows.
  const file = path.replace(/\\/g, "/");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const options = { noResolve: true, noLib: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = path => path === file ? source : undefined;
  const program = ts.createProgram([file], options, host);
  const [problem] = program.getSyntacticDiagnostics(source);
  if (problem) throw Error(file + ": " + ts.flattenDiagnosticMessageText(problem.messageText, "\n"));

  const names = new Set<string>();
  const functions = new Map<string, ts.FunctionDeclaration | ts.FunctionExpression>();
  const exports = new Set<string>();
  function record(name: string, fn?: ts.FunctionDeclaration | ts.FunctionExpression) {
    if (exports.has(name)) throw Error(`Duplicate export in src/${form}.ts: ` + name);
    exports.add(name);
    if (fn?.body) functions.set(name, fn);
  }
  function visit(node: ts.Node) {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly && statement.exportClause &&
        ts.isNamedExports(statement.exportClause)) {
      for (const spec of statement.exportClause.elements) if (!spec.isTypeOnly) record(spec.name.text);
      continue;
    }
    if (!ts.isFunctionDeclaration(statement) && !ts.isVariableStatement(statement)) continue;
    if (!statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ||
        statement.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) continue;
    if (ts.isFunctionDeclaration(statement)) {
      if (statement.name && statement.body) record(statement.name.text, statement);
    } else {
      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const fn = decl.initializer;
        record(decl.name.text, (statement.declarationList.flags & ts.NodeFlags.Const) &&
          fn && ts.isFunctionExpression(fn) ? fn : undefined);
      }
    }
  }
  return { source, names, functions, program, model: formClass(source, form) };
}

export function resolveHandler(parsed: ReturnType<typeof parse>, binding: Binding) {
  if (parsed.model) return candidates(parsed.model, binding)[0];
  return parsed.functions.get(methodOf(binding.handler));
}

export function handlerIssues(project: Project, parsed: ReturnType<typeof parse>): BindingIssue[] {
  const issues: BindingIssue[] = [];
  for (const binding of project.bindings) {
    const { widget, handler } = binding;
    const name = handler.startsWith(project.form + ".") && /^[A-Za-z_]\w*$/.test(methodOf(handler)) ? methodOf(handler) : undefined;
    const fn = name && resolveHandler(parsed,binding);
    if (parsed.model && candidates(parsed.model,binding).length > 1) {
      issues.push({binding,kind:"conflict",
        message:`Multiple handlers for ${widget}.${binding.signal}. Keep one override or one decorated method.`});
      continue;
    }
    if (!fn) {
      issues.push({ binding, kind: "missing",
        message: `Missing handler ${handler} for ${widget}. Restore it in src/${project.form}.ts or disconnect this event.` });
      continue;
    }
    const params = metadata(project, widget).params;
    if (fn.asteriskToken || fn.parameters.length > params.length ||
        fn.parameters.some((p, i) => p.dotDotDotToken || !p.type ||
          p.type.getText() !== params[i].split(": ")[1]))
      issues.push({ binding, kind: "signature",
        message: `Invalid signature for ${handler} on ${widget}. Expected (${params.join(", ")}) in src/${project.form}.ts.` });
  }
  return issues;
}

// Only touch references to the imported form symbol. Similar-looking strings,
// comments, local variables shadowing the import and handler names are unrelated.
export function renameReferences(file: string, before: string, oldName: string, newName: string, bindings: Binding[] = []) {
  const { source, program, model } = parse(file, before);
  // Default-named handlers follow the control (btnRun_Click -> start_Click).
  // Custom (decorated) method names and function-export projects stay as they are.
  const handlers: Record<string, string> = {};
  const methods = new Map<string, string>();
  for (const b of model ? bindings.filter(b => b.widget === oldName) : []) {
    const from = defaultHandler(oldName, b.signal), to = defaultHandler(newName, b.signal);
    const prefix = b.handler.slice(0, b.handler.indexOf(".") + 1);
    if (b.handler !== prefix + from || model!.members.has(to) || bindings.some(o => o.handler === prefix + to)) continue;
    handlers[b.handler] = prefix + to;
    if (model!.overrides.has(from)) methods.set(from, to);
  }
  const checker = program.getTypeChecker();
  const forms = new Set<ts.Symbol>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
        || statement.moduleSpecifier.text.replace(/\.ts$/, "") !== `./generated/${basename(file, ".ts")}.generated`) continue;
    const imports = statement.importClause?.namedBindings;
    if (!imports || !ts.isNamedImports(imports)) continue;
    for (const item of imports.elements) {
      const symbol = checker.getSymbolAtLocation(item.name);
      if (symbol && ["form","events"].includes((item.propertyName ?? item.name).text)) forms.add(symbol);
    }
  }
  const edits: { start: number; end: number; text: string }[] = [];
  function formThis(node: ts.Node) {
    if (!model || node.kind !== ts.SyntaxKind.ThisKeyword) return false;
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.parent === model.node)
        return !ts.canHaveModifiers(parent) || !ts.getModifiers(parent)?.some(m=>m.kind === ts.SyntaxKind.StaticKeyword);
      if (ts.isClassLike(parent) || ts.isFunctionLike(parent) && !ts.isArrowFunction(parent)) return false;
    }
    return false;
  }
  function visit(node: ts.Node) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const symbol = checker.getSymbolAtLocation(node.expression);
      if (symbol && forms.has(symbol) || formThis(node.expression)) {
        const key = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
        if (ts.isPropertyAccessExpression(node) && node.name.text === oldName)
          edits.push({ start: key.getStart(source), end: key.end, text: newName });
        else if (ts.isStringLiteralLike(key) && key.text === oldName)
          edits.push({ start: key.getStart(source) + 1, end: key.end - 1, text: newName });
        else if (formThis(node.expression) && ts.isPropertyAccessExpression(node) && methods.has(node.name.text))
          edits.push({ start: key.getStart(source), end: key.end, text: methods.get(node.name.text)! });
      }
    }
    ts.forEachChild(node, visit);
  }
  for (const [from, to] of methods) {
    const name = model!.overrides.get(from)!.name;
    edits.push({ start: name.getStart(source), end: name.end, text: to });
  }
  visit(source);
  edits.sort((a, b) => a.start - b.start);
  let after = before;
  for (const edit of edits.reverse()) after = after.slice(0, edit.start) + edit.text + after.slice(edit.end);
  return { path: file, before, after, count: edits.length, handlers };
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
  if (parsed.model) return appendOverride(project, widget, signal, parsed.model, restore);
  const oldName = defaultHandler(widget, signal);
  const base = "on" + widget[0].toUpperCase() + widget.slice(1) + oldName.slice(widget.length + 1);
  const reserved = new Set(project.bindings.map(b => b.handler));
  const prefix = project.form + ".";
  if (restore !== undefined && (!restore.startsWith(prefix) || !/^[A-Za-z_]\w*$/.test(methodOf(restore)) || parsed.names.has(methodOf(restore))))
    throw Error(`Cannot recreate ${restore} safely. Check for an existing declaration or fix the binding.`);
  if (!restore) {
    for (const [id, fn] of parsed.functions) {
      if (!reserved.has(prefix + id) && (id === oldName || fn.name?.text === base))
        throw Error("Unbound export " + id + " already exists. Restore its event binding or rename the function.");
    }
  }
  // Keep the entire callback in one declaration. Renaming the function
  // expression never changes its export; deleting it leaves no dangling alias.
  let id = restore ? methodOf(restore) : "event_1";
  for (let n = 2; !restore && (parsed.names.has(id) || reserved.has(prefix + id)); n++) id = "event_" + n;
  const legacy = !/^event_[1-9]\d*$/.test(id);
  let name = base;
  for (let n = 2; parsed.names.has(name); n++) name = base + n;
  const declaration = legacy ? "export async function " + id : `export const ${id} = async function ${name}`;
  const nl = parsed.source.text.includes("\r\n") ? "\r\n" : "\n";
  const text = parsed.source.text + [
    "", "", declaration + "(" + meta.params.join(", ") + "): Promise<void> {",
    "  ", legacy ? "}" : "};", "",
  ].join(nl);
  return { text, binding: { widget, signal, handler: prefix + id } };
}

export function cursor(parsed: ReturnType<typeof parse>, binding: Binding) {
  const body = resolveHandler(parsed,binding)!.body!;
  const text = parsed.source.text;
  let offset = body.getStart() + 1;
  offset += /^(?:[ \t]*\r?\n)?[ \t]*/.exec(text.slice(offset))![0].length;
  return parsed.source.getLineAndCharacterOfPosition(offset);
}

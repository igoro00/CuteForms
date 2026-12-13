import ts from "typescript";
import type { Binding, Project } from "../../../packages/core/project.ts";
import { registry } from "../../../packages/ui-xml/index.ts";

export const formSource = (form: string) => `import { ${form}Form } from "./generated/${form}.generated";

export default class ${form} extends ${form}Form {
}
`;
export const mainSource = formSource("Main");

/** "Main.btnRun_Click" -> "btnRun_Click" */
export const methodOf = (handler: string) => handler.slice(handler.indexOf(".") + 1);

const lifecycle = ["onLoad", "onShown", "onClosing", "onClosed", "onResize"];
const reserved = new Set([...lifecycle, "dialog", "quit", "close", "runProcess", "constructor"]);
const has = (node: ts.HasModifiers, kind: ts.SyntaxKind) =>
  ts.getModifiers(node)?.some(m => m.kind === kind);

export function formClass(source: ts.SourceFile, form: string) {
  const bases = new Set<string>();
  const events = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
        || statement.moduleSpecifier.text.replace(/\.ts$/, "") !== `./generated/${form}.generated`) continue;
    const imports = statement.importClause?.namedBindings;
    if (!imports || !ts.isNamedImports(imports) || statement.importClause?.isTypeOnly) continue;
    for (const item of imports.elements) {
      if (item.isTypeOnly) continue;
      const imported = (item.propertyName ?? item.name).text;
      if (imported === form + "Form") bases.add(item.name.text);
      if (imported === "events") events.add(item.name.text);
    }
  }
  const node = source.statements.find((s): s is ts.ClassDeclaration =>
    ts.isClassDeclaration(s) && !!has(s, ts.SyntaxKind.DefaultKeyword));
  const base = node?.heritageClauses?.find(h => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0].expression;
  if (!node || !base || !ts.isIdentifier(base) || !bases.has(base.text)) {
    if (bases.size) throw Error(`Expected export default class ${form} extends ${form}Form in src/${form}.ts`);
    return;
  }
  const members = new Set<string>();
  const overrides = new Map<string, ts.MethodDeclaration>();
  const decorated: {widget: string; event: string; method: ts.MethodDeclaration}[] = [];
  for (const member of node.members) {
    if (ts.isConstructorDeclaration(member) && member.parameters.some(p => !p.questionToken && !p.initializer && !p.dotDotDotToken))
      throw Error(form + " must be constructible without arguments. Initialize state in onLoad().");
    if (!member.name || !ts.canHaveModifiers(member)) continue;
    const isStatic = has(member, ts.SyntaxKind.StaticKeyword);
    const name = member.name.getText(source);
    if (!isStatic) members.add(name);
    if (!ts.isMethodDeclaration(member) || !member.body) continue;
    const override = has(member, ts.SyntaxKind.OverrideKeyword);
    if (override && !isStatic) {
      if (overrides.has(name)) throw Error("Duplicate override " + name);
      overrides.set(name, member);
    }
    for (const decorator of ts.getDecorators(member) ?? []) {
      const expr = decorator.expression;
      if (!ts.isPropertyAccessExpression(expr) || !ts.isPropertyAccessExpression(expr.expression)) continue;
      const root = expr.expression.expression;
      if (!ts.isIdentifier(root) || !events.has(root.text)) continue;
      if (isStatic || !ts.isIdentifier(member.name) || lifecycle.includes(name) || override)
        throw Error("Use an instance method without override for " + decorator.getText(source));
      decorated.push({widget:expr.expression.name.text, event:expr.name.text, method:member});
    }
  }
  return {node, members, overrides, decorated};
}

export type FormClass = NonNullable<ReturnType<typeof formClass>>;

export function defaultHandler(widget: string, signal: string) {
  // WinForms-style suffix: clicked -> Click, otherwise the capitalized signal name.
  const name = signal.split("(")[0];
  return widget + "_" + (name === "clicked" ? "Click" : name[0].toUpperCase() + name.slice(1));
}

export function methodName(project: Project, widget: string, signal: string) {
  const existing = project.bindings.find(b => b.widget === widget && b.signal === signal);
  if (existing) return methodOf(existing.handler);
  const base = defaultHandler(widget, signal);
  let name = base;
  for (let n = 2; project.bindings.some(b => b.handler === project.form + "." + name) ||
       project.widgets.some(w => w.name === name); n++) name = base + n;
  return name;
}

export function candidates(model: FormClass, binding: Binding) {
  const methods = model.decorated.filter(d => d.widget === binding.widget &&
    d.event === binding.signal.split("(")[0]).map(d => d.method);
  const override = model.overrides.get(methodOf(binding.handler));
  if (override) methods.push(override);
  return methods;
}

// Only add links explicitly declared in source. Never prune the author's
// bindings: deleting a method or an external rename requires explicit repair.
// Unknown overrides and events are reported, not fatal: such a method is never
// called, so the rest of the form still runs. Strict tools reject them.
export function discover(project: Project, model: FormClass) {
  const bindings = [...project.bindings];
  const problems: {message: string; node: ts.Node}[] = [];
  const result = {...project, bindings};
  for (const w of project.widgets.slice(1)) {
    if (reserved.has(w.name) || model.members.has(w.name))
      throw Error(`Control ${w.name} conflicts with a form member. Choose another objectName.`);
    const signal = registry[w.className]?.signal;
    if (!signal || bindings.some(b => b.widget === w.name && b.signal === signal)) continue;
    const name = methodName(result, w.name, signal);
    const binding = {widget:w.name, signal, handler:project.form + "." + name};
    if (candidates(model,binding).length) bindings.push(binding);
  }
  for (const { widget, event, method } of model.decorated) {
    if (!bindings.some(b => b.widget === widget && b.signal.split("(")[0] === event))
      problems.push({node: method.name, message: `Unknown event ${widget}.${event}. Check the control name and signal.`});
  }
  for (const [name, method] of model.overrides) {
    if (!lifecycle.includes(name) && !bindings.some(b => b.handler === project.form + "." + name))
      problems.push({node: method.name, message: `Unknown override ${name}. Use @events.control.signal for a custom method name.`});
  }
  return {project: result, problems};
}

export function appendOverride(project: Project, widget: string, signal: string, model: FormClass, restore?: string) {
  const name = methodName(project, widget, signal);
  if (!/^[A-Za-z_]\w*$/.test(name) || reserved.has(name) || model.members.has(name) ||
      (restore && restore !== project.form + "." + name))
    throw Error(`Cannot create override ${name} safely. Check for an existing declaration.`);
  const source = model.node.getSourceFile();
  const nl = source.text.includes("\r\n") ? "\r\n" : "\n";
  const params = registry[project.widgets.find(w=>w.name === widget)!.className].params;
  const at = model.node.getEnd() - 1;
  const before = source.text.slice(0,at);
  const stub = [`  override async ${name}(${params.join(", ")}): Promise<void> {`, "    ", "  }", ""].join(nl);
  const text = before + (before.endsWith("\n") && !model.node.members.length ? "" : nl) + stub + source.text.slice(at);
  return {text, binding:{widget, signal, handler:project.form + "." + name}};
}

export function classSource(project: Project) {
  const fields: string[] = [], methods: string[] = [], decorators: string[] = [];
  for (const widget of project.widgets.slice(1)) {
    const meta = registry[widget.className];
    if (!meta || reserved.has(widget.name)) continue;
    const key = JSON.stringify(widget.name);
    fields.push(`  readonly [${key}]: typeof form[${key}] = control(${key}, this.formId);`);
    if (!meta.signal) continue;
    const method = methodName(project, widget.name, meta.signal);
    if (/^[A-Za-z_]\w*$/.test(method) && !reserved.has(method) &&
        !project.widgets.some(w => w.name === method) && !methods.some(m => m.startsWith(`  protected async ${method}(`)))
      methods.push(`  protected async ${method}(${meta.params.join(", ")}): Promise<void> {}`);
    decorators.push(`  [${key}]: { ${meta.signal.split("(")[0]}: EventMarker<[${meta.params.join(", ")}]> };`);
  }
  return `
export class ${project.form}Form extends Form {
  static override readonly formName = ${JSON.stringify(project.form)};
${fields.join("\n")}
${methods.join("\n")}
}

export const events = eventMarkers<{
${decorators.join("\n")}
}>();
`;
}

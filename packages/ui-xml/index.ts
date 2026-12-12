import { SaxesParser } from "saxes";

export type Widget = {
  name: string;
  className: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  enabled: boolean;
  visible: boolean;
  checked: boolean;
  editable: boolean;
};

type Metadata = {
  width: number;
  height: number;
  text: string;
  signal: string | null;
  params: string[];
  properties: string[];
};

const common = ["enabled", "visible", "text"];
export const registry: Record<string, Metadata> = Object.assign(Object.create(null), {
  QPushButton: { width: 120, height: 32, text: "Button", signal: "clicked(bool)", params: ["checked: boolean"], properties: common },
  QLineEdit: { width: 180, height: 32, text: "", signal: "textChanged(QString)", params: ["text: string"], properties: common },
  QTextEdit: { width: 220, height: 100, text: "", signal: "textChanged()", params: [], properties: common },
  QLabel: { width: 120, height: 24, text: "Label", signal: null, params: [], properties: common },
  QCheckBox: { width: 140, height: 32, text: "Check box", signal: "toggled(bool)", params: ["checked: boolean"], properties: [...common, "checked"] },
});

// Retain the source for exact preservation of comments, whitespace, extension
// elements and property metadata. Offsets and JS slices both use UTF-16.
type Element = {
  tag: string;
  attrs: Record<string, string>;
  children: Element[];
  text: string;
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
};

function parse(xml: string) {
  if (xml.length > 4 * 1024 * 1024) throw Error("UI document exceeds 4 MiB");
  const parser = new SaxesParser();
  const elements: Element[] = [];
  const stack: Element[] = [];
  parser.on("doctype", () => { throw Error("DOCTYPE is forbidden in UI documents"); });
  parser.on("opentag", ({ name, attributes }) => {
    if (stack.length > 128 || elements.length >= 100000) throw Error("UI document too complex");
    const openEnd = parser.position;
    const element: Element = {
      tag: name, attrs: attributes, children: [], text: "",
      start: xml.lastIndexOf("<", openEnd - 1), openEnd, closeStart: openEnd, end: openEnd,
    };
    stack.at(-1)?.children.push(element);
    stack.push(element);
    elements.push(element);
  });
  const append = (value: string) => {
    const current = stack.at(-1);
    if (current) current.text += value;
  };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    const element = stack.pop()!;
    element.end = parser.position;
    if (element.end !== element.openEnd) element.closeStart = xml.lastIndexOf("<", element.end - 1);
  });
  parser.write(xml).close();
  const ui = elements[0]!;
  const roots = ui.children.filter(child => child.tag === "widget");
  if (ui.tag !== "ui" || ui.attrs.version !== "4.0" || roots.length !== 1)
    throw Error("Expected Qt Designer <ui version=\"4.0\"> with one root widget");
  const root = roots[0]!;
  const nodes = elements.filter(element => element.tag === "widget");
  const seen = new Set<string>();
  const direct = new Set(root.children);
  const absolute = root.attrs.class === "QWidget" && !root.children.some(c => c.tag === "layout");
  const widgets = nodes.map((node): Widget => {
    const { name, class: className } = node.attrs;
    if (!name || !className) throw Error("Missing widget name or class");
    if (seen.has(name)) throw Error("Duplicate widget name " + name);
    seen.add(name);
    const defaults = registry[className];
    const rect = property(node, "geometry")?.children.find(c => c.tag === "rect");
    const number = (key: string, fallback: number) => {
      const field = rect?.children.find(c => c.tag === key);
      if (!field) return fallback;
      const value = Number(field.text);
      if (!Number.isSafeInteger(value)) throw Error("Invalid " + key + " of " + name);
      return value;
    };
    const flag = (key: string, fallback: boolean) => {
      const field = property(node, key)?.children.find(c => c.tag === "bool");
      if (!field) return fallback;
      if (!["true", "false"].includes(field.text.trim())) throw Error("Invalid " + key + " of " + name);
      return field.text.trim() === "true";
    };
    return {
      name, className,
      editable: absolute && direct.has(node) && !!defaults,
      x: number("x", 0), y: number("y", 0),
      width: number("width", defaults?.width ?? 640), height: number("height", defaults?.height ?? 480),
      text: property(node, textKey(className))?.children.find(c => c.tag === "string")?.text ?? "",
      enabled: flag("enabled", true), visible: flag("visible", true), checked: flag("checked", false),
    };
  });
  return { root, elements, nodes, widgets, absolute };
}

function property(node: Element, key: string) {
  return node.children.find(c => c.tag === "property" && c.attrs.name === key);
}

function textKey(className: string) {
  return className === "QTextEdit" ? "plainText" : "text";
}

export function parseUi(xml: string): Widget[] {
  return parse(xml).widgets;
}

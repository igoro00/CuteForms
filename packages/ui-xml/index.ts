import { SaxesParser } from "saxes";

export const layoutKinds = ["QVBoxLayout", "QHBoxLayout", "QGridLayout"] as const;
export type LayoutKind = typeof layoutKinds[number];

export type WindowProperties = {
  windowTitle: string;
  width: number;
  height: number;
  minimumWidth: number;
  minimumHeight: number;
  maximumWidth: number;
  maximumHeight: number;
};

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
  value: number;
  minimum: number;
  maximum: number;
  currentIndex: number;
  currentRow: number;
  items: string[];
  columns: string[];
  rows: string[][];
  tabs: string[];
  /** Controls can be dropped into it: the form, a group box or a tab page. */
  container: boolean;
  /** For containers: their layout, "" for absolute positions. */
  layout: "" | LayoutKind;
  /** Placed by its container's layout: no own position; grid cell if any. */
  managed: boolean;
  row: number;
  column: number;
  toolTip: string;
  placeholderText: string;
  readOnly: boolean;
  editable: boolean;
  /** Containing group box, or "" for the form itself. Coordinates are relative to it. */
  parent: string;
  window?: WindowProperties;
};

type Metadata = {
  width: number;
  height: number;
  text: string;
  signal: string | null;
  params: string[];
  properties: string[];
  defaults?: Partial<Widget>;
};

// How each supported property is stored in Qt Designer XML.
export const propertyTypes: Record<string, "string" | "bool" | "number" | "items" | "rows"> = {
  columns: "items", rows: "rows", tabs: "items",
  text: "string", enabled: "bool", visible: "bool", checked: "bool",
  minimum: "number", maximum: "number", value: "number", currentIndex: "number", currentRow: "number", items: "items",
  toolTip: "string", placeholderText: "string", readOnly: "bool",
};

const common = ["enabled", "visible", "text", "toolTip"];
const editor = [...common, "placeholderText", "readOnly"];
// Minimum and maximum precede value: Qt applies properties in document order.
const range = ["enabled", "visible", "toolTip", "minimum", "maximum", "value"];
export const registry: Record<string, Metadata> = Object.assign(Object.create(null), {
  QPushButton: { width: 120, height: 32, text: "Button", signal: "clicked(bool)", params: ["checked: boolean"], properties: common },
  QLineEdit: { width: 180, height: 32, text: "", signal: "textChanged(QString)", params: ["text: string"], properties: editor },
  QTextEdit: { width: 220, height: 100, text: "", signal: "textChanged()", params: [], properties: editor },
  QLabel: { width: 120, height: 24, text: "Label", signal: null, params: [], properties: common },
  QCheckBox: { width: 140, height: 32, text: "Check box", signal: "toggled(bool)", params: ["checked: boolean"], properties: [...common, "checked"] },
  QComboBox: { width: 160, height: 32, text: "", signal: "currentIndexChanged(int)", params: ["index: number"],
    properties: ["enabled", "visible", "toolTip", "items", "currentIndex"], defaults: { items: ["Item 1", "Item 2"], currentIndex: 0 } },
  QSpinBox: { width: 100, height: 32, text: "", signal: "valueChanged(int)", params: ["value: number"],
    properties: [...range, "readOnly"], defaults: { minimum: 0, maximum: 99, value: 0 } },
  QProgressBar: { width: 200, height: 24, text: "", signal: null, params: [], properties: range,
    defaults: { minimum: 0, maximum: 100, value: 0 } },
  QTableWidget: { width: 300, height: 150, text: "", signal: "cellClicked(int,int)", params: ["row: number", "column: number"],
    properties: ["enabled", "visible", "toolTip", "columns", "rows"],
    defaults: { columns: ["Column 1", "Column 2"], rows: [["", ""], ["", ""]] } },
  QTabWidget: { width: 300, height: 200, text: "", signal: "currentChanged(int)", params: ["index: number"],
    properties: ["enabled", "visible", "toolTip", "tabs", "currentIndex"], defaults: { tabs: ["Tab 1", "Tab 2"], currentIndex: 0 } },
  QGroupBox: { width: 220, height: 140, text: "GroupBox", signal: null, params: [],
    properties: ["enabled", "visible", "text", "toolTip"] },
  QListWidget: { width: 200, height: 120, text: "", signal: "currentRowChanged(int)", params: ["row: number"],
    properties: ["enabled", "visible", "toolTip", "items", "currentRow"], defaults: { items: ["Item 1", "Item 2", "Item 3"] } },
});

export function newWidget(className: string, name: string, x: number, y: number): Widget {
  const meta = registry[className];
  if (!meta) throw Error("Unsupported control");
  return { name, className, x, y, width: meta.width, height: meta.height, text: meta.text, editable: true,
    parent: "", enabled: true, visible: true, checked: false, value: 0, minimum: 0, maximum: 99, currentIndex: -1, currentRow: -1, items: [], columns: [], rows: [], tabs: [], container: className === "QGroupBox", layout: "", managed: false, row: 0, column: 0, toolTip: "", placeholderText: "", readOnly: false,
    ...meta.defaults };
}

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
  // Nearest enclosing widget (also through <layout><item>), so every widget has an owner.
  const up = new Map<Element, Element>();
  for (const element of elements) for (const child of element.children) up.set(child, element);
  // Layouts we edit: one vertical, horizontal or grid layout whose items each hold one
  // widget. Nested layouts and spacers stay Qt Designer's.
  const layoutOf = (node: Element) => node.children.filter(c => c.tag === "layout");
  const simple = (layout: Element) => (layoutKinds as readonly string[]).includes(layout.attrs.class) &&
    layout.children.every(c => c.tag === "property" || (c.tag === "item" &&
      c.children.length === 1 && c.children[0].tag === "widget"));
  const canHold = (node: Element) => layoutOf(node).length === 0 || (layoutOf(node).length === 1 && simple(layoutOf(node)[0]));
  const absolute = root.attrs.class === "QWidget" && canHold(root);
  const owner = new Map<Element, Element>();
  for (const node of nodes) {
    let at = up.get(node);
    while (at && at.tag !== "widget") at = up.get(at);
    if (at) owner.set(node, at);
  }
  // Directly in its container, or in an item of the container's simple layout.
  const managedIn = (node: Element) => up.get(node)?.tag === "item" && up.get(up.get(node)!)?.tag === "layout" &&
    up.get(up.get(up.get(node)!)!) === owner.get(node) && simple(up.get(up.get(node)!)!);
  const direct = (node: Element) => up.get(node) === owner.get(node) || managedIn(node);
  const free = (node: Element) => canHold(node) && direct(node);
  // A tab page is a plain QWidget directly inside a tab widget we can edit.
  const page = (node: Element) => node.attrs.class === "QWidget" && owner.get(node)?.attrs.class === "QTabWidget" &&
    up.get(node) === owner.get(node) && free(owner.get(node)!) && container(owner.get(owner.get(node)!));
  const container = (node: Element | undefined): boolean => !node ? false : node === root ? absolute
    : ((node.attrs.class === "QGroupBox" && container(owner.get(node))) || page(node)) && free(node);
  const widgets = nodes.map((node): Widget => {
    const { name, class: className } = node.attrs;
    if (!name || !className) throw Error("Missing widget name or class");
    if (seen.has(name)) throw Error("Duplicate widget name " + name);
    seen.add(name);
    const defaults = registry[className];
    const rect = property(node, "geometry")?.children.find(c => c.tag === "rect");
    const number = (key: string, fallback: number, container = rect) => {
      const field = container?.children.find(c => c.tag === key);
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
    const string = (key: string) => property(node, key)?.children.find(c => c.tag === "string")?.text ?? "";
    const int = (key: string, fallback: number) => {
      const field = property(node, key)?.children.find(c => c.tag === "number");
      return field ? number("number", fallback, property(node, key)) : fallback;
    };
    const cellText = (e: Element) => property(e, "text")?.children.find(c => c.tag === "string")?.text ?? "";
    const table = className === "QTableWidget";
    const pages = className === "QTabWidget" ? node.children.filter(c => c.tag === "widget") : [];
    const tabs = pages.map(p => p.children.find(c => c.tag === "attribute" && c.attrs.name === "title")
      ?.children.find(c => c.tag === "string")?.text ?? "");
    const items = table ? [] : node.children.filter(c => c.tag === "item").map(cellText);
    const columns = table ? node.children.filter(c => c.tag === "column").map(cellText) : [];
    const rows: string[][] = table ? node.children.filter(c => c.tag === "row").map(() => columns.map(() => "")) : [];
    for (const cell of table ? node.children.filter(c => c.tag === "item") : []) {
      const r = Number(cell.attrs.row), c = Number(cell.attrs.column);
      if (rows[r] && c >= 0 && c < columns.length) rows[r][c] = cellText(cell);
    }
    const widget: Widget = {
      name, className,
      editable: node !== root && !!defaults && direct(node) && container(owner.get(node)),
      parent: node === root || owner.get(node) === root ? "" : owner.get(node)?.attrs.name ?? "",
      x: number("x", 0), y: number("y", 0),
      width: number("width", defaults?.width ?? 640), height: number("height", defaults?.height ?? 480),
      text: property(node, textKey(className))?.children.find(c => c.tag === "string")?.text ?? "",
      enabled: flag("enabled", true), visible: flag("visible", true), checked: flag("checked", false),
      minimum: int("minimum", 0), maximum: int("maximum", className === "QProgressBar" ? 100 : 99),
      value: int("value", 0), currentIndex: int("currentIndex", (className === "QComboBox" && items.length) || pages.length ? 0 : -1),
      currentRow: int("currentRow", -1), items, columns, rows, tabs, container: container(node),
      layout: container(node) ? (layoutOf(node)[0]?.attrs.class ?? "") as Widget["layout"] : "",
      managed: managedIn(node), row: Number(up.get(node)?.attrs.row ?? 0) || 0, column: Number(up.get(node)?.attrs.column ?? 0) || 0,
      toolTip: string("toolTip"), placeholderText: string("placeholderText"), readOnly: flag("readOnly", false),
    };
    if (node === root && absolute) {
      const size = (propertyName: string, key: string, fallback: number) => {
        const size = property(node, propertyName)?.children.find(c => c.tag === "size");
        return size ? number(key, fallback, size) : fallback;
      };
      widget.window = {
        windowTitle: property(node, "windowTitle")?.children.find(c => c.tag === "string")?.text ?? "",
        width: widget.width, height: widget.height,
        minimumWidth: size("minimumSize","width",0), minimumHeight: size("minimumSize","height",0),
        maximumWidth: size("maximumSize","width",16777215), maximumHeight: size("maximumSize","height",16777215),
      };
    }
    return widget;
  });
  return { root, elements, nodes, widgets, absolute, up };
}

function property(node: Element, key: string) {
  return node.children.find(c => c.tag === "property" && c.attrs.name === key);
}

function textKey(className: string) {
  return className === "QTextEdit" ? "plainText" : className === "QGroupBox" ? "title" : "text";
}

function containerNode(parsed: ReturnType<typeof parse>, parent: string) {
  if (!parent) {
    if (!parsed.absolute) unsafe("Unsupported container or layout");
    return parsed.root;
  }
  const index = parsed.widgets.findIndex(w => w.name === parent);
  if (!parsed.widgets[index]?.container) unsafe("Unsupported container " + parent);
  return parsed.nodes[index];
}

// Add a widget's XML to a container: into its layout (as a new <item>) or as a child.
function appendInto(xml: string, target: Element, widgetXml: string): Edit {
  const layout = target.children.find(c => c.tag === "layout");
  if (!layout) return appendChild(xml, target, widgetXml + "\n");
  const rows = layout.children.filter(c => c.tag === "item").map(i => Number(i.attrs.row ?? -1));
  const cell = layout.attrs.class === "QGridLayout" ? ` row="${Math.max(-1, ...rows) + 1}" column="0"` : "";
  return appendChild(xml, layout, `<item${cell}>${widgetXml}</item>\n`);
}

// The element that holds a widget in its container: the widget, or its layout item.
function slot(parsed: ReturnType<typeof parse>, node: Element) {
  return parsed.widgets[parsed.nodes.indexOf(node)].managed ? parsed.up.get(node)! : node;
}

function appendChild(xml: string, target: Element, text: string): Edit {
  if (target.end === target.openEnd) return insert(xml, target, text);
  const at = target.children.find(c => c.tag === "zorder")?.start ?? target.closeStart;
  return { from: at, to: at, text };
}

/** Move a control into another group box or onto the form, at new relative coordinates. */
export function moveWidget(xml: string, name: string, parent: string, x: number, y: number): string {
  const parsed = parse(xml);
  const index = parsed.widgets.findIndex(w => w.name === name);
  const node = parsed.nodes[index];
  if (!node || !parsed.widgets[index].editable) unsafe("Unknown, nested or layout-managed widget " + name);
  if (parsed.widgets[index].parent === parent) return updateWidget(xml, name, { x, y });
  const target = containerNode(parsed, parent);
  if (target.start >= node.start && target.end <= node.end) throw Error("Cannot move a group box into itself");
  // References by z-order or buddies would point into the wrong parent.
  checkReferences(parsed.elements, name);
  const from = slot(parsed, node);
  const moved = render(xml, [{ from: from.start, to: from.end, text: "" },
    appendInto(xml, target, xml.slice(node.start, node.end))]);
  return updateWidget(moved, name, { x, y });
}

/** Move a control one place earlier (-1) or later (+1) in a vertical or horizontal layout. */
export function reorderWidget(xml: string, name: string, delta: -1 | 1): string {
  const parsed = parse(xml);
  const index = parsed.widgets.findIndex(w => w.name === name);
  const widget = parsed.widgets[index];
  if (!widget?.editable || !widget.managed) unsafe("Not in an editable layout: " + name);
  const item = parsed.up.get(parsed.nodes[index])!;
  const layout = parsed.up.get(item)!;
  if (layout.attrs.class === "QGridLayout") unsafe("Reordering grid cells");
  const items = layout.children.filter(c => c.tag === "item");
  const other = items[items.indexOf(item) + delta];
  if (!other) return xml;
  const [a, b] = delta < 0 ? [other, item] : [item, other];
  return render(xml, [{ from: a.start, to: b.end,
    text: xml.slice(b.start, b.end) + xml.slice(a.end, b.start) + xml.slice(a.start, a.end) }]);
}

/**
 * Lay out a container's controls (kind) or break its layout (""). Controls are
 * ordered by position; their geometry stays in the XML (Qt ignores it inside a
 * layout), so breaking the layout restores where they were.
 */
export function setLayout(xml: string, parent: string, kind: "" | LayoutKind): string {
  const parsed = parse(xml);
  const target = containerNode(parsed, parent);
  const owned = parsed.widgets.filter((w, i) => w.parent === parent && w.editable && parsed.nodes[i] !== target &&
    !(w.container && w.className === "QWidget"));
  const layout = target.children.find(c => c.tag === "layout");
  const nodeOf = (w: Widget) => parsed.nodes[parsed.widgets.indexOf(w)];
  if (!kind) {
    if (!layout) return xml;
    // Designer-made layouts may lack positions: stack those below each other.
    let y = 10;
    const missing: Widget[] = [];
    const children = owned.map(w => {
      const node = nodeOf(w);
      if (!property(node, "geometry")) missing.push(w);
      return xml.slice(node.start, node.end) + "\n";
    }).join("");
    let next = render(xml, [{ from: layout.start, to: layout.end, text: children.trimEnd() }]);
    for (const w of missing) {
      next = updateWidget(next, w.name, { x: 10, y, width: w.width, height: w.height });
      y += w.height + 6;
    }
    return next;
  }
  if (layout) unsafe("This container already has a layout. Break it first");
  if (target.children.some(c => c.tag === "widget" && !owned.some(w => nodeOf(w) === c)))
    unsafe("The container holds controls this editor cannot place");
  if (!(layoutKinds as readonly string[]).includes(kind)) throw Error("Unknown layout " + kind);
  // Order: rows top to bottom (a control starts a new row below half the row's height), then left to right.
  const sorted = [...owned].sort((a, b) => kind === "QHBoxLayout" ? a.x - b.x : a.y - b.y || a.x - b.x);
  const cells: { w: Widget; row: number; column: number }[] = [];
  if (kind === "QGridLayout") {
    let row = -1, top = -Infinity, height = 0;
    const rows: Widget[][] = [];
    for (const w of sorted) {
      if (w.y >= top + height / 2) { rows[++row] = []; top = w.y; height = w.height; }
      rows[row].push(w);
    }
    rows.forEach((r, i) => r.sort((a, b) => a.x - b.x).forEach((w, j) => cells.push({ w, row: i, column: j })));
  } else sorted.forEach((w, i) => cells.push({ w, row: i, column: 0 }));
  const names = new Set(parsed.elements.map(e => e.attrs.name).filter(Boolean));
  const stem = { QVBoxLayout: "verticalLayout", QHBoxLayout: "horizontalLayout", QGridLayout: "gridLayout" }[kind];
  let layoutName = stem;
  for (let n = 2; names.has(layoutName); n++) layoutName = stem + "_" + n;
  const items = cells.map(({ w, row, column }) => {
    const node = nodeOf(w);
    const cell = kind === "QGridLayout" ? ` row="${row}" column="${column}"` : "";
    return `<item${cell}>${xml.slice(node.start, node.end)}</item>\n`;
  }).join("");
  const edits: Edit[] = owned.map(w => ({ from: nodeOf(w).start, to: nodeOf(w).end, text: "" }));
  edits.push(appendChild(xml, target, `<layout class="${kind}" name="${layoutName}">\n${items}</layout>\n`));
  return render(xml, edits);
}

export function parseUi(xml: string): Widget[] {
  return parse(xml).widgets;
}

function unsafe(reason: string): never {
  throw Error(reason + ". Use Qt Designer for this edit");
}

function validateName(name: string, widgets: Widget[]) {
  if (typeof name !== "string" || !/^[A-Za-z_]\w*$/.test(name) || name === "__proto__")
    throw Error("Invalid widget name " + name);
  if (widgets.some(w => w.name === name)) throw Error("Duplicate widget name " + name);
}

function checkReferences(elements: Element[], name: string) {
  for (const element of elements) {
    if (["sender", "receiver", "tabstop", "zorder"].includes(element.tag) && element.text.trim() === name)
      unsafe("Widget referenced by " + element.tag);
    if (element.attrs.name === "buddy" && element.children.some(child => child.text === name))
      unsafe("Widget referenced by buddy");
    if (element.attrs.name === "styleSheet" && element.children.some(child => child.text.includes(name)))
      unsafe("Widget referenced by stylesheet");
  }
}

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;");
}

type Edit = { from: number; to: number; text: string };

function render(xml: string, edits: Edit[]) {
  for (const { from, to, text } of edits.sort((a, b) => b.from - a.from)) {
    xml = xml.slice(0, from) + text + xml.slice(to);
  }
  parseUi(xml);
  return xml;
}

function insert(xml: string, node: Element, text: string): Edit {
  if (node.openEnd === node.end)
    return { from: node.end - 2, to: node.end, text: ">" + text + "</" + node.tag + ">" };
  const firstChild = node.children.findIndex(c => !["property", "attribute"].includes(c.tag));
  let at = firstChild < 0 ? node.closeStart : node.children[firstChild].start;
  const previous = node.children[firstChild < 0 ? node.children.length - 1 : firstChild - 1]?.end ?? node.openEnd;
  // Keep comments introducing a child next to that child.
  if (xml.slice(previous, at).includes("<!--")) at = previous;
  return { from: at, to: at, text };
}

const geometry = ["x", "y", "width", "height"] as const;

function scalar(xml: string, element: Element, text: string): Edit {
  if (element.openEnd === element.end) return insert(xml, element, text);
  if (xml.slice(element.openEnd, element.closeStart).includes("<")) unsafe("Mixed XML content");
  return { from: element.openEnd, to: element.closeStart, text };
}

export function updateWindow(xml: string, patch: Partial<WindowProperties>): string {
  const { root, widgets } = parse(xml);
  const form = widgets[0];
  const current = form.window;
  if (!current) unsafe("Unsupported window or layout");
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw Error("Invalid window properties");
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(current,key)) throw Error("Unknown window property " + key);
    if (key === "windowTitle") {
      if (typeof value !== "string" || value.length > 4096) throw Error("Invalid window title");
    } else {
      const lower = key.startsWith("minimum") ? 0 : 1;
      const upper = key.startsWith("maximum") ? 16777215 : 4096;
      if (typeof value !== "number" || !Number.isInteger(value) || value < lower || value > upper)
        throw Error(`${key} must be an integer from ${lower} to ${upper}`);
    }
  }
  const next = { ...current, ...patch };
  for (const axis of ["width", "height"] as const) {
    const [minKey,maxKey] = axis === "width" ? ["minimumWidth","maximumWidth"] : ["minimumHeight","maximumHeight"];
    if (![axis,minKey,maxKey].some(k => Object.hasOwn(patch,k))) continue;
    const min = axis === "width" ? next.minimumWidth : next.minimumHeight;
    const max = axis === "width" ? next.maximumWidth : next.maximumHeight;
    if (min > max) throw Error(`Minimum ${axis} cannot exceed maximum ${axis}`);
    if (Object.hasOwn(patch,axis) && (next[axis] < min || next[axis] > max))
      throw Error(`Window ${axis} must be between ${min} and ${max}`);
    next[axis] = Math.max(min, Math.min(max, next[axis]));
  }

  const edits: Edit[] = [];
  let additions = "";
  function change(name: string, type: string, fields: Record<string,number> | string) {
    const existing = root.children.filter(c => c.tag === "property" && c.attrs.name === name);
    if (!existing.length) {
      const text = typeof fields === "string" ? fields :
        Object.entries(fields).map(([k,v])=>`<${k}>${v}</${k}>`).join("");
      additions += `<property name="${name}"><${type}>${text}</${type}></property>\n`;
      return;
    }
    const value = existing[0].children[0];
    if (existing.length !== 1 || existing[0].children.length !== 1 || value?.tag !== type)
      unsafe("Unsupported " + name);
    if (typeof fields === "string") edits.push(scalar(xml,value,fields));
    else for (const [key,n] of Object.entries(fields)) {
      const matches = value.children.filter(c => c.tag === key);
      if (matches.length !== 1) unsafe("Unsupported " + name);
      if (Number(matches[0].text) !== n) edits.push(scalar(xml,matches[0],String(n)));
    }
  }
  if (next.windowTitle !== current.windowTitle) change("windowTitle","string",escape(next.windowTitle));
  if (next.width !== current.width || next.height !== current.height)
    change("geometry","rect",{ x:form.x, y:form.y, width:next.width, height:next.height });
  if (next.minimumWidth !== current.minimumWidth || next.minimumHeight !== current.minimumHeight)
    change("minimumSize","size",{width:next.minimumWidth,height:next.minimumHeight});
  if (next.maximumWidth !== current.maximumWidth || next.maximumHeight !== current.maximumHeight)
    change("maximumSize","size",{width:next.maximumWidth,height:next.maximumHeight});
  if (additions) edits.push(insert(xml,root,additions));
  return render(xml,edits);
}

export function addWidget(xml: string, widget: Widget): string {
  const parsed = parse(xml);
  const { widgets } = parsed;
  const target = containerNode(parsed, widget.parent ?? "");
  const metadata = registry[widget.className];
  if (!metadata || typeof widget.className !== "string") unsafe("Unsupported widget");
  validateName(widget.name, widgets);
  const fields: Partial<Widget> = { x: widget.x, y: widget.y, width: widget.width, height: widget.height };
  for (const key of metadata.properties) {
    const value = widget[key as keyof Widget];
    // Write only non-default flags, lists and optional strings; always write text and numbers.
    const kind = propertyTypes[key];
    if (kind === "bool" ? value !== (key !== "checked" && key !== "readOnly")
        : kind === "number" || key === "text" || (value as string | string[]).length)
      Object.assign(fields, { [key]: value });
  }
  const tag = '<widget class="' + widget.className + '" name="' + widget.name + '"></widget>\n';
  return updateWidget(render(xml, [appendInto(xml, target, tag.trimEnd())]), widget.name, fields);
}

export function updateWidget(xml: string, name: string, patch: Partial<Widget>): string {
  const { widgets, elements, nodes } = parse(xml);
  const index = widgets.findIndex(w => w.name === name);
  const current = widgets[index];
  if (!current?.editable) unsafe("Unknown, nested or layout-managed widget " + name);
  const node = nodes[index]!;
  const metadata = registry[current.className]!;
  const edits: Edit[] = [];
  let additions = "";
  let items: string[] | undefined;
  let tableChanged = false;
  // Rename tab pages in place, append new empty pages, remove trailing empty pages.
  function tabEdits(titles: string[]) {
    const pages = node.children.filter(c => c.tag === "widget");
    const names = new Set(widgets.map(w => w.name));
    let added = "";
    titles.forEach((title, i) => {
      const page = pages[i];
      if (!page) {
        let n = i + 1;
        while (names.has("tab" + n)) n++;
        names.add("tab" + n);
        added += `<widget class="QWidget" name="tab${n}"><attribute name="title"><string>${escape(title)}</string></attribute></widget>\n`;
        return;
      }
      const attr = page.children.find(c => c.tag === "attribute" && c.attrs.name === "title");
      const field = attr?.children.find(c => c.tag === "string");
      if (field) edits.push(scalar(xml, field, escape(title)));
      else if (!attr) edits.push(insert(xml, page, `<attribute name="title"><string>${escape(title)}</string></attribute>\n`));
      else unsafe("Unsupported tab title");
    });
    for (const page of pages.slice(titles.length)) {
      if (page.children.some(c => c.tag !== "attribute")) throw Error(`Tab ${page.attrs.name} still has controls. Move or delete them first`);
      edits.push({ from: page.start, to: page.end, text: "" });
    }
    // New pages go after the existing ones, in one edit to keep their order.
    if (added) edits.push(appendChild(xml, node, added));
  }

  const next = { ...current, ...patch };
  const changed = geometry.filter(key => Object.hasOwn(patch, key));
  if (changed.length) {
    for (const key of geometry) {
      const n = next[key];
      const min = key === "x" || key === "y" ? -32768 : 1;
      if (!Number.isInteger(n) || n < min || n > 32767) throw Error("Invalid " + key);
    }
    const existing = property(node, "geometry");
    if (existing) {
      const rect = existing.children.find(c => c.tag === "rect");
      for (const key of changed) {
        const field = rect?.children.find(c => c.tag === key);
        if (!field) unsafe("Unsupported geometry");
        edits.push(scalar(xml, field, String(next[key])));
      }
    } else {
      additions += '<property name="geometry"><rect>' +
        geometry.map(k => "<" + k + ">" + next[k] + "</" + k + ">").join("") + "</rect></property>\n";
    }
  }
  for (const [key, value] of Object.entries(patch)) {
    if (geometry.some(k => k === key)) continue;
    if (key === "name") {
      if (next.name === current.name) continue;
      validateName(next.name, widgets);
      checkReferences(elements, name);
      const opening = xml.slice(node.start, node.openEnd);
      const attr = [...opening.matchAll(/\s+([^\s=]+)\s*=\s*("[^"]*"|'[^']*')/g)].find(m => m[1] === "name");
      if (!attr) unsafe("Unsupported name attribute");
      const to = node.start + attr.index! + attr[0].length - 1;
      edits.push({ from: to - attr[2]!.length + 2, to, text: next.name });
      continue;
    }
    if (!metadata.properties.includes(key)) unsafe("Unsupported property " + key);
    const kind = propertyTypes[key];
    const strings = (list: unknown) => Array.isArray(list) && list.length <= 10000 &&
      list.every(v => typeof v === "string" && v.length <= 4096);
    if (kind === "items" || kind === "rows") {
      if (kind === "items" ? !strings(value) : !Array.isArray(value) || value.length > 10000 || !value.every(strings))
        throw Error("Invalid " + key);
      if (key === "items") items = value as string[];
      else if (key === "tabs") tabEdits(value as string[]);
      else tableChanged = true;
      continue;
    }
    if (kind === "number" ? !Number.isInteger(value) || Math.abs(value as number) > 2147483647
        : typeof value !== (kind === "string" ? "string" : "boolean")) throw Error("Invalid " + key);
    if (key === "text" && property(node, "html")) unsafe("Rich text");
    const propName = key === "text" ? textKey(current.className) : key;
    const existing = property(node, propName);
    const type = kind === "bool" ? "bool" : kind;
    const text = escape(String(value));
    const element = '<property name="' + propName + '"><' + type + ">" + text + "</" + type + "></property>\n";
    const valueProperty = property(node, "value");
    if (existing) {
      const field = existing.children.find(c => c.tag === type);
      if (!field) unsafe("Unsupported " + propName);
      edits.push(scalar(xml, field, text));
    } else if ((key === "minimum" || key === "maximum") && valueProperty) {
      // A range must be known before Qt applies the value, or the value is clamped.
      edits.push({ from: valueProperty.start, to: valueProperty.start, text: element });
    } else {
      additions += element;
    }
  }
  const textElement = (tag: string, value: string, attrs = "") =>
    `<${tag}${attrs}><property name="text"><string>${escape(value)}</string></property></${tag}>\n`;
  let list: string | undefined, tags: string[] = [];
  if (items) {
    list = items.map(i => textElement("item", i)).join("");
    tags = ["item"];
  }
  if (tableChanged) {
    // Qt Designer order: rows, columns, then the non-empty cells.
    const { columns, rows } = next;
    if (rows.some(r => r.length > columns.length)) throw Error("A row has more cells than there are columns");
    list = rows.map(() => "<row/>\n").join("") + columns.map(c => textElement("column", c)).join("") +
      rows.flatMap((r, i) => r.map((cell, j) => cell ? textElement("item", cell, ` row="${i}" column="${j}"`) : "")).join("");
    tags = ["row", "column", "item"];
  }
  if (list !== undefined) {
    // Replace the whole block of simple text entries; anything richer belongs in Qt Designer.
    const old = node.children.filter(c => tags.includes(c.tag));
    if (old.some(i => i.children.length > 1 || (i.children[0] && i.children[0].attrs.name !== "text")))
      unsafe("Entries with icons or data");
    if (old.length) {
      const from = old[0].start, to = old.at(-1)!.end;
      if (node.children.some(c => !tags.includes(c.tag) && c.start > from && c.start < to)) unsafe("Interleaved entries");
      edits.push({ from, to, text: additions + list.trimEnd() });
      additions = "";
    } else additions += list;
  }
  if (additions) edits.push(insert(xml, node, additions));
  return render(xml, edits);
}

export function deleteWidget(xml: string, name: string): string {
  const parsed = parse(xml);
  const { widgets, nodes, elements } = parsed;
  const index = widgets.findIndex(w => w.name === name);
  const node = nodes[index];
  // A group box goes with its contents, if every one of them is a simple control.
  const inside = nodes.filter(n => n.start >= node?.start && n.end <= node?.end);
  const ok = (w?: Widget) => w && (w.editable || (w.container && !!w.parent));
  if (!node || !widgets[index].editable || inside.some(n => !ok(widgets[nodes.indexOf(n)]) ||
      n.children.some(c => !["property", "item", "row", "column", "widget", "attribute", "layout"].includes(c.tag))))
    unsafe("Only simple absolute widgets may be deleted");
  for (const n of inside) checkReferences(elements, n.attrs.name);
  const removed = slot(parsed, node);
  return xml.slice(0, removed.start) + xml.slice(removed.end);
}

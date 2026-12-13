import type { Widget, WindowProperties, registry } from "../ui-xml/index.ts";
import type { BindingIssue } from "../core/index.ts";

declare function acquireVsCodeApi(): {postMessage(message: unknown): void};
const host = acquireVsCodeApi();
const canvas = document.querySelector<HTMLElement>("#canvas")!;
const frame = document.querySelector<HTMLElement>("#frame")!;
const nav = document.querySelector("nav")!;
const aside = document.querySelector("aside")!;
const footer = document.querySelector("footer")!;
const caption = document.querySelector<HTMLElement>("#caption")!;
const issues = document.querySelector<HTMLElement>("#issues")!;
let version = 0;
let selected = "";
let metadata:typeof registry;
let widgets:Widget[] = [];

function send(action:string, fields = {}) {
  host.postMessage({action,version,name:selected,...fields});
}

function element<K extends keyof HTMLElementTagNameMap>(tag:K, parent:HTMLElement, text="") {
  const item = document.createElement(tag);
  item.textContent = text;
  parent.append(item);
  return item;
}

type Value = string|number|boolean|string[]|string[][];
function field(key:string, value:Value, change:(value:Value)=>void) {
  const row = element("label",aside,key === "name" ? "objectName" : key);
  if (Array.isArray(value)) {
    // One item per line; table rows separate cells with "|". Ctrl+Enter or leaving the field applies.
    const table = key === "rows";
    const format = (v:Value) => (v as (string|string[])[]).map(l => table ? (l as string[]).join(" | ") : l).join("\n");
    const area = element("textarea",row);
    area.name = key;
    area.value = format(value);
    area.onkeydown = e=>{ if (e.key === "Enter" && e.ctrlKey) area.blur(); };
    area.onchange = () => {
      const lines = area.value ? area.value.split("\n") : [];
      const next = table ? lines.map(l => l.split("|").map(c => c.trim())) : lines;
      if (format(next) !== format(value)) change(next);
    };
    return;
  }
  const input = element("input",row);
  input.name = key;
  input.type = typeof value === "boolean" ? "checkbox" : typeof value === "number" ? "number" : "text";
  input.checked = value === true;
  input.value = String(value);
  input.onkeydown = e=>{
    if (e.key === "Escape") input.value = String(value);
    if (e.key === "Enter" || e.key === "Escape") input.blur();
  };
  input.onchange = () => {
    const current = input.type === "checkbox" ? input.checked : input.type === "number" ? input.valueAsNumber : input.value;
    if (current !== value) change(current);
  };
}

// Layout buttons for a container ("" = the form itself).
function layoutTools(parent:string, current:string) {
  element("h3",aside,"Layout");
  const row = element("div",aside);
  row.className = "layouts";
  for (const [kind,label] of [["QVBoxLayout","Vertical"],["QHBoxLayout","Horizontal"],["QGridLayout","Grid"],["","Break"]]) {
    const button = element("button",row,label);
    button.dataset.layout = kind || "break";
    button.disabled = kind ? !!current : !current;
    button.onclick = () => send("layout",{parent,kind});
  }
}

function inspect(widget?:Widget) {
  aside.replaceChildren();
  const form = widgets[0]?.window;
  if (!widget && form) {
    element("h3",aside,"Window");
    for (const [key,value] of Object.entries(form)) {
      field(key,value,current=>send("window",{patch:{[key]:current}}));
    }
    layoutTools("", widgets[0].layout);
    element("p",aside,"Drag a blue handle to resize the window. Select a control to edit it or double-click to open its handler.");
    return;
  }
  if (!widget) {
    element("h3",aside,"Properties");
    element("p",aside,"Drag a control onto the form, or click a tool to add it.");
    element("p",aside,"Select a control to inspect it. Double-click to open its default handler.");
    return;
  }
  element("h3",aside,widget.className);
  const meta = metadata[widget.className]!;
  // A layout places its controls: no position fields, but an order.
  const geometry = widget.managed ? [] : ["x","y","width","height"];
  for (const key of ["name",...geometry,...meta.properties] as (keyof Omit<Widget,"window">)[]) {
    field(key,widget[key],current=>{
      if (key === "name") send("rename",{value:current});
      else send("update",{patch:{[key]:current}});
    });
  }
  if (widget.managed && widgets.find(w => w.name === widget.parent || (!widget.parent && w === widgets[0]))?.layout !== "QGridLayout") {
    const row = element("div",aside);
    row.className = "layouts";
    element("button",row,"Move up").onclick = () => send("reorder",{delta:-1});
    element("button",row,"Move down").onclick = () => send("reorder",{delta:1});
  }
  if (widget.className === "QGroupBox" && widget.container) layoutTools(widget.name, widget.layout);
  if (widget.className === "QTabWidget") {
    const page = widgets.filter(p => p.parent === widget.name && p.container)[widget.currentIndex];
    if (page) layoutTools(page.name, page.layout);
  }
  element("h3",aside,"Events");
  if (meta.signal) element("button",aside,meta.signal + " ↗").onclick=()=>send("handler");
  else element("p",aside,"No supported signals");
  element("button",aside,"Delete control").onclick=()=>send("delete");
}

function windowSize(form:Widget, width:number, height:number) {
  canvas.style.width = width+"px";
  canvas.style.height = height+"px";
  caption.textContent = (form.window?.windowTitle || form.name) + "   ·   " + width + " × " + height;
}

function resizeWindow(form:Widget, bounds:WindowProperties) {
  for (const edge of ["right","bottom","corner"]) {
    const handle = element("i",frame);
    handle.dataset.edge = edge;
    handle.title = "Resize window";
    handle.onpointerdown = e=>{
      if (e.button !== 0) return;
      select("");
      handle.setPointerCapture(e.pointerId);
      let {width,height} = bounds;
      handle.onpointermove = move=>{
        if (edge !== "bottom") width = Math.max(1,bounds.minimumWidth,Math.min(4096,bounds.maximumWidth,
          form.width + Math.round(move.clientX-e.clientX)));
        if (edge !== "right") height = Math.max(1,bounds.minimumHeight,Math.min(4096,bounds.maximumHeight,
          form.height + Math.round(move.clientY-e.clientY)));
        windowSize(form,width,height);
      };
      handle.onpointerup = ()=>{
        handle.onpointermove = null;
        if (width !== form.width || height !== form.height) send("window",{patch:{width,height}});
      };
      handle.onpointercancel = ()=>{
        handle.onpointermove = null;
        windowSize(form,form.width,form.height);
      };
    };
  }
}

// Snap positions and the far edges of a resize to the 10 px canvas grid.
// Hold Alt for pixel precision.
function grid(e:{altKey:boolean}) {
  return (v:number) => e.altKey ? Math.round(v) : Math.round(v/10)*10;
}

function place(item:HTMLElement, w:Pick<Widget,"x"|"y"|"width"|"height"> & Partial<Pick<Widget,"managed"|"row"|"column">>) {
  if (w.managed) {
    // The container's CSS layout positions it, as Qt's layout would.
    item.style.minHeight = w.height + "px";
    item.style.gridRow = String(w.row! + 1);
    item.style.gridColumn = String(w.column! + 1);
    return;
  }
  item.style.left = w.x + "px";
  item.style.top = w.y + "px";
  item.style.width = w.width + "px";
  item.style.height = w.height + "px";
}

const layoutClass = { "": "", QVBoxLayout: "lay-v", QHBoxLayout: "lay-h", QGridLayout: "lay-g" } as const;

// `selected` is the primary control (inspector); `group` holds every selected control.
let group = new Set<string>();
function select(name:string, names = name ? [name] : []) {
  selected = name;
  group = new Set(names);
  for (const child of canvas.querySelectorAll<HTMLElement>("[data-widget]")) {
    child.classList.toggle("selected",child.dataset.widget === selected);
    child.classList.toggle("grouped",group.has(child.dataset.widget!) && child.dataset.widget !== selected);
  }
  const widget = group.size === 1 ? widgets.find(w=>w.name===selected) : undefined;
  footer.textContent = widget ? widget.name + "   ·   " + widget.width + " × " + widget.height + "   ·   (" + widget.x + ", " + widget.y + ")"
    : group.size > 1 ? group.size + " controls selected   ·   Arrows move, Delete removes, Ctrl+C/X/V/D"
    : "Absolute positioning   ·   Use Qt Designer for layouts";
  if (group.size > 1) {
    aside.replaceChildren();
    element("h3",aside,group.size + " controls");
    element("p",aside,"Drag one to move all. Ctrl+click toggles a control. Select one control to edit its properties.");
    element("button",aside,"Delete controls").onclick=()=>send("deleteMany",{names:[...group]});
  } else inspect(widget);
}

const editable = () => widgets.slice(1).filter(w=>w.editable);
function moveGroup(dx:number, dy:number) {
  const changes = editable().filter(w=>group.has(w.name)).map(w=>({name:w.name,patch:{x:Math.max(0,w.x+dx),y:Math.max(0,w.y+dy)}}));
  if (changes.some(c=>c.patch.x!==widgets.find(w=>w.name===c.name)!.x || c.patch.y!==widgets.find(w=>w.name===c.name)!.y))
    send("batch",{changes});
}

// Approximate look only; Preview shows the real Qt rendering.
function label(w:Widget) {
  if (w.className === "QCheckBox") return (w.checked ? "☑ " : "☐ ") + w.text;
  if (w.className === "QComboBox") return w.items[w.currentIndex] ?? "";
  if (w.className === "QListWidget") return w.items.map((item, i) => (i === w.currentRow ? "▸ " : "  ") + item).join("\n");
  if (w.className === "QSpinBox") return String(w.value);
  if (w.className === "QTableWidget") return [w.columns, ...w.rows].map(r => r.join(" │ ")).join("\n");
  if (!w.text && w.placeholderText) return w.placeholderText;
  if (w.className === "QProgressBar") return Math.round(100 * (w.value - w.minimum) / Math.max(1, w.maximum - w.minimum)) + "%";
  return w.text;
}

// The innermost group box under a point (excluding one control and its contents), else the form.
function containerAt(x:number, y:number, exclude?:HTMLElement) {
  const boxes = [...canvas.querySelectorAll<HTMLElement>(".QGroupBox[data-widget], .page[data-widget]:not([hidden])")]
    .filter(el => !(exclude && (el === exclude || exclude.contains(el))));
  const hit = boxes.reverse().find(el => {
    const r = el.getBoundingClientRect();
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  });
  return { name: hit?.dataset.widget ?? "", el: hit ?? canvas };
}

// Position of a screen point relative to a container's content area.
function relative(el:HTMLElement, x:number, y:number) {
  const r = el.getBoundingClientRect();
  return { x: x - r.left - el.clientLeft, y: y - r.top - el.clientTop };
}

function control(w:Widget) {
  const holder = w.parent ? canvas.querySelector<HTMLElement>(`[data-widget="${w.parent}"]`) ?? canvas : canvas;
  const item = element("div",holder);
  element("span",item,label(w)).classList.toggle("placeholder", !w.text && !!w.placeholderText);

  if (w.className === "QProgressBar")
    item.style.setProperty("--fill", Math.max(0, Math.min(100, 100 * (w.value - w.minimum) / Math.max(1, w.maximum - w.minimum))) + "%");
  const handle = element("i",item);
  handle.className = "resize";
  item.dataset.widget = w.name;
  item.className = "control " + w.className;
  item.classList.toggle("managed", w.managed);
  if (w.layout) item.classList.add(layoutClass[w.layout]);
  item.title = w.name + (w.visible ? "" : " (hidden)") + (w.toolTip ? "\n" + w.toolTip : "");
  item.classList.toggle("muted",!w.enabled);
  item.classList.toggle("hidden",!w.visible);
  place(item,w);
  if (w.className === "QTabWidget") {
    // Tab bar plus one container per page; clicking a tab makes it current, as in Qt Designer.
    const bar = element("div",item);
    bar.className = "tabbar";
    widgets.filter(p => p.parent === w.name && p.container).forEach((page, i) => {
      const tab = element("button",bar,w.tabs[i] ?? page.name);
      tab.dataset.tab = String(i);
      tab.classList.toggle("current", i === w.currentIndex);
      // Handled here: the control's own pointerdown would capture the pointer and swallow the click.
      tab.onpointerdown = e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        select(w.name);
        if (i !== w.currentIndex) send("update",{name:w.name,patch:{currentIndex:i}});
      };
      const div = element("div",item);
      div.className = "page";
      if (page.layout) div.classList.add(layoutClass[page.layout]);
      div.dataset.widget = page.name;
      div.hidden = i !== w.currentIndex;
    });
  }
  item.ondblclick = () => {if(metadata[w.className]?.signal) send("handler",{name:w.name});};
  item.onpointerdown = e=>{
    if (e.button !== 0) return;
    e.stopPropagation(); // Not the enclosing group box.
    if (e.ctrlKey || e.shiftKey) {
      const names = new Set(group);
      if (names.has(w.name)) names.delete(w.name); else names.add(w.name);
      return select(names.has(w.name) ? w.name : [...names].at(-1) ?? "", [...names]);
    }
    select(w.name, group.has(w.name) ? [...group] : [w.name]);
    if (w.managed) return; // Its layout decides where it goes.
    const resize = e.target === handle;
    item.setPointerCapture(e.pointerId);
    let patch:Partial<Widget> = {};
    let ddx = 0, ddy = 0;
    const others = editable().filter(o=>group.has(o.name) && o.name !== w.name);
    item.onpointermove = move=>{
      const dx = Math.round(move.clientX-e.clientX);
      const dy = Math.round(move.clientY-e.clientY);
      const g = grid(move);
      patch = resize ? {width:Math.max(4,g(w.x+w.width+dx)-w.x),height:Math.max(4,g(w.y+w.height+dy)-w.y)} :
        {x:Math.max(0,g(w.x+dx)),y:Math.max(0,g(w.y+dy))};
      place(item,{...w,...patch});
      // The grabbed control snaps; the rest of the selection keeps its offsets.
      if (!resize) {
        ddx = patch.x! - w.x; ddy = patch.y! - w.y;
        for (const o of others)
          place(canvas.querySelector<HTMLElement>(`[data-widget="${o.name}"]`)!,{...o,x:Math.max(0,o.x+ddx),y:Math.max(0,o.y+ddy)});
      }
    };
    item.onpointerup = up => {
      item.onpointermove = null;
      // Dropped into a different group box (or out onto the form): reparent.
      const target = !resize && !others.length ? containerAt(up.clientX, up.clientY, item) : undefined;
      if (target && target.name !== w.parent) {
        const box = item.getBoundingClientRect();
        const at = relative(target.el, box.left, box.top);
        const g = grid(up);
        return send("move",{parent:target.name, x:Math.max(0,g(at.x)), y:Math.max(0,g(at.y))});
      }
      if (!resize && others.length) { if (ddx || ddy) moveGroup(ddx,ddy); }
      else if(Object.entries(patch).some(([k,v])=>w[k as keyof Widget]!==v)) send("update",{patch});
    };
    item.onpointercancel = () => {item.onpointermove=null; place(item,w); others.forEach(o=>place(canvas.querySelector<HTMLElement>(`[data-widget="${o.name}"]`)!,o));};
  };
}

function toolbox() {
  nav.replaceChildren();
  for (const className of Object.keys(metadata)) {
    const tool = element("button",nav,className.slice(1));
    tool.dataset.tool=className;
    tool.title=className;
    let dragged = false;
    tool.onpointerdown = e => {
      if (e.button !== 0) return;
      dragged = false;
      tool.setPointerCapture(e.pointerId);
      const ghost = element("div",canvas);
      ghost.className = "ghost";
      ghost.hidden = true;
      tool.onpointermove = move => {
        if (Math.hypot(move.clientX-e.clientX,move.clientY-e.clientY) < 4) return;
        dragged = true;
        ghost.hidden = false;
        const rect = canvas.getBoundingClientRect();
        const g = grid(move);
        place(ghost,{...metadata[className]!,x:g(move.clientX-rect.x),y:g(move.clientY-rect.y)});
      };
      tool.onpointercancel = () => {tool.onpointermove = null; ghost.remove();};
      tool.onpointerup = up => {
        tool.onpointermove = null;
        ghost.remove();
        if (!dragged) return;
        const rect = canvas.getBoundingClientRect();
        if (up.clientX<rect.left || up.clientY<rect.top || up.clientX>=rect.right || up.clientY>=rect.bottom) return;
        const target = containerAt(up.clientX, up.clientY);
        const at = relative(target.el, up.clientX, up.clientY);
        const g = grid(up);
        send("add",{className,x:Math.max(0,g(at.x)),y:Math.max(0,g(at.y)),parent:target.name});
      };
    };
    tool.onclick = e=>{
      if (!dragged || !e.detail) send("add",{className,x:20,y:20+((widgets.length-1)%8)*48});
    };
  }
}

// Drag on empty canvas to select every control the rectangle touches.
canvas.onpointerdown = e=>{
  if (e.target!==canvas || e.button !== 0) return;
  select("");
  const origin = canvas.getBoundingClientRect();
  const band = element("div",canvas);
  band.className = "band";
  canvas.setPointerCapture(e.pointerId);
  const box = (m:PointerEvent) => ({x:Math.min(e.clientX,m.clientX)-origin.x, y:Math.min(e.clientY,m.clientY)-origin.y,
    width:Math.abs(m.clientX-e.clientX), height:Math.abs(m.clientY-e.clientY)});
  canvas.onpointermove = m=>place(band,box(m));
  canvas.onpointerup = m=>{
    // One-shot: a leftover handler would clear the selection on every later click.
    canvas.onpointermove = canvas.onpointerup = null;

    const r = band.getBoundingClientRect();
    // Screen rectangles, so controls inside group boxes are hit where they appear.
    const hit = editable().map(w=>w.name).filter(n=>{
      const c = canvas.querySelector<HTMLElement>(`[data-widget="${n}"]`)!.getBoundingClientRect();
      return c.left < r.right && r.left < c.right && c.top < r.bottom && r.top < c.bottom;
    });
    band.remove();
    select(hit.at(-1) ?? "", hit);
  };
};
caption.onclick = ()=>select("");
const typing = (e:Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
document.addEventListener("keydown",e=>{
  if (typing(e)) return;
  const names = [...group];
  if (e.key==="Delete" && names.length) send("deleteMany",{names});
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="a") {
    e.preventDefault();
    const all = editable().map(w=>w.name);
    select(all.at(-1) ?? "", all);
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="d" && names.length) {
    e.preventDefault();
    send("duplicate",{names});
  } else if (e.key.startsWith("Arrow") && names.length) {
    e.preventDefault();
    const step = e.altKey ? 1 : 10;
    moveGroup(e.key==="ArrowLeft" ? -step : e.key==="ArrowRight" ? step : 0, e.key==="ArrowUp" ? -step : e.key==="ArrowDown" ? step : 0);
  }
});
// Real clipboard events, so VS Code's own Copy/Cut/Paste work and controls can move between forms.
const clipboardFormat = "application/x-cuteforms+json";
function copy(e:ClipboardEvent) {
  if (typing(e) || !group.size) return;
  e.preventDefault();
  const text = JSON.stringify({cuteforms:1,widgets:editable().filter(w=>group.has(w.name))});
  e.clipboardData!.setData("text/plain",text);
  e.clipboardData!.setData(clipboardFormat,text);
  if (e.type === "cut") send("deleteMany",{names:[...group]});
}
document.addEventListener("copy",copy);
document.addEventListener("cut",copy);
document.addEventListener("paste",e=>{
  if (typing(e)) return;
  const text = e.clipboardData?.getData(clipboardFormat) || e.clipboardData?.getData("text/plain") || "";
  try {
    const data = JSON.parse(text);
    if (data?.cuteforms !== 1 || !Array.isArray(data.widgets)) return;
    e.preventDefault();
    send("paste",{widgets:data.widgets});
  } catch { /* not ours */ }
});
for (const id of ["run","preview","publish"]) document.querySelector<HTMLButtonElement>("#"+id)!.onclick = ()=>send(id);
window.addEventListener("message",e=>{
  const data = e.data;
  if (!data || !Array.isArray(data.widgets) || data.version < version) return;
  version = data.version;
  widgets = data.widgets;
  metadata = data.registry;
  const [form,...items] = widgets;
  canvas.replaceChildren();
  canvas.className = form?.layout ? layoutClass[form.layout] : "";
  frame.querySelectorAll("[data-edge]").forEach(handle=>handle.remove());
  issues.textContent = data.issue || (items.some(w=>!w.editable && !w.container) ? "Some widgets are preserved but not displayed. Edit them in Qt Designer." : "");
  for (const { binding, kind, message } of data.problems as BindingIssue[]) {
    const row = element("div",issues);
    element("span",row,message);
    function action(label:string, operation:string) {
      const button = element("button",row,label);
      button.dataset.repair = operation;
      button.onclick = ()=>send("repair",{operation,binding,kind});
    }
    if (kind === "missing") action("Recreate empty callback","restore");
    if (kind === "orphan") action("Reconnect…","reconnect");
    action("Disconnect event","disconnect");
  }
  for (const message of data.warnings ?? []) element("span",element("div",issues),message);
  canvas.hidden = !form;
  nav.replaceChildren();
  caption.textContent = "";
  if (form) {
    toolbox();
    windowSize(form,form.width,form.height);
    if (form.window) resizeWindow(form,form.window);
    items.filter(w=>w.editable).forEach(control);
  }
  // The host may choose a selection (one name or several); otherwise keep ours.
  const wanted:string[] = Array.isArray(data.selection) ? data.selection
    : typeof data.selection === "string" ? [data.selection] : [...group];
  const names = wanted.filter(n => items.some(w=>w.name===n));
  const primary = names.includes(selected) && data.selection === undefined ? selected : names.at(-1) ?? "";
  select(primary, names);
});
send("ready");

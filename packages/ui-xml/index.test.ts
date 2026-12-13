import { test, expect } from "bun:test";
import { addWidget, deleteWidget, moveWidget, newWidget, parseUi, registry, reorderWidget, setLayout, updateWidget, updateWindow } from "./index.ts";

const xml = '<ui version="4.0"><widget class="QWidget" name="Main"/></ui>';

test("window edits preserve translated title metadata, position and nested content", () => {
  const child = '<!-- keep --><widget name="nested" class="QWidget"><layout class="QVBoxLayout" name="layout"/></widget>';
  const source = xml.replace("/>", `><property name="windowTitle"><string comment="Title">Old</string></property>
    <property name="geometry"><rect><x>-5</x><y>12</y><width>600</width><height>450</height></rect></property>${child}</widget>`);
  const edited = updateWindow(source, { windowTitle:"Łódź & <Qt>", width:720 });
  expect(edited).toBe(source.replace("Old","Łódź &amp; &lt;Qt&gt;").replace("600","720"));
  const bounded = updateWindow(edited,{minimumWidth:780, maximumHeight:330});
  expect(parseUi(bounded)[0].window).toMatchObject({
    windowTitle:"Łódź & <Qt>", width:780, height:330, minimumWidth:780, maximumHeight:330,
  });
  expect(bounded).toContain(child);
  const clampedByQt = bounded.replace("<width>780</width>", "<width>640</width>");
  expect(updateWindow(clampedByQt,{windowTitle:"New"})).toBe(clampedByQt.replace("Łódź &amp; &lt;Qt&gt;","New"));
  expect(updateWindow(bounded,{maximumWidth:900})).toContain("<width>900</width><height>330</height>");
  expect(() => updateWindow(bounded,{ minimumHeight:400 })).toThrow(/Minimum/);
  expect(() => updateWindow(bounded,{ width:700 })).toThrow(/between/);
  expect(() => updateWindow(xml,{ width:NaN })).toThrow();
  expect(() => updateWindow(xml.replace("/>","><layout/></widget>"),{width:500})).toThrow(/Designer/);
  expect(parseUi(updateWindow(xml,{windowTitle:"New",height:200}))[0].height).toBe(200);
});

test("toolbox widgets support typed edits and XML text", () => {
  let text = xml;
  for (const [className, metadata] of Object.entries(registry)) {
    const name = "my" + className;
    const label = metadata.properties.includes("text") ? "漢字 <☃🎈> & żółć" : "";
    text = addWidget(text, { ...newWidget(className, name, 5, 6), text: label });
    expect(parseUi(text).find(w => w.name === name)).toMatchObject({ ...newWidget(className, name, 5, 6), text: label });
    text = updateWidget(text, name, { width: 61, x: 42, name: name + "2", visible: false });
    expect(parseUi(text).find(w => w.name === name + "2")).toMatchObject({
      name: name + "2", className, width: 61, x: 42, visible: false, text: label,
    });
  }
  expect(parseUi(text).filter(w => w.editable)).toHaveLength(Object.keys(registry).length);
  text = updateWidget(text, "myQCheckBox2", { checked: true, enabled: false });
  expect(parseUi(text).find(w => w.name === "myQCheckBox2")).toMatchObject({ checked: true, enabled: false });
  expect(() => updateWidget(text, "myQLabel2", { checked: true })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { name: "Main" })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { name: 'foo"z' })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { y: NaN })).toThrow();
  expect(parseUi(deleteWidget(text, "myQLabel2")).filter(w => w.editable)).toHaveLength(Object.keys(registry).length - 1);
  // Combo box items round-trip as Qt <item> elements, including XML-special text.
  text = updateWidget(text, "myQComboBox2", { items: ["Jeden", "A & <B>", ""], currentIndex: 1 });
  expect(parseUi(text).find(w => w.name === "myQComboBox2")).toMatchObject({ items: ["Jeden", "A & <B>", ""], currentIndex: 1 });
  text = updateWidget(text, "myQComboBox2", { items: ["Only"] });
  expect(parseUi(text).find(w => w.name === "myQComboBox2")!.items).toEqual(["Only"]);
  expect(parseUi(text).find(w => w.name === "myQListWidget2")!.items).toEqual(["Item 1", "Item 2", "Item 3"]);
  expect(text.match(/<item>/g)).toHaveLength(4);
  expect(() => updateWidget(text, "myQComboBox2", { items: [1 as unknown as string] })).toThrow(/items/);
  expect(parseUi(deleteWidget(text, "myQComboBox2")).some(w => w.name === "myQComboBox2")).toBe(false);
  // Tables: Designer layout of rows, columns and non-empty cells; replaced as one block.
  expect(parseUi(text).find(w => w.name === "myQTableWidget2")).toMatchObject({ columns: ["Column 1", "Column 2"], rows: [["", ""], ["", ""]] });
  text = updateWidget(text, "myQTableWidget2", { columns: ["Imię", "A & B"], rows: [["Ala", ""], ["", "<7>"], ["x"]] });
  expect(parseUi(text).find(w => w.name === "myQTableWidget2")).toMatchObject({
    columns: ["Imię", "A & B"], rows: [["Ala", ""], ["", "<7>"], ["x", ""]] });
  expect(text).toContain('<item row="1" column="1"><property name="text"><string>&lt;7&gt;</string></property></item>');
  expect(() => updateWidget(text, "myQTableWidget2", { rows: [["1", "2", "3"]] })).toThrow(/more cells/);
  expect(() => updateWidget(text, "myQTableWidget2", { rows: ["flat"] as unknown as string[][] })).toThrow(/rows/);
  // Optional strings and flags are written only when set, and round-trip.
  expect(text).not.toContain('"toolTip"');
  text = updateWidget(text, "myQLineEdit2", { toolTip: "Ścieżka <pliku>", placeholderText: "np. input.txt", readOnly: true });
  expect(parseUi(text).find(w => w.name === "myQLineEdit2")).toMatchObject({ toolTip: "Ścieżka <pliku>", placeholderText: "np. input.txt", readOnly: true });
  expect(() => updateWidget(text, "myQLabel2", { readOnly: true })).toThrow(/Unsupported property/);
  // Numbers are integers; a range added later lands before the value so Qt does not clamp it.
  expect(() => updateWidget(text, "myQSpinBox2", { value: 1.5 })).toThrow(/value/);
  const designer = xml.replace("/>", `><widget class="QSpinBox" name="spin"><property name="value"><number>150</number></property></widget></widget>`);
  const ranged = updateWidget(designer, "spin", { maximum: 500 });
  expect(ranged.indexOf("maximum")).toBeLessThan(ranged.indexOf('"value"'));
  expect(parseUi(ranged)[1]).toMatchObject({ value: 150, maximum: 500, minimum: 0 });
});

test("dangerous declarations and malformed XML are rejected", () => {
  expect(() => parseUi('<!DOCTYPE ui [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + xml)).toThrow();
  expect(() => parseUi(xml.slice(1))).toThrow();
  expect(() => parseUi(xml.replace("/>", '><widget class="QLabel" name="Main"/></widget>'))).toThrow(/Duplicate/);
});

test("group boxes hold controls with relative coordinates; moving preserves the control's XML", () => {
  let text = addWidget(xml, newWidget("QGroupBox", "box", 10, 20));
  text = addWidget(text, { ...newWidget("QPushButton", "inner", 5, 25), parent: "box", text: "<OK>" });
  expect(parseUi(text).find(w => w.name === "inner")).toMatchObject({ parent: "box", x: 5, y: 25, editable: true });
  expect(parseUi(text).find(w => w.name === "box")).toMatchObject({ parent: "", text: "GroupBox" });
  expect(text).toContain('<property name="title"><string>GroupBox</string></property>');
  const button = /<widget class="QPushButton" name="inner">[\s\S]*?<\/widget>/.exec(text)![0];
  // Out of the box onto the form: same element, new absolute position.
  const out = moveWidget(text, "inner", "", 15, 45);
  expect(parseUi(out).find(w => w.name === "inner")).toMatchObject({ parent: "", x: 15, y: 45 });
  expect(out).toContain(button.replace("<x>5</x><y>25</y>", "<x>15</x><y>45</y>"));
  const back = moveWidget(out, "inner", "box", 5, 25);
  expect(parseUi(back).find(w => w.name === "inner")).toMatchObject({ parent: "box", x: 5, y: 25 });
  expect(() => moveWidget(back, "box", "box", 0, 0)).toThrow();
  expect(() => moveWidget(back, "inner", "missing", 0, 0)).toThrow(/container/);
  // Nested boxes are fine; a group inside a layout is preserved but not editable.
  const nested = addWidget(back, { ...newWidget("QGroupBox", "sub", 0, 0), parent: "box" });
  expect(() => moveWidget(nested, "box", "sub", 0, 0)).toThrow(/itself/);
  expect(parseUi(nested).map(w => w.name)).toEqual(["Main", "box", "inner", "sub"]);
  expect(parseUi(deleteWidget(nested, "box")).map(w => w.name)).toEqual(["Main"]);
  // A simple layout accepts controls as new items; a nested one stays Designer-only.
  const laidOut = xml.replace("/>", '><widget class="QGroupBox" name="g"><layout class="QVBoxLayout" name="l"/></widget></widget>');
  expect(addWidget(laidOut, { ...newWidget("QLabel", "x", 0, 0), parent: "g" })).toContain('<layout class="QVBoxLayout" name="l"><item><widget class="QLabel" name="x">');
  const nestedLayout = laidOut.replace('name="l"/>', 'name="l"><item><layout class="QHBoxLayout" name="h"/></item></layout>');
  expect(() => addWidget(nestedLayout, { ...newWidget("QLabel", "x", 0, 0), parent: "g" })).toThrow(/container/);
});

test("tab widgets: pages are containers; titles add, rename and remove empty pages", () => {
  let text = addWidget(xml, newWidget("QTabWidget", "tabs", 10, 10));
  expect(parseUi(text).find(w => w.name === "tabs")).toMatchObject({ tabs: ["Tab 1", "Tab 2"], currentIndex: 0 });
  expect(parseUi(text).filter(w => w.parent === "tabs").map(w => [w.name, w.container, w.editable]))
    .toEqual([["tab1", true, false], ["tab2", true, false]]);
  text = addWidget(text, { ...newWidget("QPushButton", "go", 5, 5), parent: "tab2" });
  expect(parseUi(text).find(w => w.name === "go")).toMatchObject({ parent: "tab2", editable: true });
  text = updateWidget(text, "tabs", { tabs: ["Ogólne & <A>", "Sieć", "Nowa"], currentIndex: 2 });
  expect(parseUi(text).find(w => w.name === "tabs")).toMatchObject({ tabs: ["Ogólne & <A>", "Sieć", "Nowa"], currentIndex: 2 });
  expect(parseUi(text).filter(w => w.parent === "tabs").map(w => w.name)).toEqual(["tab1", "tab2", "tab3"]);
  expect(() => updateWidget(text, "tabs", { tabs: ["Only"] })).toThrow(/tab2 still has controls/);
  const moved = moveWidget(text, "go", "tab3", 1, 2);
  expect(parseUi(updateWidget(moved, "tabs", { tabs: ["A", "B", "C"] })).find(w => w.name === "go")!.parent).toBe("tab3");
  expect(parseUi(updateWidget(text, "tabs", { tabs: ["A", "B"] })).find(w => w.name === "go")!.parent).toBe("tab2");
  expect(parseUi(deleteWidget(text, "tabs")).map(w => w.name)).toEqual(["Main"]);
});

test("layouts: apply in position order, edit and reorder items, add and remove, break back to positions", () => {
  let text = xml;
  for (const [name, x, y] of [["c", 200, 60], ["a", 10, 10], ["b", 10, 60], ["d", 200, 10]] as const)
    text = addWidget(text, newWidget("QPushButton", name, x, y));
  const absolute = text;
  const vertical = setLayout(text, "", "QVBoxLayout");
  const form = parseUi(vertical);
  expect(form[0]).toMatchObject({ layout: "QVBoxLayout", container: true });
  expect(form.slice(1).map(w => [w.name, w.managed, w.editable])).toEqual(
    [["a", true, true], ["d", true, true], ["b", true, true], ["c", true, true]]);
  expect(vertical).toContain('<layout class="QVBoxLayout" name="verticalLayout">');
  // Properties of laid-out controls stay editable; order can change.
  const edited = updateWidget(vertical, "b", { text: "Zażółć" });
  expect(parseUi(edited).find(w => w.name === "b")!.text).toBe("Zażółć");
  expect(parseUi(reorderWidget(edited, "b", -1)).slice(1).map(w => w.name)).toEqual(["a", "b", "d", "c"]);
  expect(reorderWidget(edited, "a", -1)).toBe(edited);
  const added = addWidget(edited, newWidget("QLabel", "e", 0, 0));
  expect(parseUi(added).find(w => w.name === "e")).toMatchObject({ managed: true });
  expect(parseUi(deleteWidget(added, "e")).map(w => w.name)).toEqual(["Main", "a", "d", "b", "c"]);
  // Breaking the layout returns every control to its old position.
  const broken = setLayout(vertical, "", "");
  expect(parseUi(broken).slice(1).map(w => [w.name, w.x, w.y, w.managed]).sort()).toEqual(
    [["a", 10, 10, false], ["b", 10, 60, false], ["c", 200, 60, false], ["d", 200, 10, false]]);
  expect(() => setLayout(vertical, "", "QHBoxLayout")).toThrow(/Break it first/);
  // Grid: rows by y, columns by x.
  const grid = parseUi(setLayout(absolute, "", "QGridLayout"));
  expect(grid.slice(1).map(w => [w.name, w.row, w.column])).toEqual([["a", 0, 0], ["d", 0, 1], ["b", 1, 0], ["c", 1, 1]]);
  expect(() => reorderWidget(setLayout(absolute, "", "QGridLayout"), "a", 1)).toThrow();
  // Moving a control out of a layout into a group box and back.
  const withBox = addWidget(setLayout(absolute, "", "QHBoxLayout"), newWidget("QGroupBox", "box", 0, 0));
  const out = moveWidget(withBox, "a", "box", 5, 25);
  expect(parseUi(out).find(w => w.name === "a")).toMatchObject({ parent: "box", managed: false, x: 5 });
  expect(parseUi(moveWidget(out, "a", "", 0, 0)).find(w => w.name === "a")).toMatchObject({ parent: "", managed: true });
});

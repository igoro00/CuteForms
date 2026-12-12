import { test, expect } from "bun:test";
import { addWidget, deleteWidget, parseUi, registry, updateWidget, updateWindow } from "./index.ts";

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
    text = addWidget(text, {
      name, className, x: 5, y: 6, width: metadata.width, height: metadata.height,
      text: "漢字 <☃🎈> & żółć", visible: true, checked: false, enabled: true, editable: true,
    });
    text = updateWidget(text, name, { width: 61, x: 42, name: name + "2", visible: false });
    expect(parseUi(text).at(-1)).toMatchObject({
      name: name + "2", className, width: 61, x: 42, visible: false, text: "漢字 <☃🎈> & żółć",
    });
  }
  expect(parseUi(text)).toHaveLength(6);
  text = updateWidget(text, "myQCheckBox2", { checked: true, enabled: false });
  expect(parseUi(text).at(-1)).toMatchObject({ checked: true, enabled: false });
  expect(() => updateWidget(text, "myQLabel2", { checked: true })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { name: "Main" })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { name: 'foo"z' })).toThrow();
  expect(() => updateWidget(text, "myQLabel2", { y: NaN })).toThrow();
  expect(parseUi(deleteWidget(text, "myQLabel2"))).toHaveLength(5);
});

test("dangerous declarations and malformed XML are rejected", () => {
  expect(() => parseUi('<!DOCTYPE ui [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + xml)).toThrow();
  expect(() => parseUi(xml.slice(1))).toThrow();
  expect(() => parseUi(xml.replace("/>", '><widget class="QLabel" name="Main"/></widget>'))).toThrow(/Duplicate/);
});

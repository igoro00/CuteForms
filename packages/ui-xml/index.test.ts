import { test, expect } from "bun:test";
import { addWidget, deleteWidget, parseUi, registry, updateWidget } from "./index.ts";

const xml = '<ui version="4.0"><widget class="QWidget" name="Main"/></ui>';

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

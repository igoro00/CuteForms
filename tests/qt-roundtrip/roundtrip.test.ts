import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { addWidget, deleteWidget, newWidget, parseUi, updateWidget } from "../../packages/ui-xml/index.ts";

const original = readFileSync(new URL("./Complex.ui", import.meta.url), "utf8");

test("Designer-saved fixture: only explicitly changed ranges differ", () => {
  const ui = original.replace("<resources>", "<!-- leave 🎯 -->\r\n <resources>");
  // The group box itself can move; its layout and children stay Designer-only.
  expect(parseUi(ui).map(w => w.editable)).toEqual([false, true, true, false, false]);
  expect(() => addWidget(ui, { ...newWidget("QLabel", "extra", 0, 0), parent: "group" })).toThrow(/container/);
  expect(() => deleteWidget(ui, "group")).toThrow(/Qt Designer/);
  const edited = updateWidget(ui, "run", { text: "A & B", x: 24 });
  expect(edited).toBe(ui.replace("Zażółć", "A &amp; B").replace("<x>12", "<x>24"));
  expect(parseUi(edited)[1]).toMatchObject({ text: "A & B", x: 24 });
  expect(updateWidget(edited, "run", { text: "Zażółć", x: 12 })).toBe(ui);
});

test("refuse destructive changes to layouts, native connections or tab order", () => {
  expect(() => updateWidget(original, "input", { x: 4 })).toThrow(/Qt Designer/);
  expect(() => updateWidget(original, "run", { name: "go" })).toThrow(/Qt Designer/);
  expect(() => deleteWidget(original, "run")).toThrow(/Qt Designer/);
});

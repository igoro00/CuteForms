import { expect, test } from "bun:test";
import Ajv from "ajv";
import { readFileSync } from "node:fs";
import { registry } from "../../packages/ui-xml/index.ts";

const fixture = (path: string) => readFileSync(new URL("../../protocol/" + path, import.meta.url), "utf8");
const schema = (name: string) => JSON.parse(fixture("schema/" + name + ".json"));
const compile = (name: string) => new Ajv({allowUnionTypes: true}).compile(schema(name));

test("wire examples match v1 and reject arbitrary methods", () => {
  const valid = compile("wire");
  for (const line of fixture("fixtures/frames.ndjson").trim().split("\n"))
    expect(valid(JSON.parse(line))).toBe(true);
  expect(valid({jsonrpc:"2.0", id:1, method:"widget.invoke", params:{}})).toBe(false);
  expect(valid({jsonrpc:"2.0", id:1, method:"widget.invoke", params:{formId:"main-1", widget:"log", method:"eval", args:["x"]}})).toBe(false);
  expect(valid({jsonrpc:"2.0", id:1, method:"widget.eval", params:{}})).toBe(false);
});

test("schema and widget signals agree", () => {
  const signals = schema("events").properties.bindings.items.properties.signal.enum;
  expect(signals.sort()).toEqual(Object.values(registry).map(x => x.signal).filter(Boolean).sort());
  expect(compile("events")(JSON.parse(fixture("fixtures/Main.events.json")))).toBe(true);
});

test("manifest entrypoint is relative and independent of TypeScript", () => {
  const valid = compile("manifest");
  const project = {schemaVersion:1, name:"MyTool", version:"0.1.0", backend:"bun",
    entrypoint:"src/app", startupForm:"Main",
    forms:{Main:{ui:"forms/Main.ui",events:"forms/Main.events.json"}}};
  expect(valid(project)).toBe(true);
  for (const entrypoint of ["../app","a/../x","/app","dist/a","src/generated/a"])
    expect(valid({...project,entrypoint})).toBe(false);
});

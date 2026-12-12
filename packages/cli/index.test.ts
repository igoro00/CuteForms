import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validate } from "../core/index.ts";
import { createProject } from "./project.ts";

const roots: string[] = [];
function fixture() {
  const parent = mkdtempSync(join(tmpdir(), "qtf cli "));
  roots.push(parent);
  return join(parent, "Sample");
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

test("scaffold a generated startup file distinct from the user handler module", () => {
  const root = fixture();
  createProject(root);
  const project = validate(root);
  expect(project.entrypoint.toLowerCase()).not.toBe(join(root, "src/main.ts"));
  expect(project.widgets.map(w => w.name)).toEqual(["Main", "btnRun"]);
  expect(readFileSync(join(root, "src/generated/Main.generated.ts"), "utf8")).toContain("btnRun");
  expect(() => createProject(root)).toThrow(/empty/);
});

test("scaffold an empty canvas in an existing empty directory, refuse links or invalid names", () => {
  const root = fixture();
  mkdirSync(root);
  const link = join(root, "../Alias");
  symlinkSync(root, link);
  expect(() => createProject(link)).toThrow(/empty/);
  expect(() => createProject(join(root, "../Invalid name"))).toThrow(/directory name/);
  createProject(root, { empty: true });
  expect(validate(root).widgets.map(w => w.name)).toEqual(["Main"]);
});

test("machine output and error statuses from actual CLI, no untrusted preloads", () => {
  const root = fixture();
  createProject(root);
  writeFileSync(join(root, "bunfig.toml"), 'preload = ["./secret.ts"]');
  writeFileSync(join(root, "secret.ts"), 'await Bun.write("executed", "1")');
  const cli = (args: string[], expectedStatus: number) => {
    const result = spawnSync(join(import.meta.dir, "../../qtf"), [...args, "--json"], {
      cwd: root, encoding: "utf8",
    });
    expect(result.status).toBe(expectedStatus);
    const output = JSON.parse(result.stdout);
    expect(output.ok).toBe(expectedStatus === 0);
    if (expectedStatus !== 0) expect(result.stderr).toContain("qtf:");
    return output;
  };
  expect(cli(["validate"], 0).project).toBe("Sample");
  expect(cli(["handler", "ensure", "Main", "btnRun", "unknown"], 1).error).toContain("signal");
  expect(cli(["publish", "--target", "unsupported"], 1).error).toContain("linux-x64");
  expect(existsSync(join(root, "executed"))).toBe(false);
}, 20000);

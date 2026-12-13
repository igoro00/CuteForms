import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { generate, loadProject, position, prepareRun, readProject } from "../core/index.ts";

import {
  accessSync, constants, closeSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import bunLicense from "./licenses/Bun-1.3.5.txt";
import lgpl21 from "./licenses/LGPL-2.1.txt";
import lgpl3 from "./licenses/LGPL-3.txt";
import gpl3 from "./licenses/GPL-3.txt";

// Linux and Windows on x64 are built natively; there is no cross-compilation.
const windows = process.platform === "win32";
const exe = windows ? ".exe" : "";
export const target = (windows ? "windows" : process.platform) + "-" + process.arch;
const supported = ["linux-x64", "windows-x64"];
export { bunFlags } from "./flags.ts";

// The VSIX's bundled entry point lives beside both native binaries.
const host = resolve(process.env.QTF_HOST ?? join(import.meta.dir,
  import.meta.file === "qtf.mjs" ? "qtf-host" + exe : "../../build/qtf-host" + exe));
const preview = join(dirname(host), "qtf-preview" + exe);

function executable(path: string) {
  try {
    accessSync(path, constants.X_OK);
    return path;
  } catch {
    throw Error("Missing " + path + ". Build the native targets or set QTF_HOST.");
  }
}

export function doctor() {
  const version = (file: string, ...args: string[]) => {
    const result = spawnSync(file, args, { encoding: "utf8", timeout: 5000 });
    return result.status === 0 ? result.stdout.trim().split("\n")[0] : null;
  };
  // Run a tiny trusted offscreen form to catch broken dynamic libraries or
  // missing Qt platform plugins even on systems without development headers.
  const probe = spawnSync(executable(preview), ["--render", "-"], {
    cwd: dirname(preview),
    env: { ...process.env, QT_QPA_PLATFORM: "offscreen" },
    timeout: 5000,
    input: '<ui version="4.0"><widget class="QWidget" name="Main"/></ui>',
    encoding: "utf8",
  });
  if (probe.status !== 0)
    throw Error("Qt preview failed. Check Qt runtime libraries and platform plugins. " +
      (probe.error?.message ?? probe.stderr.slice(-500)));
  // The platform Qt picks for real windows in this environment, if any.
  const { QT_QPA_PLATFORM: _, ...env } = process.env;
  const display = spawnSync(preview, ["--qpa-name"], { cwd: dirname(preview), timeout: 5000, encoding: "utf8" });
  const platform = display.status === 0 ? display.stdout.trim() : null;
  const native = spawnSync(preview, ["--qpa-name"], { cwd: dirname(preview), env, timeout: 5000, encoding: "utf8" });
  const warnings: string[] = [];
  if (process.env.XDG_SESSION_TYPE === "wayland" && platform !== "wayland")
    warnings.push(native.status === 0 && native.stdout.trim() === "wayland"
      ? `QT_QPA_PLATFORM=${process.env.QT_QPA_PLATFORM} makes apps use ${platform ?? "no display"} instead of native Wayland. Unset it to use Wayland.`
      : `Wayland session, but Qt uses ${platform ?? "no display"}. Install the Qt Wayland platform plugin (Debian: qt6-wayland).`);
  const report = {
    bun: Bun.version,
    platform,
    warnings,
    target: process.platform + "-" + process.arch,
    host: executable(host),
    preview: executable(preview),
    offscreen: true,
    qt: version("qmake6", "-query", "QT_VERSION") ?? version("qmake", "-query", "QT_VERSION"),
    cmake: version("cmake", "--version"),
    compiler: version("c++", "--version"),
  };
  if (!supported.includes(report.target)) throw Error("Supported targets: " + supported.join(", "));
  return report;
}

function run(program: string, args: string[], cwd: string) {
  // Keep the CLI stdout exclusively for its structured result.
  const child = spawnSync(program, args, { cwd, stdio: ["ignore", 2, 2] });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    process.exitCode = child.status || 1;
    throw Error(`${program} failed (${child.signal ?? child.status})`);
  }
}

export function launch(root: string, command: "run" | "preview", form?: string) {
  if (command === "preview") {
    const project = readProject(root, undefined, form);
    run(executable(preview), [project.ui], dirname(preview));
    return { project: project.name };
  }
  const { project, forms, issues, warnings } = prepareRun(root);
  for (const issue of issues) console.error(position(issue.at) + "warning: event disabled: " + issue.message);
  for (const warning of warnings) console.error(position(warning.at) + "warning: " + warning.message);
  // Both the host and generated registry must see precisely the active set.
  // Never replace the author's events file to launch a development session.
  const temp = issues.length ? mkdtempSync(join(tmpdir(), "cuteforms-run-")) : undefined;
  try {
    // The host finds every form's events beside the startup form's events.
    if (temp) for (const f of forms) writeFileSync(join(temp, f.form + ".events.json"), JSON.stringify({
      schemaVersion: 1, form: f.form + ".ui", bindings: f.bindings,
    }), { flag: "wx" });
    const events = temp ? join(temp, project.form + ".events.json") : project.events;
    run(executable(host), [project.ui, events, process.execPath, project.entrypoint], root);
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
  return { project: project.name, issues };
}

function notices(dir: string) {
  mkdirSync(dir);
  const qt = windows ? `Windows x64 CuteForms development distribution
The launcher uses Qt 6 Core, Gui, Widgets, UiTools and Network. windeployqt
copied those Qt libraries, the platform plugin and the compiler runtime into
this folder. Qt is available under LGPL v3 (see LGPL-3.txt and GPL-3.txt);
keep the libraries replaceable and provide the notices your Qt license requires.
See https://www.qt.io/licensing/ for Qt licensing options.
` : `Linux x64 CuteForms development distribution
The launcher dynamically links system Qt 6 Core, Gui, Widgets, UiTools and Network.
Install a compatible Qt 6 runtime including a platform plugin. Tested on
Debian 13 with Qt 6.8.2 and X11, and on Arch with Qt 6.12 on X11 and native
Wayland (KWin). For native Wayland install the Qt Wayland platform plugin
(Debian: qt6-wayland). Qt itself is not copied into this folder.
See https://www.qt.io/licensing/ for Qt licensing options.
`;
  const files = {
    "Bun-1.3.5.txt": bunLicense,
    "LGPL-2.1.txt": lgpl21,
    "LGPL-3.txt": lgpl3,
    "GPL-3.txt": gpl3,
    "README.txt": qt + `
runtime/backend embeds Bun ${Bun.version} and dependencies including JavaScriptCore.
See Bun-1.3.5.txt (from https://github.com/oven-sh/bun/tree/bun-v1.3.5)
for third-party components, links and relinking information.
Before redistribution review licenses for your actual dependencies, provide
any required notices, sources and relinking materials, and verify your Qt license.
These development notices alone do not establish compliance.
`,
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
}

function checkBinary(file: string) {
  const fd = openSync(file, "r");
  try {
    const header = Buffer.alloc(512);
    readSync(fd, header);
    // PE: "MZ", then the machine type after the "PE\0\0" signature; ELF: x86-64 class and machine.
    const pe = header.readUInt32LE(0x3c);
    const ok = windows ? header.toString("latin1", 0, 2) === "MZ" && pe < 506 && header.readUInt16LE(pe + 4) === 0x8664
      : header.readUInt32BE() === 0x7f454c46 && header[4] === 2 && header.readUInt16LE(18) === 62;
    if (!ok) throw Error(`Expected an x86-64 ${windows ? "Windows" : "ELF"} executable. Check filesystem permissions for ${file}`);
  } finally {
    closeSync(fd);
  }
  executable(file);
}

// Build in a private directory. Replace only known build output after compilation succeeds.
export function build(root: string, publish: boolean, archive = false) {
  if (!supported.includes(target)) throw Error("Supported targets: " + supported.join(", "));
  checkBinary(executable(host));
  generate(root);
  const project = loadProject(root);
  const { name, ui, events, entrypoint } = project;
  if (["licenses", "runtime", "resources"].includes(name))
    throw Error("Choose a project name other than licenses, runtime or resources for publication.");
  const dist = join(project.root, "dist");
  mkdirSync(dist, { recursive: true });
  const path = join(dist, publish ? name : ".build");
  const previous = lstatSync(path, { throwIfNoEntry: false });
  const marker = ".cuteforms-output";
  const oldMarker = previous && !lstatSync(join(path, marker), { throwIfNoEntry: false })
    ? ".qtforms-output" : marker;
  if (previous && (!previous.isDirectory() || !lstatSync(join(path, oldMarker), { throwIfNoEntry: false })?.isFile()
      || readFileSync(join(path, oldMarker), "utf8") !== name))
    throw Error("Cannot replace unrecognized output " + path);
  const stage = mkdtempSync(join(dist, ".qtf-"));
  const app = join(stage, "app");
  const backup = join(stage, "previous");
  try {
    mkdirSync(app);
    mkdirSync(join(app, "resources"));
    mkdirSync(join(app, "runtime"));
    const backend = join(app, "runtime", "backend" + exe);
    run(process.execPath, ["build", entrypoint, "--compile", "--minify", "--outfile", backend], project.root);
    checkBinary(backend);
    copyFileSync(host, join(app, name + exe));
    // Windows has no system Qt: bring the libraries, platform plugin and runtime along.
    if (windows) run(process.env.QTF_WINDEPLOYQT ?? "windeployqt", ["--no-translations", "--no-system-d3d-compiler",
      "--no-opengl-sw", "--compiler-runtime", join(app, name + exe)], project.root);
    // Every form, side by side. The launcher looks for resources/Main.ui only to find this folder.
    for (const f of project.forms) {
      const p = readProject(root, undefined, f);
      copyFileSync(p.ui, join(app, `resources/${f}.ui`));
      copyFileSync(p.events, join(app, `resources/${f}.events.json`));
    }
    notices(join(app, "licenses"));
    writeFileSync(join(app, marker), name);
    if (previous) renameSync(path, backup);
    try {
      renameSync(app, path);
    } catch (error) {
      if (previous) renameSync(backup, path);
      throw error;
    }
  } finally {
    // Keep the previous application recoverable if rollback failed.
    if (!lstatSync(backup, { throwIfNoEntry: false }) || !lstatSync(app, { throwIfNoEntry: false }))
      rmSync(stage, { recursive: true, force: true });
  }
  if (!archive) return { path, executable: join(path, name + exe) };
  if (windows) {
    const file = join(dist, name + "-windows-x64.zip");
    rmSync(file, { force: true });
    run("tar", ["-a", "-c", "-f", file, "--exclude", name + "/" + marker, "-C", dist, name], project.root);
    return { path, executable: join(path, name + exe), archive: file };
  }
  // Byte-for-byte reproducible: sorted names, fixed times and owners, no gzip
  // timestamp. SOURCE_DATE_EPOCH overrides the default time 0.
  const file = join(dist, name + "-linux-x64.tar.gz");
  const epoch = /^\d+$/.test(process.env.SOURCE_DATE_EPOCH ?? "") ? process.env.SOURCE_DATE_EPOCH : "0";
  const temp = file + ".partial";
  run("tar", ["--sort=name", "--mtime=@" + epoch, "--owner=0", "--group=0", "--numeric-owner",
    "--pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime", "--exclude=" + name + "/" + marker,
    "--use-compress-program=gzip -n", "-cf", temp, "-C", dist, name], project.root);
  renameSync(temp, file);
  return { path, executable: join(path, name), archive: file };
}

"""CLI → native click → standalone smoke under a fresh Xvfb display.

Run with xvfb-run -a python3 tests/integration/linux.py.
The default published-app test requires bubblewrap (user namespaces). Use
--local for a weaker, PATH-only check when CI disables container creation.
"""
import argparse
import ctypes
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tarfile
import tempfile
import time
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
CLI = ROOT / "qtf"
CALLBACK = '''
  const dir = process.env.QTF_PROBE!;
  console.log("callback", Bun.version);
  const title = await Bun.file(dir + "/input").text();
  const choice = await this.dialog.question("Confirm Smoke", title);
  if (choice !== "cancel") throw Error("Unexpected dialog result: " + choice);
  const target = await this.dialog.saveFile("Save Smoke", "out.txt", "Text files (*.txt)");
  if (target !== null) throw Error("Expected a cancelled save dialog: " + target);
  await Bun.sleep(100);
  await this.btnRun.setText(title);
  await Bun.write(dir + "/result", await this.btnRun.getText());
  Bun.spawnSync(["echo", "child stdout"], { stdout: "inherit" });
  await this.pick.setItems(["A", title]);
  await this.pick.setCurrentIndex(1);
  await this.count.setValue(42);
  await this.progress.setValue(await this.count.getValue());
  await this.rows.setItems(["Jeden", title]);
  await this.rows.setCurrentRow(1);
  await this.progress.setToolTip(title);
  await this.grid.setColumns(["Name", "Value"]);
  await this.grid.setRows([[title, "1"], ["only"]]);
  await this.box.setText(title);
  await this.inside.setChecked(true);
  await this.pages.setCurrentIndex(1);
  await this.onPage.setText(title);
  const proc = await this.runProcess(["sh", "-c", "printf 'one\\n'; printf 'two\\n' >&2; exit 4"], { output: this.log });
  await Bun.write(dir + "/choices", JSON.stringify([await this.pick.getItems(),
    await this.pick.getCurrentIndex(), await this.progress.getValue(), await this.rows.getItems(),
    await this.progress.getToolTip(), proc.exitCode, (await this.log.getText()).split("\\n").sort(), await this.grid.getRows(),
    await this.box.getText(), await this.inside.getChecked(), await this.pages.getTabs(), await this.onPage.getText()]));
  await Bun.write(dir + "/pid", String(process.pid));
'''
# Lifecycle: load before show, and veto the first user close.
MEMBERS = '''
  private closeAttempts = 0;
  override async onLoad() {
    await Bun.write(process.env.QTF_PROBE! + "/loaded", "1");
  }
  override async pages_CurrentChanged(index: number) {
    await Bun.write(process.env.QTF_PROBE! + "/page", String(index));
  }
  override async rows_CurrentRowChanged(row: number) {
    await Bun.write(process.env.QTF_PROBE! + "/row", String(row));
  }
  override async count_ValueChanged(value: number) {
    await Bun.write(process.env.QTF_PROBE! + "/count", String(value));
  }
  override async onClosing() {
    if (this.closeAttempts++) return true;
    await Bun.write(process.env.QTF_PROBE! + "/vetoed", "1");
    return false;
  }
'''


def cli(project, *args):
    result = subprocess.run([CLI, *args, "--json"], cwd=project, check=True,
                            stdout=subprocess.PIPE, timeout=90)
    value = json.loads(result.stdout)
    assert value["ok"], value
    return value


def close_window(window):
    # Xvfb has no window manager. Deliver the same protocol as its close button.
    lib = ctypes.CDLL("libX11.so.6")
    lib.XOpenDisplay.restype = ctypes.c_void_p
    display = ctypes.c_void_p(lib.XOpenDisplay(None))
    assert display.value

    class Message(ctypes.Structure):
        _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong),
                    ("send_event", ctypes.c_int), ("display", ctypes.c_void_p),
                    ("window", ctypes.c_ulong), ("message_type", ctypes.c_ulong),
                    ("format", ctypes.c_int), ("data", ctypes.c_long * 5)]

    message = Message(type=33, display=display, window=int(window), format=32)
    message.message_type = lib.XInternAtom(display, b"WM_PROTOCOLS", 0)
    message.data[0] = lib.XInternAtom(display, b"WM_DELETE_WINDOW", 0)
    assert lib.XSendEvent(display, message.window, 0, 0, ctypes.byref(message))
    lib.XCloseDisplay(display)


def isolated(app, probe):
    # Bind runtime dependencies, not the workspace, home, developer tools in
    # /opt, /usr/local, /tmp, or any location holding the upstream Bun install.
    args = ["bwrap", "--die-with-parent", "--clearenv", "--proc", "/proc",
            "--dev", "/dev", "--tmpfs", "/tmp", "--dir", "/home/test"]
    for path in ["/usr/lib", "/usr/share", "/usr/bin", "/lib", "/lib64",
                 "/etc/fonts", "/tmp/.X11-unix"]:
        args.extend(["--ro-bind", path, path])
    args.extend(["--ro-bind", os.environ["XAUTHORITY"], "/tmp/authority",
                 "--ro-bind", app.parent, "/portable app", "--bind", probe, "/data"])
    # Private Qt prefixes can supply runtime libraries missing from the OS.
    if extra := os.environ.get("QTF_TEST_LIBS"):
        args.extend(["--ro-bind", extra, "/extra", "--setenv", "LD_LIBRARY_PATH", "/extra"])
    values = {"PATH": "/usr/bin", "HOME": "/home/test", "LANG": "C.UTF-8",
              "DISPLAY": os.environ["DISPLAY"], "XAUTHORITY": "/tmp/authority",
              "QTF_PROBE": "/data"}
    for key, value in values.items():
        args.extend(["--setenv", key, value])
    return args + ["--chdir", "/home/test", "/usr/bin/sh", "-ec",
                   'if command -v bun; then exit 70; fi; exec "$1"', "test", "/portable app/" + app.name]


def exercise(command, cwd, probe, xy, local=False):
    probe.mkdir()
    title = "Łódź 你好"
    (probe / "input").write_text(title)
    env = dict(os.environ, QTF_PROBE=str(probe))
    if local:
        env["PATH"] = "/usr/bin"
        assert not shutil.which("bun", path=env["PATH"])
    with subprocess.Popen(command, cwd=cwd, env=env, start_new_session=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as process:
        try:
            window = subprocess.check_output(
                ["xdotool", "search", "--sync", "--onlyvisible", "--name", "^Smoke$"],
                text=True, timeout=10).splitlines()[0]
            subprocess.run(["xdotool", "mousemove", "--window", window, *xy,
                            "click", "1"], timeout=3, check=True)
            question = subprocess.check_output(
                ["xdotool", "search", "--sync", "--onlyvisible", "--name", "^Confirm Smoke$"],
                text=True, timeout=6).splitlines()[0]
            subprocess.run(["xdotool", "windowfocus", question, "key", "Escape"], timeout=3, check=True)
            save = subprocess.check_output(
                ["xdotool", "search", "--sync", "--onlyvisible", "--name", "^Save Smoke$"],
                text=True, timeout=6).splitlines()[0]
            subprocess.run(["xdotool", "windowfocus", save, "key", "Escape"], timeout=3, check=True)
            pid = probe / "pid"
            deadline = time.monotonic() + 8
            while not pid.exists() and time.monotonic() < deadline and process.poll() is None:
                time.sleep(0.05)
            assert pid.exists(), "Bun callback did not finish"
            assert (probe / "result").read_text() == title
            assert (probe / "loaded").exists()
            assert json.loads((probe / "choices").read_text()) == [["A", title], 1, 42, ["Jeden", title], title, 4, ["", "one", "two"], [[title, "1"], ["only", ""]], title, True, ["Jeden", "Dwa"], title]
            deadline = time.monotonic() + 5
            while not (probe / "count").exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert (probe / "count").read_text() == "42", "valueChanged(int) not dispatched"
            while not (probe / "row").exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert (probe / "row").read_text() == "1", "currentRowChanged(int) not dispatched"
            while not (probe / "page").exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert (probe / "page").read_text() == "1", "currentChanged(int) not dispatched"
            backend = Path("/proc", pid.read_text())
            assert backend.exists()
            close_window(window)
            deadline = time.monotonic() + 5
            while not (probe / "vetoed").exists() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert (probe / "vetoed").exists() and process.poll() is None, "close not vetoed"
            close_window(window)
            logs, _ = process.communicate(timeout=6)
            assert process.returncode == 0 and "callback" in logs and "user module loaded" in logs, logs
            # Writes to stdout by user code and child processes are just logs.
            assert "raw stdout before start" in logs and "child stdout" in logs, logs
            assert not backend.exists(), "backend orphaned"
            print("Native callback, file read, Unicode widget update and exit OK:", logs.strip())
        except BaseException:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
            print(process.communicate(timeout=3)[0])
            raise


def run(root, local):
    project = root / "Smoke"
    cli(root, "init", "Smoke", "--lang", "bun")
    # Controls beyond the starter button, placed away from it.
    ui = project / "forms/Main.ui"
    form = ET.parse(ui)
    for i, (cls, name) in enumerate([("QComboBox", "pick"), ("QSpinBox", "count"), ("QProgressBar", "progress"), ("QListWidget", "rows"), ("QTextEdit", "log"), ("QTableWidget", "grid")]):
        w = ET.SubElement(form.find("widget"), "widget", {"class": cls, "name": name})
        rect = ET.SubElement(ET.SubElement(w, "property", {"name": "geometry"}), "rect")
        for k, v in zip("x y width height".split(), [20, 200 + 40 * i, 160, 32]):
            ET.SubElement(rect, k).text = str(v)
    box = ET.SubElement(form.find("widget"), "widget", {"class": "QGroupBox", "name": "box"})
    inside = ET.SubElement(box, "widget", {"class": "QCheckBox", "name": "inside"})
    for w, (x, y) in [(box, (400, 20)), (inside, (10, 25))]:
        rect = ET.SubElement(ET.SubElement(w, "property", {"name": "geometry"}), "rect")
        for k, v in zip("x y width height".split(), [x, y, 150, 60 if w is box else 24]):
            ET.SubElement(rect, k).text = str(v)
    pages = ET.SubElement(form.find("widget"), "widget", {"class": "QTabWidget", "name": "pages"})
    for i, title in enumerate(["Jeden", "Dwa"]):
        page = ET.SubElement(pages, "widget", {"class": "QWidget", "name": f"page{i}"})
        ET.SubElement(ET.SubElement(page, "attribute", {"name": "title"}), "string").text = title
    ET.SubElement(page, "widget", {"class": "QLineEdit", "name": "onPage"})
    rect = ET.SubElement(ET.SubElement(pages, "property", {"name": "geometry"}), "rect")
    for k, v in zip("x y width height".split(), [400, 100, 200, 100]):
        ET.SubElement(rect, k).text = str(v)
    form.write(ui, encoding="utf-8")
    location = cli(project, "handler", "ensure", "Main", "btnRun", "clicked")
    assert location["created"]
    path = Path(location["file"])
    lines = path.read_text().splitlines(keepends=True)
    line = location["line"]
    col = location["column"]
    lines[line] = lines[line][:col] + CALLBACK + lines[line][col:]
    source = "".join(lines).replace("extends MainForm {\n", "extends MainForm {" + MEMBERS, 1)
    path.write_text('process.stdout.write("raw stdout before start\\n");\n'
                    'console.log("user module loaded");\n' + source)
    saved = path.read_bytes()
    assert not cli(project, "handler", "ensure", "Main", "btnRun", "clicked")["created"]
    assert path.read_bytes() == saved
    cli(project, "validate")
    cli(project, "generate")
    rect = ET.parse(project / "forms/Main.ui").find(
        ".//widget[@name='btnRun']/property[@name='geometry']/rect")
    xy = [str(int(rect.findtext(axis)) + int(rect.findtext(size)) // 2)
          for axis, size in [("x", "width"), ("y", "height")]]
    exercise([CLI, "run"], project, root / "source probe", xy)
    rename = cli(project, "widget", "rename", "Main", "btnRun", "readFile", "--update-references")
    assert rename["references"] == 3  # two this.btnRun, one btnRun_Click override
    assert path.read_bytes() == saved.replace(b"btnRun", b"readFile")
    # Keep one healthy callback, one deleted function and one external orphan.
    ui = project / "forms/Main.ui"
    form = ET.parse(ui)
    ET.SubElement(form.find("widget"), "widget", {"class":"QPushButton", "name":"other"})
    form.write(ui, encoding="utf-8")
    cli(project, "handler", "ensure", "Main", "other")
    path.write_bytes(saved.replace(b"btnRun", b"readFile"))
    events = project / "forms/Main.events.json"
    data = json.loads(events.read_text())
    data["bindings"].append({"widget":"deleted","signal":"clicked(bool)","handler":"Main.deleted_Click"})
    events.write_text(json.dumps(data))
    before = events.read_bytes()
    exercise([CLI, "run"], project, root / "recovery probe", xy)
    assert events.read_bytes() == before
    failed = subprocess.run([CLI, "publish", "--target", "linux-x64", "--json"], cwd=project,
                            capture_output=True, text=True, timeout=15)
    assert failed.returncode and not json.loads(failed.stdout)["ok"]
    assert "Missing handler" in failed.stderr and "Orphan binding" in failed.stderr
    cli(project, "handler", "disconnect", "Main", "deleted")
    cli(project, "handler", "restore", "Main", "other")
    cli(project, "validate")
    archive = Path(cli(project, "publish", "--target", "linux-x64", "--archive")["archive"])
    first = archive.read_bytes()
    cli(project, "publish", "--target", "linux-x64", "--archive")
    assert archive.read_bytes() == first, "archive is not reproducible"
    # Run what users download: the extracted archive, not the build directory.
    app = root / "portable app" / "Smoke"
    with tarfile.open(archive) as tar:
        tar.extractall(app.parent.parent / "portable tmp", filter="data")
    (app.parent.parent / "portable tmp" / "Smoke").rename(app.parent)
    assert sorted(p.name for p in app.parent.iterdir()) == ["Smoke", "licenses", "resources", "runtime"]
    assert not list(app.parent.rglob("*.ts"))
    assert not list(app.parent.rglob("*.map"))
    probe = root / "published probe"
    exercise([app] if local else isolated(app, probe), root, probe, xy, local)
    print("Published test:", "PATH-only" if local else "isolated, no Bun installed")


MAIN_MULTI = '''import { MainForm } from "./generated/Main.generated";
import Settings from "./Settings";

export default class Main extends MainForm {
  override async btnRun_Click(checked: boolean): Promise<void> {
    const settings = new Settings();
    await settings.showModal();
    await Bun.write(process.env.QTF_PROBE! + "/result", settings.choice + "|" + settings.formId);
  }
}
'''
SETTINGS = '''import { SettingsForm } from "./generated/Settings.generated";

export default class Settings extends SettingsForm {
  choice = "";
  override async onLoad() { await this.field.setText("from settings"); }
  override async ok_Click(checked: boolean): Promise<void> {
    this.choice = await this.field.getText();
    await this.close();
  }
  override async onClosed() { await Bun.write(process.env.QTF_PROBE! + "/closed", "1"); }
}
'''


def multi(root):
    """Main opens Settings modally; Settings returns a value and closes itself."""
    project = root / "Multi"
    cli(root, "init", "Multi", "--lang", "bun")
    cli(project, "form", "add", "Settings")
    ui = project / "forms/Settings.ui"
    form = ET.parse(ui)
    for cls, name, y in [("QLineEdit", "field", 20), ("QPushButton", "ok", 60)]:
        w = ET.SubElement(form.find("widget"), "widget", {"class": cls, "name": name})
        rect = ET.SubElement(ET.SubElement(w, "property", {"name": "geometry"}), "rect")
        for k, v in zip("x y width height".split(), [20, y, 160, 32]):
            ET.SubElement(rect, k).text = str(v)
    form.write(ui, encoding="utf-8")
    (project / "src/Main.ts").write_text(MAIN_MULTI)
    (project / "src/Settings.ts").write_text(SETTINGS)
    cli(project, "validate")
    cli(project, "publish", "--target", "linux-x64")
    for label, command in [("source", [CLI, "run"]), ("published", [project / "dist/Multi/Multi"])]:
        probe = root / ("multi " + label)
        probe.mkdir()
        env = dict(os.environ, QTF_PROBE=str(probe))
        with subprocess.Popen(command, cwd=project, env=env, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, text=True) as app:
            try:
                main = subprocess.check_output(["xdotool", "search", "--sync", "--onlyvisible", "--name", "^Multi$"],
                                               text=True, timeout=10).splitlines()[0]
                subprocess.run(["xdotool", "mousemove", "--window", main, "80", "36", "click", "1"], timeout=3, check=True)
                second = subprocess.check_output(["xdotool", "search", "--sync", "--onlyvisible", "--name", "^Settings$"],
                                                 text=True, timeout=10).splitlines()[0]
                subprocess.run(["xdotool", "mousemove", "--window", second, "100", "76", "click", "1"], timeout=3, check=True)
                deadline = time.monotonic() + 8
                while not (probe / "result").exists() and time.monotonic() < deadline:
                    time.sleep(0.05)
                assert (probe / "result").read_text() == "from settings|Settings-1", (probe / "result").read_text()
                assert (probe / "closed").exists()
                close_window(main)
                logs, _ = app.communicate(timeout=6)
                assert app.returncode == 0, logs
                print("Two forms (" + label + "): modal Settings returned a value and closed")
            except BaseException:
                app.kill()
                print(app.communicate()[0])
                raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="CuteForms integration ") as temp:
        multi(Path(temp))
        run(Path(temp), args.local)

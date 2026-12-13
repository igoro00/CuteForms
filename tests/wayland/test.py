"""Native Wayland: run a class form in source and published form under KWin.

Run via tests/wayland/session.sh (needs kwin_wayland, qdbus6, a C compiler,
wayland-scanner and wayland-client headers). There is no X11 display, so Qt
must use its Wayland platform plugin.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
CLI = ROOT / "qtf"
HERE = Path(__file__).parent
SOURCE = '''import { MainForm } from "./generated/Main.generated";

export default class Main extends MainForm {
  private closes = 0;
  private probe(name: string, value = "1") {
    return Bun.write(process.env.QTF_PROBE! + "/" + name, value);
  }
  override async onLoad() { await this.probe("loaded"); }
  override async onShown() { await this.probe("shown"); }
  override async onResize(width: number, height: number) { await this.probe("resized", width + "x" + height); }
  override async btnRun_Click(checked: boolean): Promise<void> {
    const text = await Bun.file(process.env.QTF_PROBE! + "/input").text();
    await this.probe("answer", await this.dialog.question("Wayland question", text));
    await this.probe("file", String(await this.dialog.openFile("Wayland file")));
    await this.btnRun.setText(text);
    await this.probe("result", await this.btnRun.getText());
  }
  override async onClosing() {
    if (this.closes++) return true;
    await this.probe("vetoed");
    return false;
  }
}
'''


def wait(check, what, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if value := check():
            return value
        time.sleep(0.05)
    raise AssertionError("Timed out waiting for " + what)


scripts = 0


def kwin(body):
    """Run a KWin script; return the JSON values it printed."""
    global scripts
    scripts += 1
    marker = f"CFTEST{scripts}"
    file = Path(os.environ["XDG_RUNTIME_DIR"]) / f"{marker}.js"
    file.write_text(f"const out = v => print('{marker} ' + JSON.stringify(v));\n{body}\n")
    dbus = ["qdbus6", "org.kde.KWin"]
    script = subprocess.check_output([*dbus, "/Scripting", "org.kde.kwin.Scripting.loadScript",
                                      str(file), marker], text=True).strip()
    subprocess.run([*dbus, "/Scripting/Script" + script, "org.kde.kwin.Script.run"], check=True)
    time.sleep(0.3)
    subprocess.run([*dbus, "/Scripting", "org.kde.kwin.Scripting.unloadScript", marker],
                   check=True, stdout=subprocess.DEVNULL)
    lines = Path(os.environ["KWIN_LOG"]).read_text(errors="replace").splitlines()
    return [json.loads(line.split(marker + " ", 1)[1]) for line in lines if marker + " " in line]


def window(caption):
    found = kwin(f"""for (const w of workspace.windowList()) if (w.caption === {json.dumps(caption)})
      out({{x: w.clientGeometry.x, y: w.clientGeometry.y, width: w.clientGeometry.width,
           height: w.clientGeometry.height, app: w.resourceClass, x11: w.x11Client ?? false}});""")
    return found[0] if found else None


def close(caption):
    kwin(f"for (const w of workspace.windowList()) if (w.caption === {json.dumps(caption)}) w.closeWindow();")


def exercise(command, cwd, probe, app_id):
    probe.mkdir()
    text = "Łódź Wayland"
    (probe / "input").write_text(text)
    # No DISPLAY: Qt can only use Wayland. PATH excludes any Bun installation.
    env = {k: v for k, v in os.environ.items() if k not in ("DISPLAY", "QT_QPA_PLATFORM")}
    env.update(QTF_PROBE=str(probe), PATH=os.environ["TEST_PATH"])
    with subprocess.Popen(command, cwd=cwd, env=env, stderr=subprocess.PIPE, text=True) as app:
        try:
            wait(lambda: (probe / "shown").exists(), "onShown")
            assert (probe / "loaded").exists()
            form = wait(lambda: window("Smoke"), "the form window")
            assert form["app"] == app_id and not form["x11"], form
            subprocess.run([INPUT, "click", str(form["x"] + 80), str(form["y"] + 36)], check=True)
            for caption in ["Wayland question", "Wayland file"]:
                wait(lambda: window(caption), caption)
                subprocess.run([INPUT, "key", "1"], check=True)  # Escape
            wait(lambda: (probe / "result").exists(), "the callback")
            assert (probe / "answer").read_text() == "cancel"
            assert (probe / "file").read_text() == "null"
            assert (probe / "result").read_text() == text
            kwin("""for (const w of workspace.windowList()) if (w.caption === "Smoke")
              w.frameGeometry = {x: w.frameGeometry.x, y: w.frameGeometry.y,
                                 width: w.frameGeometry.width + 60, height: w.frameGeometry.height};""")
            size = wait(lambda: (probe / "resized").exists() and (probe / "resized").read_text(), "onResize")
            assert size == f"{form['width'] + 60}x{form['height']}", size
            close("Smoke")
            wait(lambda: (probe / "vetoed").exists(), "onClosing")
            time.sleep(0.3)
            assert app.poll() is None and window("Smoke"), "window closed despite veto"
            close("Smoke")
            _, logs = app.communicate(timeout=8)
            assert app.returncode == 0, logs
        except BaseException:
            app.kill()
            print(app.communicate()[1])
            raise


def main():
    global INPUT
    with tempfile.TemporaryDirectory(prefix="CuteForms wayland ") as temp:
        root = Path(temp)
        gen = root / "gen"
        gen.mkdir()
        for kind, out in [("client-header", "fake-input-client.h"), ("private-code", "fake-input.c")]:
            subprocess.run(["wayland-scanner", kind, HERE / "fake-input.xml", gen / out], check=True)
        flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "wayland-client"], text=True).split()
        INPUT = root / "input"
        subprocess.run(["cc", "-O2", "-I", gen, HERE / "input.c", gen / "fake-input.c", *flags, "-o", INPUT], check=True)

        bun_dir = str(Path(shutil.which("bun")).parent)
        os.environ["TEST_PATH"] = bun_dir + ":/usr/bin"
        run = lambda *args: subprocess.run([CLI, *args, "--json"], cwd=root / "Smoke", check=True,
                                          stdout=subprocess.DEVNULL, timeout=90)
        subprocess.run([CLI, "init", "Smoke", "--lang", "bun", "--json"], cwd=root, check=True, stdout=subprocess.DEVNULL)
        (root / "Smoke/src/Main.ts").write_text(SOURCE)
        run("validate")
        exercise([CLI, "run"], root / "Smoke", root / "source probe", "qtf-host")
        print("Wayland source run: load, show, click, question and file dialogs, resize, close veto OK")
        run("publish", "--target", "linux-x64")
        os.environ["TEST_PATH"] = "/nonexistent"
        exercise([root / "Smoke/dist/Smoke/Smoke"], root, root / "published probe", "Smoke")
        print("Wayland published app OK without Bun on PATH")


if __name__ == "__main__":
    main()

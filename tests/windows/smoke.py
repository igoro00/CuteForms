"""Windows GUI smoke test: real Qt window, real click, Bun callback, clean exit.

Run on a Windows desktop session from the repository root after building the
native targets: python tests/windows/smoke.py. Uses only ctypes/user32.
"""
import ctypes
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from ctypes import wintypes

ROOT = Path(__file__).resolve().parents[2]
BUN = shutil.which("bun")
EMPTY = Path(tempfile.gettempdir()) / "cuteforms-empty-bunfig.toml"
EMPTY.write_text("")
CLI = [BUN, "--no-env-file", "--config=" + str(EMPTY), "--no-install", str(ROOT / "packages/cli/index.ts")]
user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.FindWindowW.restype = wintypes.HWND

SOURCE = '''import { MainForm } from "./generated/Main.generated";

export default class Main extends MainForm {
  private probe(name: string, value: string) {
    return Bun.write(process.env.QTF_PROBE! + "/" + name, value);
  }
  override async onLoad() { await this.probe("loaded", "1"); }
  override async onClosed() { await this.probe("closed", "1"); }
  override async btnRun_Click(checked: boolean): Promise<void> {
    const text = await Bun.file(process.env.QTF_PROBE! + "/input").text();
    await this.btnRun.setText(text);
    const child = await this.runProcess(["cmd", "/c", "echo child"]);
    await this.probe("result", JSON.stringify([await this.btnRun.getText(), child.exitCode, child.output.trim()]));
  }
}
'''


def cli(cwd, *args):
    out = subprocess.run([*CLI, *args, "--json"], cwd=cwd, check=True, stdout=subprocess.PIPE, timeout=180, text=True)
    value = json.loads(out.stdout)
    assert value["ok"], value
    return value


def wait(check, what, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if value := check():
            return value
        time.sleep(0.1)
    raise AssertionError("Timed out waiting for " + what)


def click(hwnd, x, y):
    point = wintypes.POINT(x, y)
    user32.ClientToScreen(hwnd, ctypes.byref(point))
    user32.SetForegroundWindow(hwnd)
    time.sleep(0.3)
    user32.SetCursorPos(point.x, point.y)
    time.sleep(0.1)
    user32.mouse_event(0x0002, 0, 0, 0, 0)  # left down
    time.sleep(0.05)
    user32.mouse_event(0x0004, 0, 0, 0, 0)  # left up


def exercise(command, cwd, probe, env):
    probe.mkdir()
    text = "Łódź Windows"
    (probe / "input").write_text(text, encoding="utf-8")
    env = dict(env, QTF_PROBE=str(probe))
    with subprocess.Popen(command, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace") as app:
        try:
            hwnd = wait(lambda: user32.FindWindowW(None, "Smoke"), "the Qt window")
            wait(lambda: (probe / "loaded").exists(), "onLoad")
            time.sleep(1)
            click(hwnd, 80, 36)  # btnRun at (20, 20, 120 x 32)
            result = wait(lambda: (probe / "result").exists() and (probe / "result").read_text(encoding="utf-8"), "the callback")
            assert json.loads(result) == [text, 0, "child"], result
            user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE, like the title bar button
            logs, _ = app.communicate(timeout=20)
            assert app.returncode == 0, logs
            assert "using stdio" not in logs and "EPIPE" not in logs, logs
            assert (probe / "closed").read_text() == "1", logs
        except BaseException:
            if app.poll() is None:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], timeout=10)
                print(app.communicate(timeout=10)[0])
            raise


def main():
    with tempfile.TemporaryDirectory(prefix="CuteForms windows ") as temp:
        root = Path(temp)
        cli(root, "init", "Smoke", "--lang", "bun")
        project = root / "Smoke"
        (project / "src/Main.ts").write_text(SOURCE, encoding="utf-8")
        cli(project, "validate")
        exercise([*CLI, "run"], project, root / "source probe", os.environ)
        print("Windows source run: Qt window, click, Bun callback with file read and child process, clean exit")
        archive = Path(cli(project, "publish", "--target", "windows-x64", "--archive")["archive"])
        app = root / "portable app"
        with zipfile.ZipFile(archive) as z:
            z.extractall(app)
        assert (app / "Smoke/Smoke.exe").exists() and (app / "Smoke/runtime/backend.exe").exists()
        assert any(app.glob("Smoke/Qt6Widgets*.dll")) and any(app.glob("Smoke/platforms/qwindows*.dll"))
        # No Bun and no Qt on PATH: the folder must be self-contained.
        system = os.environ["SystemRoot"]
        clean = {k: v for k, v in os.environ.items() if k.upper() not in ("PATH", "QT_PLUGIN_PATH")}
        clean["PATH"] = system + r"\System32;" + system
        elsewhere = root / "elsewhere"
        elsewhere.mkdir()
        exercise([str(app / "Smoke/Smoke.exe")], elsewhere, root / "published probe", clean)
        print("Windows published zip: runs without Bun or Qt on PATH, from another directory")


if __name__ == "__main__":
    sys.exit(main())

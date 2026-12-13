"""Run under xvfb-run -a with xdotool installed and the host built."""
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import unittest

HERE = Path(__file__).resolve().parent
HOST = Path(os.environ.get("QTF_HOST", HERE.parents[1] / "build/qtf-host")).resolve()


def find(pid, title):
    return subprocess.check_output(
        ["xdotool", "search", "--sync", "--onlyvisible", "--all", "--pid", str(pid),
         "--name", f"^{title}$"], timeout=8, text=True
    ).splitlines()[0]


def click(pid):
    window = find(pid, "CuteForms protocol probe")
    subprocess.run(["xdotool", "mousemove", "--window", window, "70", "36",
                    "click", "1"], check=True, timeout=3)


class HostTest(unittest.TestCase):
    def probe(self, mode, expected=1):
        command = [HOST, HERE / "Main.ui", HERE / "Main.events.json",
                   sys.executable, HERE / "client.py", mode]
        with subprocess.Popen(command, start_new_session=True, stderr=subprocess.PIPE,
                              text=True) as host:
            try:
                if mode == "click":
                    click(host.pid)
                elif mode == "dialogs":
                    dialogs = [("Message probe", "Escape"), ("File probe", "Escape"), ("Save probe", "Escape")]
                    dialogs.extend((f"Box {i}", key) for i, key in enumerate(
                        ["Return", "Return", "Return", "y", "n", "Escape"], 9))
                    for title, key in dialogs:
                        window = find(host.pid, title)
                        subprocess.run(["xdotool", "windowfocus", window, "key", key],
                                       timeout=3, check=True)
                _, logs = host.communicate(timeout=16)
            finally:
                if host.poll() is None:
                    os.killpg(host.pid, signal.SIGKILL)
        if expected is None:
            self.assertGreater(host.returncode, 0, logs)
        else:
            self.assertEqual(host.returncode, expected, logs)
        match = re.search(r"^peer=(\d+)$", logs, re.M)
        self.assertIsNotNone(match, logs)
        self.assertFalse(Path("/proc", match[1]).exists(), "orphan peer")
        return logs

    def test_external_event_and_reentrant_calls(self):
        self.assertIn("conformance passed", self.probe("click", 0))

    def test_reject_version_and_recover(self):
        self.probe("version", 0)

    def test_dialogs_are_nonblocking(self):
        self.probe("dialogs", 0)

    def test_forced_reap(self):
        self.probe("ignore-eof", None)

    def test_exit_propagation(self):
        self.probe("crash", 23)

    def test_rejected_frames(self):
        for mode in ["malformed", "oversize", "duplicate"]:
            with self.subTest(mode=mode):
                self.probe(mode)

    def test_handshake_timeout(self):
        start = time.monotonic()
        self.probe("timeout")
        self.assertGreater(time.monotonic() - start, 8)


if __name__ == "__main__":
    unittest.main(verbosity=2)

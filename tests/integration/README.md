# Linux verification

From the repository root, build both native targets and install the workspace
dependencies first. Use a private, fresh Xvfb display per test. Dependencies
include Python 3, xdotool, Xvfb, xauth, libX11, Qt's xcb platform plugin and
bubblewrap. No active desktop is needed.

```sh
xvfb-run -a python3 tests/protocol/test_host.py
xvfb-run -a python3 tests/integration/linux.py
```

The Python peer has no SDK dependencies. It waits for a real mouse click,
checks the typed event, fragments a multibyte character, pipelines requests,
reads back the changed widget, checks rejection of unsupported operations,
and closes. Other sessions exercise the two native dialogs, invalid frames,
version negotiation, timeout, abnormal exit, and forceful child cleanup.

The second test scaffolds a project, inserts a callback at the position
returned by the CLI and checks that regeneration preserves it. It drives
the Qt application twice, via the CLI and via a copy of the published
artifact in a path containing spaces. Each run reads a Unicode string with
Bun.file, updates the actual button, checks the value read back, requests
a normal window close and checks the backend PID is gone.

The default publication test uses bubblewrap with a fresh home, cleared
environment, separate working directory and an isolated filesystem. It
binds the base system's binaries, shared libraries, fonts and other system
data, the test display, probe data and published artifact. It does not
mount the workspace, developer home, /opt, /usr/local or host temporary
directory. Start with a system that has no Bun in /usr/bin. If a Qt runtime
library is missing on the base system, QTF_TEST_LIBS may point to a directory
containing just the missing shared libraries. This is a deployment check on
the same distro and kernel, not a sandbox for running hostile applications.

Where user namespaces are disabled, pass --local to the second command for
a weaker smoke test with Bun excluded from PATH. This option does not
demonstrate a clean filesystem.

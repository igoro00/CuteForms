# CuteForms Linux PoC verification

Local run on 2026-12-12. Stage 0 passed all six checks in the [decision record](decisions/0001-linux.md). Stage 1 contracts are [experimental v1](contracts.md). Stage 2 delivered Linux x86-64 only. Native, editor, core, SDK, CLI and QA work was integrated from separate branches. No external publication or remote CI run.

## Results

[Selected test output](evidence/linux.log) · [Installed designer](evidence/editor.png) · [Isolated Reader](evidence/reader.png)

Debian 13, glibc 2.41, GCC 14.2, CMake 3.31.6, Qt Widgets and official Designer 6.8.2, Bun 1.3.5, TypeScript 5.9.3, Node 24.22.3 for tools, desktop VS Code 1.100.3, Playwright Core 1.58.2. X11 through Xvfb. The local build used a private Qt prefix and a local Bun install. The disposable computer has a shell setup file at build/activate. A fresh checkout uses the [README](../README.md).

- PASS. Frozen installation, strict TypeScript, 21 Bun tests with 115 assertions, CMake/Ninja build, 1 CTest suite, 7 independent protocol tests.
- PASS. CLI init with and without btnRun, doctor, validation, ensure, deterministic regeneration, preview, run, compilation and standalone publication. Tested malformed inputs, collisions, legacy manifest handling and protection of user files.
- PASS. Installed VSIX opened standard XML. Real pointer drags placed all five controls, resized a button, updated text and exercised save, undo, redo and reopen. A bound object rename preserved the handler. An external rename produced an orphan diagnostic.
- PASS. Double-click produced a typed callback and placed the cursor in its body with the source already open. A dirty source remained untouched. Repeated navigation preserved saved code.
- PASS. The installed editor moved an absolute button in the official Designer fixture. The rest of the XML matched byte for byte, including nested layouts, custom declaration, resources, Unicode and native connection. A separate official save test checked semantic preservation and read the edited text through QUiLoader using the promoted label's base class. The custom plugin was unavailable. The simple acceptance form ran unchanged after Designer saved it.
- PASS. The installed VSIX opened an empty CLI project. Automated input placed three controls, changed the button text, double-clicked, inserted application logic in the generated callback, invoked Run and interacted with real Qt widgets. Bun.file read the input and the test verified the native output through widget.get. The first successful callback took **21.608 s** including init and VS Code startup, excluding prerequisites and extension installation. This is an automated observation, not human typing time. The same test repeated navigation, moved the input in official Designer, verified the updated canvas, ran again and exercised the compiled app. The committed Reader example uses that form with a file picker and without the test-only output recording.
- PASS. Python standard-library peer, UTF-8 fragmentation, multiple messages, event arguments, asynchronous reentrant RPC, console isolation, native dialogs, invalid operations, version mismatch, oversized and malformed frames, timeout, child failure and forced cleanup. Normal window close left no backend PID. No platform-specific process APIs in the shared runtime.
- PASS. Standalone publication launched from a different directory in a path containing spaces, in a bubblewrap filesystem without installed Bun. System Qt was present with the missing UiTools library supplied separately. The Reader artifact also ran there. This uses the same Debian kernel and libraries. It does not establish cross-distribution compatibility.
- PASS. Preview displayed with an instrumented startup script that would write a marker if executed. The marker was absent. A separate real Restricted Mode run declined workspace trust and observed no CuteForms webview. Unit and native checks reject DTDs. These are targeted checks, not a security audit.
- PASS. [Quickstart](quickstart.md), [wire specification](../protocol/specification.md), [limitations and licensing](architecture.md), schemas, fixtures and package instructions are included.

## Reproduce the editor tests

After the README setup, point CODE_DIR at an extracted official VS Code Linux x64 1.100.3 directory. Use a disposable display and a test user. The harness launches Electron with its sandbox disabled and a temporary debugging port for Playwright. Keep the display size below for the official Designer dock positions. Use the English UI with default font scaling and no window manager.

```sh
export CODE_HOME="$CODE_DIR"
export PATH="/usr/lib/qt6/bin:$PATH"
xvfb-run -a -s '-screen 0 1700x960x24' sh packages/vscode-extension/test/run.sh
xvfb-run -a -s '-screen 0 1700x960x24' bash tests/e2e/run.sh
xvfb-run -a bash tests/e2e/trust.sh
```

The feature and timing tests deliberately trust their generated projects. The last test uses a fresh profile with trust enforcement enabled. The local artifact directory contains cuteforms.vsix, qtf-host, qtf-preview, Reader/ and Reader-linux-x64.tar.gz. To recreate the archive after publishing from examples/Reader, run `tar -C examples/Reader/dist -czf dist/Reader-linux-x64.tar.gz Reader`.

## Remaining work

Hosted CI is unverified. Its Linux workflow covers unit, native, protocol, Designer, PATH-only smoke and packaging checks. The full VS Code and isolated publication suites ran locally. The IDE canvas approximates Qt. Keep layout editing, resource packaging, custom plugins, multi-form support, wider signals, dedicated logging transport, recovery across power loss and accessibility testing on a physical desktop for later work. Before release, review the name and licenses and rerun packaging tests on intended target distributions. No other OS or production language backend was implemented.

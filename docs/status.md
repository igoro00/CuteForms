# CuteForms verification

## MVP (2026-12-13)

- Stale references: the Bun adapter checks typed helper accesses against current form definitions without importing project code. CLI errors include file/line/column; Run and the designer report warnings. `bun run typecheck`, `bun run test` (38), Linux integration including isolated publish, both installed VSIX tests (1.100.3 and 1.150.0, warning in `src/helper.ts` for `Settings.oldButton`), and Reader E2E (11.767 s) passed.
- [Windows run 49132941232](https://github.com/igoro00/CuteForms/actions/runs/49132941232): 38 Bun tests, native MSVC x64 build, CTest 2/2 and Doctor passed on Windows Server 2025, Qt 6.8.3, Bun 1.3.5. `tests/windows/smoke.py` clicked the Qt button, read Unicode from a file, verified a widget update and subprocess output, closed the window and verified `onClosed` and clean exit. Passed from source and an extracted ZIP with a different working directory and no Bun or Qt on PATH. The VSIX packaged successfully. This runner already has the Visual C++ runtime.
- [Linux run 49059191493](https://github.com/igoro00/CuteForms/actions/runs/49059191493) passed. Local Linux checks: 37 Bun tests, CTest 2/2, VSIX on Code 1.100.3 and 1.150.0 (including layout editing), native Wayland and X11 integration including modal forms from source and published, Reader E2E 8.624 s to first callback.

## Original Linux PoC

Local run on 2026-12-12. Stage 0 passed all six checks in the [decision record](decisions/0001-linux.md). Stage 1 contracts are [experimental v1](contracts.md). Stage 2 delivered Linux x86-64 only. Native, editor, core, SDK, CLI and QA work was integrated from separate branches. No external publication or remote CI run.

## ListWidget and save dialogs (2026-12-13)

`QListWidget` (items, `currentRow`, `currentRowChanged(int)`) follows the combo box path through XML, designer, host, preview, SDK and protocol. `dialog.saveFile(title, name?, filter?)` returns the chosen path or null; Qt confirms overwriting and the app writes the file. `openFile` accepts an optional name filter.

- PASS: `bun run test` (32), CTest 2/2 (`currentRow` restored after items as Designer saves them, row signals on selection and on clearing), `tests/protocol/test_host.py` 7/7 (save dialog opens with a suggested name and is cancelled; invalid `name` rejected), `tests/integration/linux.py` (save dialog cancelled, list items and row set with `rows_CurrentRowChanged` dispatched, in source, degraded and isolated published runs), installed VSIX on VS Code 1.100.3 and 1.150.0 (list dragged from the toolbox, three default items saved), Reader E2E (9.19 s), Designer round trip, Wayland test.

## ComboBox, SpinBox and ProgressBar (2026-12-13)

Three new toolbox controls across the whole stack: registry, Designer XML (`<number>` properties, `<item>` entries; a range added later is inserted before `value` so Qt does not clamp it), designer canvas and inspector (multi-line items), typed SDK members, `currentIndexChanged(int)` and `valueChanged(int)` handlers and decorators, native host bridges and property access, safe preview renderer, wire v1 schema (integer and string-array values) and spec.

- PASS: `bun run test` (32 tests: XML round trip incl. escaping, item replacement, range ordering, integer validation; generated members, override signatures and decorator types), CTest 2/2 (new `choices` test: Designer property order restored by QUiLoader, clamping, invalid values rejected, integer signal arguments, preview render), `tests/protocol/test_host.py` 7/7, official Designer round trip.
- PASS: `tests/integration/linux.py` sets combo items and index, spin and progress values through the real host, receives `valueChanged(int)` in an override, in source, degraded and isolated published runs. Installed VSIX on VS Code 1.100.3 and 1.150.0 dragged all three tools, edited items (with `&`, `<`, non-ASCII) and a spin value, then rendered them in native Preview. Reader E2E (8.943 s) and the Wayland test.

## Located warnings instead of blocked runs (2026-12-13)

A typo in an override name (`btnRun_Clik`) or a decorator for an unknown control used to stop `qtf run` and the designer entirely. Now they are warnings with a source position: Run continues (the method is simply never called), the designer lists them, and `validate`, `generate` and `publish` still reject them. Every binding problem also carries a position (the handler, or the form class if the handler is gone). The designer marks these in `src/Main.ts`, and `qtf run` prints `file:line:col: warning: ...`, which the `$cuteforms` problem matcher turns into Problems entries. A control named like a class member remains a hard error, since it would break `this.<control>`.

- PASS: `bun run test` (31; class test asserts the exact typo position and that only the affected event is disabled), installed VSIX on VS Code 1.100.3 and 1.150.0 (typo override plus throwing `onShown`: app runs, Problems shows the error at line 6 and the warning at line 8), Reader E2E (9.419 s), `tests/integration/linux.py` (located "event disabled" warnings).

## Runtime errors and Publish in VS Code (2026-12-13)

An exception in a handler, lifecycle method, timer or unawaited promise no longer only goes to stderr. The SDK logs `file:line:col: error: method: message` pointing at the first frame in user code, then the stack, and shows a native error dialog. The app keeps running. A broken session with the host is still fatal (exit 1). Run tasks use a `$cuteforms` problem matcher, so errors appear in Problems and link to the line. Published builds are minified, so the dialog and log show the message without a source location. **CuteForms: Publish for Linux x64** (also a designer button) runs `qtf publish` as a task and offers to reveal the output.

- PASS: `bun run test` (31 tests; new SDK test: handler error with exact location, timer error, later events still dispatched, exit 0), installed VSIX on VS Code 1.100.3 and 1.150.0 (`onShown` throws: Problems entry at `src/Main.ts` line 6, native "Error in onShown" dialog, normal exit 0), Reader E2E now publishing through the command (8.796 s to first callback), `tests/integration/linux.py`, `tests/wayland/test.py`.

## Hosted CI (2026-12-13)

First verified GitHub Actions run (Debian 13 container) on `master` at `84d0bde`: unit and type checks, native build and CTest, protocol tests, official Designer round trip, integration test (PATH-only publication), installed VSIX on VS Code 1.100.3, Reader E2E (8.434 s to first callback) and Restricted Mode, all passing in 2 min 46 s. The Wayland test is local only.

## Native Wayland (2026-12-13)

Until now all GUI tests forced X11 (Xvfb). On the developer's KDE Plasma Wayland session, VS Code and Plasma do not set `QT_QPA_PLATFORM`, so CuteForms apps already ran natively on Wayland there; only the agent shell had `QT_QPA_PLATFORM=xcb`. No host or SDK change was required.

- New `tests/wayland/`: a private headless `kwin_wayland --virtual` session (own HOME, runtime dir and D-Bus, no XWayland), input through KWin's fake-input protocol and window geometry/closing through KWin scripts.
- PASS on Arch (KWin 6.8.4, Qt 6.12.1): source run and published app without Bun on PATH, both as Wayland clients. `onLoad`, `onShown`, click callback reading a file, native question and file dialogs cancelled with Escape, compositor resize reaching `onResize`, first close vetoed by `onClosing`, second close exiting with 0.
- `qtf doctor --json` now reports `platform` (verified: `wayland` in the Plasma session and headless KWin, `xcb` under Xvfb and with `QT_QPA_PLATFORM=xcb`, null without a display) and `warnings` (verified for the forced-xcb case). `qtf-preview --qpa-name` prints the backend (`--platform` is consumed by Qt itself).
- Not covered: the Wayland test is not in CI (KWin in the Debian container is unverified); dev runs report app id `qtf-host` (published apps use their own name); GNOME/wlroots compositors untested.

## Handlers follow renamed controls (2026-12-13)

With consent (Update References / `--update-references`), renaming `btnRun` to `start` now also renames `override btnRun_Click` to `start_Click`, calls to `this.btnRun_Click` and the binding ID. Custom names chosen with a decorator are kept. Skipped when the new name would collide with an existing member or binding. Function-export projects are unchanged.

- PASS: `bun run test` (30/30, new rename assertions), `tests/integration/linux.py` (CLI rename now reports 3 references), installed VSIX tests on VS Code 1.100.3 and 1.150.0 (designer rename, external rename + Reconnect and restore now use the new method name), Reader E2E.

## Rename without save conflicts (2026-12-13)

Renaming a just-added control showed VS Code's "content of the file is newer" error: the extension saved the form, then rewrote `Main.ui` on disk itself. Now a control without events or code references is renamed as an ordinary in-editor edit (no save, undoable). When a binding or code is involved, the form change goes through the VS Code document and save; only bindings, `src/Main.ts` and generated files are written directly.

- PASS: installed VSIX tests on VS Code 1.100.3 and 1.150.0 (new check: add, rename unbound control, undo/redo, save; existing bound rename with Update References), Reader E2E (9.261 s to first callback), `bun run typecheck`, `bun run test` (30/30).

## Class-based forms (2026-12-13)

New projects use `export default class Main extends MainForm` (WinForms style). Double-click generates an `override` of an empty generated base method; a typed `@events.control.signal` decorator lets a method keep its own name. Window lifecycle: `onLoad`, `onShown`, `onResize`, `onClosing` (veto) and `onClosed`, negotiated as the optional `lifecycle` capability of wire v1. Function-export projects keep working. See the [quickstart](quickstart.md#choose-your-own-method-name).

- PASS on Arch: `bun run typecheck`, `bun run test` (30 tests, 200 assertions; class test covers override navigation, decorator discovery and registry, idempotent generation, `this.`/`@events.` rename with consent, conflicts, unknown events and overrides, member name clashes), CTest 2/2, `tests/protocol/test_host.py` 7/7 and the official Designer round trip.
- PASS: strict `tsc` on a scaffolded project accepted `override` with `--noImplicitOverride` and decorators, rejected a decorator with the wrong parameter type; `bun build --compile` succeeded.
- PASS: `tests/integration/linux.py` ran a class form through the real host: `onLoad` before show, override callback with file read, dialog cancellation and widget update, first close vetoed by `onClosing`, second accepted, rename updating `this.btnRun`, degraded run, restore and isolated publication without Bun.
- PASS: installed VSIX tests on VS Code 1.100.3 and 1.150.0 (override generation, navigation, rename, reconnect, restore, disconnect, preview). Reader E2E on 1.150.0 replaced the generated override with `@events.pushButton1.clicked async readFile` before the first run (8.981 s to first callback); binding file unchanged; repeat navigation, Designer round trip, rerun and published callback passed.

## Callback names and native message boxes (2026-12-12)

New callbacks use a stable `event_N` export and a separately editable function name in one declaration. This replaces the proposed two-statement alias so deleting a callback cannot leave a dangling export. Old declarations still work. Wire v1 adds an optional `messageBox` capability and `kind` parameter, with the original plain message behavior preserved. Superseded by class-based forms above.

- PASS on Arch: `bun run typecheck`, `bun run test` (29 tests, 180 assertions), strict compilation of generated Reader and dialog result types, native build, VSIX packaging and the official Designer round trip with QUiLoader.
- PASS: `tests/protocol/test_host.py` (7/7) exercised public Qt dialogs, including information, warning, error, yes, no, cancellation, invalid kind and a concurrent property read. `tests/integration/linux.py` verified Bun `dialog.question` cancellation, file reads and widget updates in normal and degraded runs and an isolated publication without system Bun.
- PASS: VSIX tests on 1.100.3 and 1.150.0 in bubblewrap without the checkout or `qtf` on PATH. The Reader E2E on 1.150.0 used TypeScript Rename Symbol to change `onPushButton1Click` to `readFile` before the first run (11.134 s to first callback). The binding file stayed byte-identical. Repeat navigation, official Designer round trip, rerun and published callback passed.

## Window editing and bundled CLI (2026-12-12)

The Linux x64 VSIX includes Bun-targeted `qtf.mjs`, `qtf-host` and `qtf-preview`. It uses the developer's Bun and compatible system Qt libraries. The [quickstart](quickstart.md) covers editing the root QWidget. Resizing changes the window, not the absolute coordinates of the children. Layout-managed forms still require Qt Designer.

- PASS on Arch: frozen install, `bun run typecheck`, `bun run test` (28 tests, 172 assertions), `bun run native`, CTest (2/2; QUiLoader title, resize constraints and preview at 100% and 150%), packaging and Restricted Mode.
- PASS: installed extension tests on VS Code 1.100.3 and 1.150.0 edited title and limits, resized by dragging, undid and redid the drag, saved, reopened and verified the native Preview title and 544 × 414 geometry.
- PASS: in a separate bubblewrap run with `/home` hidden, only test drivers, fixtures, tools and the VSIX mounted in `/mnt`, no CLI on PATH and `QTF_CLI`/`QTF_HOST` unset, `tests/e2e/run.sh` used the installed CLI to scaffold Reader. VS Code 1.150.0 Run reached the first callback in 10.295 s, then passed repeat navigation, official Designer round trip, rerun and publication with a working callback.

## Live form types (2026-12-12)

The designer now generates the typed form and its SDK dependency from the current `Main.ui` document, including unsaved edits. It does not create handlers, edit bindings or regenerate dispatch during this sync. Unchanged generated files are not rewritten. Incomplete TypeScript does not block widget generation. Invalid XML leaves the last valid types in place.

- Reproduced on the earlier VSIX: after five toolbox drops `form` was empty before save. The installed editor suite on VS Code 1.100.3 and 1.150.0 now sees all five controls before save or double-click. The actual TypeScript completion provider offered `setText` for `form.label1.` in an already open, unsaved `Main.ts`. Delete, undo, redo and an external rename also updated types.
- PASS on Arch Linux: `bun run typecheck`, `bun run test` (27 tests, 162 assertions), VSIX packaging, Restricted Mode and `tests/e2e/run.sh` (12.675 s to first callback on VS Code 1.150.0).

[TODO](../TODO.md) tracks form resizing, window properties, callback naming, message boxes and bundling `qtf` with the extension.

## Event recovery before MVP expansion (2026-12-12)

Priority: a broken event must not disable unrelated work. [Repair instructions](quickstart.md#repair) cover rename, reconnect, restore and disconnect in both the editor and CLI. The tooling contract now reports per-binding issues and distinguishes development runs from strict validation and publication. Manifest, event file and wire formats are unchanged.

- PASS on Arch Linux: `bun run typecheck`, `bun run test` (26 tests, 150 assertions) and VSIX packaging. Tests include shadowed variables, consent and stale edits, missing callbacks, collisions and preservation of other bindings.
- PASS: `tests/integration/linux.py` renamed a real control with two TypeScript references, removed another callback and introduced a separate orphan. The healthy Qt button still read a file and returned Unicode through RPC. Both warnings were emitted, the events file stayed byte-identical and publication failed with both diagnostics. After explicit disconnect and stub restoration, validation, publication and the isolated callback succeeded.
- PASS: installed editor tests on VS Code 1.100.3 and 1.150.0 updated source references with consent, reconnected an external rename, recreated a deleted callback using the original handler ID and disconnected it after a second deletion. `tests/e2e/run.sh` on 1.150.0 also passed the full Reader path (11.419 s to first callback).

Next error-handling work: detect stale accesses outside `src/Main.ts`, provide navigation from diagnostics to source locations and improve runtime exception reporting. Dynamic keys and references through intermediate objects still need manual review. A recreated stub cannot recover deleted business logic.

## Arch Linux follow-up (2026-12-12)

Fresh checkout, x86-64, glibc 2.44, GCC 16.2.1, CMake 4.5.1, Qt Widgets and official Designer 6.12.1. Tests used local upstream Bun 1.3.5, Node 24.12.0 and disposable Xvfb displays. The system Bun 1.4.3 also passed the unit suite. Use the [local toolchain instructions](../README.md) to put the tested versions and system CMake ahead of other installations.

- PASS: frozen dependency install, TypeScript, 22 Bun tests (122 assertions), native build, `qtf doctor --json`, CTest (1/1), Python protocol tests (7/7), Designer round trip with QUiLoader readback and the isolated source/published integration test.
- Fixed `handler ensure` and designer double-click after checkout. Previously a bound handler opened with missing imports when Git omitted `src/generated`. The regression test reproduced the missing registry, then passed with regeneration enabled. It also checks a subsequent external form edit and byte preservation of user code and bindings.
- PASS: packaged VSIX on desktop VS Code **1.100.3** and **1.150.0**. Both exercised the five controls, preview, dirty buffers, repeated navigation with a deleted generated type file, rename, orphan diagnostics, XML preservation and Restricted Mode. The latter test now checks the XML editor is displaying the form, including when VS Code starts directly in Restricted Mode.
- PASS: automated Reader from empty project to first native file callback in **9.454 s** (1.100.3) and **10.250 s** (1.150.0). Both continued through repeat navigation, official Designer edit, rerun and published callback. The harness waits for each VS Code task to exit successfully before targeting the next window. Timings exclude installation and measure automation.
- PASS: built `dist/cuteforms.vsix`, native binaries and `dist/Reader-linux-x64.tar.gz`. Unpacked the archive, launched it via the bubblewrap test environment without Bun, entered `/data/input.txt`, clicked Read file and compared text copied from the native output via xclip with `examples/Reader/input.txt`. Exact match and exit code 0. This verifies the Arch build on the same system libraries.

## Original Debian results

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

After the README setup, point CODE_DIR at an extracted official VS Code Linux x64 1.100.3 directory or `/usr/share/code` for the tested Arch installation. Use a disposable display and a test user. The harness launches Electron with its sandbox disabled and a temporary debugging port for Playwright. Keep the display size below for the official Designer dock positions. Use the English UI with default font scaling and no window manager. Run the commands sequentially: concurrent `xvfb-run -a` starts can race for the same display on Arch. For parallel runs use distinct free `-n` display numbers instead of `-a`.

```sh
export CODE_HOME="$CODE_DIR"
export PATH="/usr/lib/qt6/bin:$PATH"
unset WAYLAND_DISPLAY
export XDG_SESSION_TYPE=x11 QT_QPA_PLATFORM=xcb
xvfb-run -a -s '-screen 0 1700x960x24' sh packages/vscode-extension/test/run.sh
xvfb-run -a -s '-screen 0 1700x960x24' bash tests/e2e/run.sh
xvfb-run -a bash tests/e2e/trust.sh
```

The feature and timing tests deliberately trust their generated projects. The last test uses a fresh profile with trust enforcement enabled. The local artifact directory contains cuteforms.vsix, qtf-host, qtf-preview, Reader/ and Reader-linux-x64.tar.gz. To recreate the archive after publishing from examples/Reader, run `tar -C examples/Reader/dist -czf dist/Reader-linux-x64.tar.gz Reader`.

## Remaining work

Hosted CI passes on GitHub Actions (see above). CI uses PATH-only publication smoke testing; the stronger bubblewrap test ran locally. The IDE canvas approximates Qt. Keep layout editing, resource packaging, custom plugins, multi-form support, wider signals, dedicated logging transport, recovery across power loss and accessibility testing on a physical desktop for later work. Before release, review the name and licenses and rerun packaging tests on intended target distributions. No other OS or production language backend was implemented.

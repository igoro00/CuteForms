# CuteForms — developer experience

- [x] **Resize the form.** Drag the window edges/corner in the designer or enter width and height. Save the root `geometry` in standard Qt XML. Test undo, redo, reopen and resizing the running window at different display scales.
- [x] **Window properties.** Select the form by clicking empty canvas space. Expose `windowTitle`, size and minimum/maximum dimensions in the inspector. Verify the title and size in native Preview and Run.
- [x] **Freely rename callbacks.** New callbacks separate stable event identity from the function name. Keep typed double-click navigation, TypeScript Rename Symbol and existing `Main.foo_Click` projects.
- [x] **Message boxes from user code.** Native `dialog.information`, `warning`, `error` and `question` with typed results and cancellation. The original `dialog.message` remains available.
- [x] **Bundle `qtf` with the Linux VSIX.** Ship the CLI, host and preview helper with the extension; resolve them relative to the installed extension. Keep the standalone CLI available. Verify Create → Preview → Run in a fresh profile with no `qtf` on `PATH`, no `QTF_CLI` and no repository checkout. Document Qt and Bun prerequisites separately.

- [x] **WinForms-style user code.** `class Main extends MainForm` with `override` handlers, optional typed `@events` decorators and window lifecycle methods.

See the [quickstart](docs/quickstart.md#choose-your-own-method-name) for examples and migration.

## MVP (AGENTS.md stage 3)

Each item ships as its own commit with tests, pushed to `master` after CI passes.

Controls and dialogs
- [x] ComboBox, SpinBox, ProgressBar, ListWidget.
- [x] Native file dialogs (open, save, filters) and message boxes.
- [x] TableWidget (columns, rows of text cells, `cellClicked(int,int)`).
- [x] GroupBox and nested containers (drop into, drag out, nested boxes; boxes with Designer layouts stay Designer-only inside).
- [x] Tabs (QTabWidget pages: switch, drop onto a page, add/rename/remove empty pages, `currentChanged(int)`).
- [x] Broader properties: tooltip (all), placeholder text and read-only (line and text edits; read-only spin box).

Designer
- [x] Snap to grid while dragging and resizing (10 px, hold Alt for pixel precision).
- [x] Multi-selection (Ctrl/Shift+click, rectangle, Ctrl+A), moving several controls, arrow-key nudging, delete selection.
- [x] Clipboard: copy, cut, paste (also between forms), duplicate (Ctrl+D).
- [x] Layout editing: vertical, horizontal and grid layouts on the form, group boxes and tab pages; add, remove and reorder laid-out controls; break back to positions. Nested layouts and spacers stay Qt Designer's.
- [x] Robust external-edit handling: a save by Qt Designer during unsaved designer edits asks Load from Disk / Keep My Changes.

Project and runtime
- [x] Multiple forms: `qtf form add NAME` / **CuteForms: Add Form**, `await new Settings().show()` / `showModal()`, `close()`, per-window lifecycle and events.
- [x] `qtf backends list`.
- [x] Logging/IPC isolation: protocol on a private local socket (named pipe on Windows); stdout is free for logs; stdio fallback for other peers.
- [x] CLI-wrapper helpers: `this.runProcess([...], { output })` streams into a text edit; `appendText` on text edits.
- [x] Reproducible Linux `tar.gz` from `qtf publish --target linux-x64 --archive`.

Windows (GitHub Actions `windows-latest`)
- [x] Native Windows build of host and preview in CI.
- [ ] Portable ZIP with `windeployqt`, Windows VSIX and GUI smoke tests.

## Error handling follow-up

- [x] Detect stale references outside `src/Main.ts` (typed property and literal bracket accesses in `src`).
- [x] Navigate to the failing source location from diagnostics.
- [x] Improve runtime exception reporting for callbacks.
- [x] Publish from VS Code.

# CuteForms architecture

## Project and editor

The VSIX runs a custom text editor in desktop VS Code. Its webview displays an approximate absolute-position canvas and posts versioned edits. The extension host validates them and applies a WorkspaceEdit to the XML document. Save and undo are VS Code operations for geometry and ordinary properties. Binding changes and object renames are multi-file disk operations. Save dirty files first. The core stages replacements, checks snapshots and attempts rollback on I/O failure. There is no crash-safe multi-file transaction or project-wide undo.

The CLI and VSIX share a Saxes tree with UTF-16 source ranges and the same widget registry. Targeted edits preserve unrelated bytes. The form must have one QWidget root. Prefer official Designer for layouts, containers, resource references, rich text, custom widgets and native connections. These structures can be preserved without being editable or runnable. Identifiers must be unique ASCII identifiers. A renamed control retains its handler ID. With explicit consent the Bun adapter updates direct references to the imported form in src/Main.ts. Other modules and dynamic access need manual review.

Development runs report invalid links and generate matching host and backend routes for valid bindings only. The CLI writes a temporary events file for a degraded session and removes it when the host returns. It never guesses an external rename. The original bindings remain available for [explicit repair](quickstart.md#repair). Structural errors (including duplicate bindings), TypeScript syntax errors and unsafe paths still stop the run. Preview loads the UI independently of handler validity. Build and publication refuse unresolved events.

Project schema v1 and event schema v1 live under [protocol/schema](../protocol/schema). Additional semantic checks cover duplicate keys, links, path containment, widget names, signal compatibility, orphan bindings and handler signatures. The TypeScript compiler API checks syntax and supported exported functions. This is a limited binding check. Application authors should still typecheck their business logic. Handler locations are zero-based UTF-16. The Bun adapter generates a typed facade and registry under src/generated. Named exports live in src/Main.ts. The launch module is src/start.ts because the pinned Bun bundler confused main.ts and Main.ts during testing.

User code is a class derived from the generated `MainForm`, as in WinForms. Double-click generates an `override` of an empty base method, so a deleted handler leaves valid TypeScript. A method can instead carry a typed `@events.control.signal` decorator to choose its own name. The tooling reads overrides and decorators from the TypeScript AST without running user code. The decorators are no-ops at runtime. The registry dispatches to the instance method resolved at generation time. Older function-export projects remain supported.

## Execution

The CLI provides an explicit program and argument vector to the Qt host. The host owns the GUI thread, loads the form with QUiLoader and supervises the backend with QProcess. Runtime access is limited to nine named widget types (push button, line edit, text edit, label, check box, combo box, spin box, progress bar, list) and seven explicit signal bridges. All property methods are asynchronous. Handlers execute serially and responses continue to flow while a handler is suspended. Avoid setting a control to a new value from its own change handler without guarding against feedback. The [wire specification](../protocol/specification.md) and [independent Python test peer](../tests/protocol/client.py) define and exercise the language boundary.

The SDK redirects console output to stderr before loading the user module. Direct writes to stdout, including native dependencies and inherited child output, can break framing. Redirect those streams explicitly. The SDK logs callback errors. The host treats a corrupt channel or unexpected child exit as a session failure.

## Security and preview

VS Code disables the extension in Restricted Mode. Opening a form in a trusted workspace parses the XML and validates project data. The local webview uses a nonce, a restrictive CSP, textContent and validated messages. Explicit Run and build commands grant the backend normal process rights. Do not run projects from untrusted sources.

For Preview the CLI launches a second binary which parses a bounded subset using QXmlStreamReader and constructs built-in controls directly. It rejects DTDs, layouts and arbitrary classes, ignores native connections and resources, and uses plain text. Maximum preview size is 2 MiB, 512 widgets, depth 32. The offscreen renderer also caps image area and device pixel ratio. Its JSON output includes PNG, bounds, parent, hidden status, font height, logical size, DPR and elapsed milliseconds. Run uses the full Qt loader with its custom plugin paths cleared. A missing promoted widget plugin can prevent launch.

## Distribution and licensing

Separate Linux x86-64 builds were tested on Debian 13 (glibc 2.41, Qt 6.8.2) and Arch Linux (glibc 2.44, Qt 6.12.1), each on X11 via Xvfb. Arch was also tested on native Wayland (headless KWin 6.8, no XWayland), with source and published apps. Require compatible system Qt libraries, a Wayland or xcb platform plugin, fonts and display access. Debian runtime packages include libqt6core6t64, libqt6gui6, libqt6widgets6, libqt6uitools6 and qt6-qpa-plugins, plus transitive dependencies. Arch uses qt6-base and qt6-tools. Check the actual binary with ldd. Do not assume a build made against newer Qt/glibc will run on the older distribution. Qt picks the backend: native Wayland when the Wayland plugin is installed (part of qt6-base on Arch, the separate qt6-wayland package on Debian), otherwise X11/XWayland. `QT_QPA_PLATFORM` overrides it. `qtf doctor` reports the backend in use and warns when a Wayland session falls back to X11. Wayland compositors ignore the form's x/y position and decide placement.

Publication compiles a minified Bun backend with the runtime embedded. It copies the native host, Main.ui, Main.events.json and notices. No source maps, TypeScript files or separately installed Bun are required. Executable string inspection exposed Main.pushButton1_Click and bundled JavaScript. Assume application logic is recoverable. Keep credentials out of distributions.

The launcher dynamically links system Qt. Choose and comply with the applicable commercial or open-source licenses for the actual modules and deployment. Verify replacement, source, notice and relinking obligations before redistribution. The development package includes the pinned Bun notice and GPL/LGPL texts, with third-party information including JavaScriptCore. The VSIX carries TypeScript, Saxes and xmlchars notices. The repository includes the [GNU GPL v3](../LICENSE). No public release has been made.

## Primary references

- [Designer XML](https://doc.qt.io/qt-6/designer-ui-file-format.html), [QUiLoader](https://doc.qt.io/qt-6/quiloader.html), [QProcess](https://doc.qt.io/qt-6/qprocess.html), [QWidget rendering](https://doc.qt.io/qt-6/qwidget.html#render)
- [Custom editors](https://code.visualstudio.com/api/extension-guides/custom-editors), [webviews](https://code.visualstudio.com/api/extension-guides/webview), [workspace trust](https://code.visualstudio.com/api/extension-guides/workspace-trust), [extension testing](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
- [JSON-RPC 2.0](https://www.jsonrpc.org/specification), [Bun standalone builds](https://bun.com/docs/bundler/executables), [Qt deployment](https://doc.qt.io/qt-6/deployment.html), [Qt licensing](https://www.qt.io/licensing/)

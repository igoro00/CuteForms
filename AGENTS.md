# AGENTS.md — CuteForms

> Repository-wide instructions for autonomous coding agents. This document defines the product, architecture, delivery stages, work allocation, and acceptance criteria. Treat requirements marked MUST as binding. Treat suggested libraries and implementation details as defaults that may be changed with a documented reason. The repository owner does not want to participate in day-to-day engineering.

## 1. Mission

Build a small, fast, language-agnostic desktop Rapid Application Development (RAD) toolkit based on **Qt 6 Widgets**. The intended experience is classic WinForms/Delphi: drag controls onto a form, edit properties, double-click a control to generate or navigate to a typed event handler, write the business logic, run, and publish a standalone desktop application.

The primary use case is wrapping existing scripts, command-line utilities, API clients, file converters, and internal tools in a functional GUI. Optimize for time-to-first-working-tool, not visual sophistication or architectural novelty.

The first supported application language is TypeScript running on **unmodified upstream Bun**. The project must not be fundamentally coupled to Bun or TypeScript at runtime. Future backends may include Python, C#/.NET, Rust, C, or other languages. Do not implement those production backends in the PoC.

`CuteForms` and `qtf` are working names only. Check availability and Qt trademark requirements before a public release; do not imply affiliation with The Qt Company.

## 2. Product requirements and priorities

### Non-negotiable requirements

- Native **Qt Widgets** in published applications; no Electron, Chromium, browser, WebView, or HTML-based application UI.
- Visual designer integrated into desktop VS Code as a custom editor. Double-click-to-handler is the defining product feature, not a stretch goal.
- No hand-written UI definitions, HTML, CSS, JSX, XAML, or manual event registration required for normal application development.
- Standard Qt Designer `.ui` XML is the single source of truth for the visual form. Users must be able to open and refine it in the official Qt Designer without conversion.
- A separate, versioned, language-neutral event binding format.
- Standalone CLI; every essential nonvisual operation must work without VS Code.
- Shared TypeScript tooling core used by both the CLI and VS Code extension; do not duplicate parsing, code generation, validation, or build orchestration.
- Native host and application backend run in separate processes, using a documented, versioned, language-neutral protocol.
- Bun backend must run on upstream Bun, not Node.js, Qode, a Node fork, or a patched Bun runtime. The VS Code extension host itself may use Node APIs; this is not the application runtime.
- Published application runs without a separately installed Bun runtime. Document the required system libraries and platform baseline; bundle redistributable dependencies as appropriate.
- Linux x64 first (PoC). Linux x64 and Windows x64 for MVP. macOS ARM64 after MVP; macOS x64 optional later.
- No architectural dependency that fundamentally prevents a future macOS port.
- Offline/local-first operation. No mandatory server, database, Docker service, cloud account, or telemetry.

### Product success metric

After prerequisites are installed, target less than 60 seconds from creating a project to running the first working button callback. Measure this end-to-end using the actual designer and extension, not a hand-authored fixture. Record the observed time; do not claim the target was reached without evidence.

### Scope control

Prefer boring, small, testable implementations. Do not build a complete Qt binding, custom graphics engine, IDE, compiler, low-code backend, plugin marketplace, or generic UI framework. Do not fork Qt or Bun. Do not add a second production language, Windows support, or macOS support before the Linux PoC is accepted. Do not chase perfect Qt Designer parity. A conservative subset is intentional.

## 3. Architecture

```text
 Official Qt Designer     VS Code custom editor       CLI (qtf)
          |                       |                      |
          |                       +----------+-----------+
          |                                  |
          |                         Shared tooling core
          |                   XML editing / validation / codegen
          |                       build / language adapters
          |                                  |
          +----------- Project files --------+
                     .ui + .events.json + manifest
                                     |
                         Native Qt Widgets host (C++)
                        QUiLoader / signals / dialogs
                                     |
                         Versioned JSON-RPC over IPC
                                     |
                            Application backend
                           Bun / TypeScript (PoC)
                       Python / .NET / Rust / C (future)
```

Separate responsibilities:

1. **Native host:** loads standard `.ui` documents, owns the Qt GUI thread and widget lifetimes, connects supported signals, exposes a bounded widget API and native dialogs, starts and supervises the application backend.
2. **Protocol:** language-neutral wire contract with schemas, examples, errors, transport framing, lifecycle and conformance tests.
3. **Tooling core:** project model, loss-conservative XML operations, binding validation, code generation, backend adapters, build/publish orchestration.
4. **VS Code extension:** custom text editor/webview, toolbox, selection overlays, drag/drop, property and event inspector, navigation to handlers, project commands and diagnostics. Uses the shared core.
5. **CLI:** Bun-based executable exposing the same nonvisual operations as the extension, plus machine-readable output.
6. **Bun adapter/SDK:** idiomatic typed asynchronous API, callback dispatch, project template, code generation, launch and standalone packaging using upstream Bun.

Do not create abstractions for imaginary runtimes. Define the protocol and one minimal tooling adapter interface, implement Bun, and prove language neutrality with a small independent client.

## 4. Repository layout

```text
native/
  CMakeLists.txt
  host/
  renderer/
  introspection/       # only if justified; not a PoC dependency
protocol/
  specification.md
  schema/
  fixtures/
packages/
  core/
  ui-xml/
  designer/
  cli/
  vscode-extension/
backends/
  bun/
    sdk/
    codegen/
    adapter/
    templates/
examples/
  hello-world/
  json-converter/
  cli-wrapper/
tests/
  protocol/
  qt-roundtrip/
  integration/
  e2e/
docs/
  architecture.md
  decisions/
  quickstart.md
  status.md
.github/workflows/
AGENTS.md
README.md
package.json
bun.lock
```

Use a Bun workspace monorepo for TypeScript tooling. Native code uses CMake and standard C++20 with Qt 6 Core, Gui, Widgets and UiTools. Pin the tested Qt minor version, Bun version, VS Code minimum version and dependencies after the feasibility spike. Avoid Linux-specific APIs in shared runtime code.

Suggested tooling: TypeScript strict mode, VS Code CustomTextEditorProvider, React for the designer webview (implementation detail only), DOM overlay for editing, Moveable or a small equivalent for manipulation, a loss-conservative XML parser/editor, TypeScript compiler API or ts-morph for handler edits, Bun test and Playwright for suitable webview tests, Qt Test/CTest for native tests. Choose dependencies based on actual spike results, maintenance, licensing and complexity. Do not add a dependency merely because it appears in this document.

## 5. Project file format

Example user project:

```text
MyTool/
  cuteforms.json
  forms/
    Main.ui
    Main.events.json
  src/
    main.ts
    Main.ts
    generated/
      Main.generated.ts
  resources/
  package.json
  .gitignore
```

### 5.1 `cuteforms.json`

```json
{
  "schemaVersion": 1,
  "name": "MyTool",
  "version": "0.1.0",
  "backend": "bun",
  "entrypoint": "src/main.ts",
  "startupForm": "Main",
  "forms": {
    "Main": {
      "ui": "forms/Main.ui",
      "events": "forms/Main.events.json"
    }
  }
}
```

Define a versioned JSON Schema. Resolve paths relative to the project root. Validate names, duplicate form IDs, invalid references, unsupported schema versions and path escapes before running or building. Use safe argument vectors for process invocation, not shell interpolation. The manifest must not assume a TypeScript entrypoint for every future backend.

### 5.2 `Main.ui`

Use the official Qt Designer XML format, e.g.:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<ui version="4.0">
  <class>Main</class>
  <widget class="QWidget" name="Main">
    <property name="geometry">
      <rect><x>0</x><y>0</y><width>640</width><height>480</height></rect>
    </property>
    <widget class="QPushButton" name="btnRun">
      <property name="geometry">
        <rect><x>20</x><y>20</y><width>120</width><height>32</height></rect>
      </property>
      <property name="text"><string>Run</string></property>
    </widget>
  </widget>
  <resources/>
  <connections/>
</ui>
```

Do not insert nonstandard XML tags or proprietary event binding elements into this document. Do not replace Qt's native `<connections>`: preserve them and let Qt handle valid native connections.

### 5.3 `Main.events.json`

```json
{
  "schemaVersion": 1,
  "form": "Main.ui",
  "bindings": [
    {
      "widget": "btnRun",
      "signal": "clicked(bool)",
      "handler": "Main.btnRun_Click"
    }
  ]
}
```

`handler` is an opaque logical ID understood by the backend, not a C++ slot or a hard-coded TypeScript function pointer. The Bun adapter maps this ID to an exported function through a generated registry. Signal names use complete normalized Qt signatures, including argument types, not only names. The CLI may accept a shorthand only if it resolves unambiguously.

Use unique Qt `objectName` values within each form in the PoC. Reject duplicates for addressable widgets. Renaming inside our designer updates event bindings and regenerated types but must not silently rewrite user business logic. Keep existing handler IDs stable. External renames/deletions must yield explicit orphan-binding diagnostics and a repair path; never silently guess or discard a binding. Stable UUIDs via standard dynamic properties may be evaluated later, not required now.

Treat user-authored files as authoritative. Generated files may be recreated deterministically, must be marked generated, and must never contain user-written handler bodies. Run generation twice in tests to prove idempotency.

## 6. Qt Designer compatibility and XML editing

**Read broadly, edit conservatively.**

The designer must preserve valid XML nodes, properties, attributes, comments, layouts, resources, custom-widget declarations, stylesheets, tab order, native connections and other features it does not understand. Do not implement `XML -> lossy simplified JSON -> regenerated XML`.

Maintain a full document tree and perform targeted edits; prefer source-range/text edits where feasible. Preserve semantic content of untouched elements and minimize unrelated formatting churn. Never silently flatten a layout or discard an unsupported property. If a change cannot safely be represented, disable the operation and explain that it can be performed in Qt Designer. Invalid or externally changed documents must not be overwritten with stale state.

Round-trip fixtures MUST cover forms created or saved by official Qt Designer with nested layouts, custom widgets, resource references, non-ASCII text, native connections and unsupported properties. Test edit/save/reload and compare untouched XML semantically; use byte-preservation checks for regions where the implementation promises minimal edits. Verify actual official Designer interoperability on a suitable GUI environment; schema validation alone is insufficient.

Designer capability progression:

| Feature | Linux PoC | MVP | Later |
|---|---|---|---|
| Absolute positioning | Edit | Edit | Edit |
| Drag/drop, selection, resize | Edit | Edit | Edit |
| Properties and default events | Basic | Expanded | Expanded |
| Horizontal/vertical/grid layouts | Preserve | Basic editing | Advanced |
| Nested containers and tabs | Preserve | Basic editing | Advanced |
| Stylesheets, resources | Preserve | Preview/basic support | Advanced |
| Menus, toolbars, custom widgets | Preserve | Preserve/diagnose | Selective editing |
| Native signal/slot connections | Preserve | Preserve | Optional editing |

Preservation does not promise that arbitrary custom widgets will render or run without their required Qt plugins and resources. Clearly distinguish supported editing, preview, and runtime capabilities.

## 7. VS Code designer

Use `CustomTextEditorProvider` or equivalent supported public VS Code API for standard `.ui` documents. Keep the text document as the source of truth; use WorkspaceEdit/document versions and VS Code save/undo infrastructure rather than maintaining an unrelated private file store. Support reopening a form in the ordinary text editor and reloading external Qt Designer edits. Avoid OS-specific native-window embedding hacks.

Required PoC interactions:

- Create a project and form from VS Code.
- Toolbox with five widgets: `QPushButton`, `QLineEdit`, `QTextEdit`, `QLabel`, `QCheckBox`.
- Place, select, move, resize and delete widgets on a form canvas.
- Inspect and edit basic properties: objectName, text (where applicable), geometry, enabled, visible, checked (where applicable).
- Persist changes to valid Qt XML and support save/reopen and document undo/redo for basic geometry/property edits.
- Double-click a supported widget to generate or navigate to its default event handler; expose an Events inspector for supported signals.
- Run a genuine Qt application using a command/keybinding (target F5 or a dedicated run command; do not imply a full debugger is present).
- Show actionable diagnostics for invalid XML and orphan bindings.

### 7.1 Native preview spike

Preferred design: a separate Qt preview helper loads the form and renders it to an image using `QWidget::render()` or an equivalent supported API. Return image data, logical dimensions, device-pixel ratio and widget bounds/parent information. The webview displays the image with a DOM selection overlay. During drag/resize, update the overlay cheaply and request a fresh Qt render after commit. Debounce/coalesce rendering; discard stale results by document version. Preview never executes user application code.

Use built-in trusted widgets only in the preview process. No automatic loading of workspace-supplied native plugins or arbitrary executable code. Placeholder/diagnostic behavior is acceptable for unsupported widgets; isolate preview crashes from VS Code.

Spike must evaluate font metrics, DPI, nested geometry, hidden widgets, rendering latency and offscreen behavior. If native screenshots are impractical for the PoC, use a small DOM approximation for the five supported widgets, with a separate real Qt preview command. Do not introduce a browser runtime into published apps. Record the fallback decision and preserve the ability to replace the preview implementation later.

### 7.2 Double-click callback workflow (P0)

1. Resolve the selected widget's `objectName` and supported default signal (e.g. `QPushButton` -> `clicked(bool)`).
2. Read existing event bindings. If one exists, resolve the corresponding handler location via the backend adapter.
3. If missing, invoke `ensureHandler` in the shared core and Bun adapter. Generate a typed function skeleton in the correct user file, using syntax-aware editing and collision detection.
4. Persist the binding and regenerate the type/dispatch registry. Avoid leaving half-written changes; preflight all edits, report failure and provide a recoverable state. For dirty VS Code documents, use IDE-aware edits, not blind disk writes.
5. Open the source file and put the cursor inside the handler body.
6. Repeat double-click: navigate to the existing handler without changing its code or adding duplicates.

A manually deleted or renamed handler must produce a repairable diagnostic. Never overwrite, truncate, autoformat wholesale, or duplicate existing user-written handlers. Do not rename their bodies when a widget name changes. Test name collisions, dirty buffers, repeated invocation, user edits, and stale document versions.

## 8. Native host and language-neutral protocol

### 8.1 Native host

Implement in C++20 using Qt 6 Widgets and UiTools. Use `QUiLoader` for real forms. Run all widget operations on the GUI thread. Use QProcess or another documented cross-platform Qt mechanism to start and supervise the backend. No Bun/Node-specific logic in the host, no embedded JS engine, no FFI bindings, no polling hacks to combine two event loops.

Implement a small allowlisted widget API. Qt meta-object introspection can help enumerate/read/write supported properties; it does not magically solve arbitrary signal argument marshalling or arbitrary method invocation. Use explicit adapters for supported signals and operations. Reject unknown or incompatible operations with structured errors.

In the PoC, support one root QWidget form instance and simple built-in controls. Use explicit form instance IDs on the wire so multiple forms/instances can be added later. Add native file/message dialogs in the PoC if needed for the sample utility; expand in MVP.

Handle shutdown, child exit, handshake timeout, malformed messages, crashes and pending requests. Do not block the GUI thread waiting for the backend. A crashing backend should result in an actionable diagnostic and a cleanly terminated application, not an orphan process or frozen GUI.

### 8.2 Transport and lifecycle

Use bidirectional JSON-RPC 2.0 with a documented local transport. Initial transport candidate: newline-delimited UTF-8 JSON (NDJSON) over child-process pipes. Define exact framing, maximum message size, request ID uniqueness per sender, error codes, version negotiation, ordering, timeout policy, disconnect behavior and allowed payload types. Host and backend can both send requests and notifications.

Protocol streams must not be corrupted by ordinary application logging. If stdout is reserved for NDJSON in the PoC, redirect SDK-controlled logs to stderr before user code is loaded; document restrictions for libraries that write directly to stdout, test accidental output, and fail safely. Prefer a separate dedicated local IPC channel in MVP if ordinary logging cannot be made transparent. Do not expose a TCP service or require network access. Any replacement transport must work on Linux, Windows and macOS (e.g. a suitably secured Qt local socket/named pipe solution). Never silently rely on POSIX-only inherited file descriptors.

Lifecycle: launch backend -> negotiate protocol version/capabilities -> register ready state -> load/show startup form -> dispatch events -> close forms/shutdown -> reap child. Specify exact initiation direction and request shapes in `protocol/specification.md` before parallel implementation. Events must not arrive before callback registration is ready.

### 8.3 Minimum protocol surface

| Method | Direction | Purpose |
|---|---|---|
| `initialize` | Backend/host as specified | Version/capability handshake |
| `form.open` | Backend -> host | Open form (one startup form in PoC) |
| `form.close` | Backend -> host | Close form |
| `widget.get` | Backend -> host | Read supported property |
| `widget.set` | Backend -> host | Write supported property |
| `event.dispatch` | Host -> backend | Dispatch event to registered logical handler |
| `dialog.openFile` | Backend -> host | Native file picker |
| `dialog.message` | Backend -> host | Native message dialog |
| `app.quit` | Backend -> host | Request clean shutdown |

Reserve `widget.batch`, `widget.invoke`, `dialog.saveFile` and richer form APIs for MVP unless necessary. Do not expose a generic arbitrary QObject invocation mechanism without an explicit allowlist.

Example event notification:

```json
{"jsonrpc":"2.0","method":"event.dispatch","params":{"formId":"main-1","widget":"btnRun","signal":"clicked(bool)","handler":"Main.btnRun_Click","args":[false]}}
```

Example property request:

```json
{"jsonrpc":"2.0","id":42,"method":"widget.set","params":{"formId":"main-1","widget":"txtOutput","property":"text","value":"Done!"}}
```

Example successful response:

```json
{"jsonrpc":"2.0","id":42,"result":null}
```

Specify JSON representations for strings, bools, numbers, enums, lists and geometry where supported; reject unsupported Qt types. No C++ pointers, JS-specific serialization, or process-dependent object handles on the wire. Define whether callbacks execute sequentially or concurrently and how failures are reported. Do not let a long callback block native UI event processing; test that the backend can receive RPC responses while handling an event. Avoid silently assuming synchronous widget access across processes.

Write independent protocol fixtures and a minimal Python standard-library or similarly independent client that can handshake, receive an event and set a widget property. It is a conformance test, not a production Python backend.

## 9. Bun SDK, code generation and backend adapters

User-facing example (illustrative API; freeze exact names in the spike):

```ts
import { form } from "./generated/Main.generated";

export async function btnRun_Click(checked: boolean): Promise<void> {
  const path = await form.input.getText();
  const data = await Bun.file(path).json();
  await form.output.setText(JSON.stringify(data, null, 2));
}
```

The user should not need to register signals, create windows, manage IPC or understand Qt's C++ API. The generated registry binds logical handler IDs to exported functions. Provide typed async methods for current remote state, using the same API conventions for supported widgets. Avoid synchronous proxy properties until their consistency model can be specified and tested. Callbacks support promises, error propagation, access to `Bun.file`, `Bun.spawn`, `fetch`, and ordinary compatible packages.

A widget metadata registry supplies supported classes, property types/defaults, default event, supported signal signatures and argument shapes, and default geometry. Use it for toolbox, inspector, validation, generated types and runtime allowlist consistency. Start with a small explicit registry; optionally use a native introspection utility to extract verifiable metadata later. No full automatic Qt binding generation.

Tooling adapter contract (illustrative, keep small):

```ts
interface LanguageAdapter {
  id: string;
  displayName: string;
  detectToolchain(): Promise<ToolchainStatus>;
  createProject(options: ProjectOptions): Promise<void>;
  generateTypes(project: Project): Promise<GeneratedFile[]>;
  ensureHandler(request: HandlerRequest): Promise<HandlerLocation>;
  build(project: Project, options: BuildOptions): Promise<BuildResult>;
  getLaunchCommand(project: Project): Promise<LaunchCommand>;
}

interface HandlerLocation {
  file: string;
  line: number;
  column: number;
  created: boolean;
}
```

Define line/column base explicitly in the shared contract. Prefer zero-based UTF-16 positions for direct VS Code interop, with documented CLI output. Separate tooling adapter from runtime SDK. Only Bun is implemented in PoC; future adapters can provide their own project scaffolding, handler syntax, compilation and packaging. External adapter executables/plugin discovery can be deferred.

Shared core must not rely on `Bun.file`, `Bun.spawn` or `vscode.workspace` directly. Use standard portable APIs and small injected filesystem/process/document interfaces where necessary. Test the core in Bun and the actual VS Code extension host, not just one environment.

## 10. CLI

Use `qtf` as a working command name. Commands must reuse shared tooling APIs. Do not make the designer the only way to create a project, validate bindings or build an application.

| Command | Scope |
|---|---|
| `qtf init MyTool --lang bun` | PoC: scaffold a project |
| `qtf doctor` | PoC: detect Bun, host, Qt/toolchain requirements |
| `qtf validate` | PoC: validate manifest/UI/bindings/handlers |
| `qtf generate` | PoC: regenerate typed SDK/dispatch registry |
| `qtf handler ensure Main btnRun clicked --json` | PoC: create/navigate binding and handler |
| `qtf preview Main` | PoC: open native preview |
| `qtf run` | PoC: launch host and upstream Bun backend |
| `qtf build` | PoC: build host/backend as appropriate |
| `qtf publish --target linux-x64` | PoC: produce standalone directory |
| `qtf form add Settings` | MVP: scaffold another form |
| `qtf backends list` | MVP: list installed/built-in adapters |

Support deterministic exit codes, useful human diagnostics and `--json` for commands consumed by automation. In JSON mode stdout contains machine-readable output only; diagnostics go to stderr. Do not require an interactive prompt for a fully specified command. Document install and invocation of the CLI itself (e.g. workspace command during development, executable or package for distribution).

Example headless workflow:

```sh
qtf init MyTool --lang bun
cd MyTool
# Edit forms/Main.ui with official Qt Designer or an automated XML editor.
qtf validate
qtf handler ensure Main btnRun clicked --json
qtf generate
qtf run
qtf publish --target linux-x64
```

The template or prior visual edit must actually provide `btnRun`. Do not claim a command works against an empty form without creating that control.

## 11. Build, publication and source protection

Use upstream Bun to bundle/compile the application backend. Initial candidate:

```sh
bun build src/main.ts --compile --minify --outfile dist/backend
```

Add `--bytecode` only after confirming support and inspecting the resulting artifacts with the pinned Bun version. Support release builds without source maps or original `.ts` files. Minification/obfuscation and bytecode are reverse-engineering deterrents, not a guarantee of source confidentiality. Bun standalone executables may embed source/bundled JS; inspect artifacts and document findings. Do not market Bun compilation as native AOT compilation. Never embed credentials or long-lived secrets in client applications.

Suggested PoC distribution:

```text
MyTool/
  MyTool                 # native Qt host launcher
  runtime/backend        # compiled Bun application
  resources/Main.ui
  resources/Main.events.json
  lib/                   # redistributable Qt libraries, as appropriate
  plugins/platforms/     # required Qt platform plugins
  licenses/
```

Runtime must resolve bundled assets relative to executable/application paths, not the current working directory. Test launching from a different directory and a path with spaces. Ensure child process cleanup and exit propagation.

- Linux PoC: portable directory (tar.gz optional) tested on a clean compatible distro/container with a suitable GUI environment. Declare distro/glibc and display requirements. Do not promise universal Linux compatibility or a single self-contained binary.
- Linux MVP: reproducible tar.gz or AppImage if justified; document dependencies, X11/Wayland support actually tested.
- Windows MVP: portable ZIP with EXE, DLLs and plugins; evaluate `windeployqt`; use native CI/build and GUI smoke tests. Avoid installer complexity.
- macOS post-MVP: `.app` bundle, ARM64 first; evaluate `macdeployqt`, runtime paths, code signing/notarization and deployment target. No macOS implementation or CI required for PoC/MVP. Do not claim support until tested.

Keep standard C++ and Qt APIs for process management, file paths and GUI behavior. No XEmbed, direct X11 APIs, POSIX-only fork assumptions, unconditional bash, GCC-only language extensions, or hard-coded Unix paths in shared runtime code. Use platform-specific packaging adapters where necessary, not platform-dependent protocol semantics.

### Licensing and security

Framework license recommendation: MIT for original project code, subject to owner approval and dependency compatibility. Users choose their Qt licensing arrangement. Do not require users to publish their application source as a framework policy. This does not remove obligations under LGPL/GPL/commercial Qt licenses or other dependencies. Prefer appropriate LGPL-capable Qt modules and dynamic linking for redistributable open-source Qt builds; include applicable notices, license texts and required compliance information. Review exact module/build and distribution obligations before release. Do not claim dynamic linking alone guarantees compliance. Allow a user-provided Qt installation/toolchain, including a properly licensed commercial one.

Treat all workspace projects as potentially untrusted. Respect VS Code Workspace Trust; no automatic execution of user code, build commands, arbitrary adapters or native plugins on form open. Use strict webview CSP, safe text rendering, validated messages, no remote webview assets and secure process spawning. Disable XML external entities/DTD processing where applicable. Bound IPC message sizes and handle malformed input. Limit preview resources/plugins; do not claim the application backend is sandboxed. Running a trusted project intentionally grants its backend normal process permissions, including filesystem and subprocess access. Keep secrets out of logs, fixtures and artifacts.

## 12. Delivery stages and gates

These are rough planning budgets for agent execution, not measured throughput or deadlines. Do not consume the entire budget merely because it exists. Stop and report blockers rather than looping indefinitely.

### Stage 0 — feasibility spike (Linux only)

Timebox roughly 2–6 hours of active sessions as a planning target; budget ~100–300k tokens initially. Lead and native agent establish:

1. A standard `.ui` file loads in a real Qt 6 Widgets host via QUiLoader.
2. The host starts upstream Bun; clicking a real button dispatches a typed signal over IPC; Bun reads a file and changes a native widget.
3. A backend compiled with upstream Bun can be launched as a standalone child, with no system Bun required on the test environment.
4. Qt preview rendering and bounds extraction are viable or a documented DOM approximation fallback is selected.
5. Minimal VS Code custom editor opens `.ui`; double-click generates a stub and subsequent double-click navigates to it.
6. One native build works on Linux; dependencies and licensing assumptions are recorded.

Deliver actual commands, logs/screenshots or test results, a short architecture decision record, pinned toolchain candidates and an explicit pass/fail for each item. No broad implementation before the critical host/Bun/event path and custom-editor path are proven. If a proposed library fails, simplify or replace it. Do not fall back to Electron, Node or a Qt/Bun fork.

### Stage 1 — shared contracts

Lead freezes version-1 manifest/events schemas, XML edit API, widget registry, protocol semantics, adapter interface, fixture app and acceptance test contracts. Native, SDK, core and designer agents agree on interfaces and fixture messages before parallel work. Mark evolving contracts experimental; record breaking changes explicitly.

### Stage 2 — Linux PoC

Planning target: 2–4 calendar days, approximately 1–3 million total tokens including the spike, depending on agent capabilities, toolchain setup and feedback loops.

Scope: one form, five widgets, absolute positioning, basic inspector, callback generation/navigation, standard XML preservation, CLI, real Qt host, typed Bun SDK, minimal independent protocol client, basic standalone publication and an installable VSIX. No Windows/macOS ports and no production second backend.

### Stage 3 — usable Linux and Windows MVP

Only start after PoC acceptance. Planning target: 7–14 calendar days total and 5–15 million total tokens including PoC. Separate approval/budget before this stage if configured by the owner. Requires accessible native Windows runners and GUI testing infrastructure.

Expand designer with multi-selection, snapping, clipboard, layout editing (horizontal/vertical/grid), nested containers/tabs, broader properties/events, more robust undo/redo and external-edit handling. Add ComboBox, SpinBox, ProgressBar, ListWidget, TableWidget, GroupBox, native file dialogs and message boxes, plus CLI-wrapper-oriented helpers if justified. Support multiple forms/instances, improve async error handling, logging/IPC isolation, packaging, diagnostics, documentation and CI. Verify Windows parity with the Linux acceptance path, not just cross-compilation.

### Stage 4 — post-MVP

macOS ARM64 port first, with real native CI and signed/notarized distribution as appropriate. Consider macOS x64, additional production languages, advanced Qt designer features, external adapter discovery, optional code obfuscation, CLI argument-to-form wizard and full IDE debugging. None are required for initial release.

## 13. Autonomous agent orchestration

The lead agent is responsible for a coherent repository and acceptance gates, not just generating code. Use separate git worktrees/branches and small reviewable commits; do not have all agents modify the same files concurrently.

| Role | Owned area | Deliverables |
|---|---|---|
| A1 Lead/Architect | contracts, decisions, integration | schemas/protocol freeze, task graph, review, final acceptance evidence |
| A2 Native | `native/` | Qt host, QUiLoader, widget adapters, IPC, preview helper, native tests |
| A3 XML/Core | `packages/core`, `packages/ui-xml` | conservative XML edits, validation, project model, registry, round-trip fixtures |
| A4 Designer/IDE | `packages/designer`, `packages/vscode-extension` | custom editor, visual operations, inspector, double-click navigation, VSIX, IDE tests |
| A5 Bun/CLI | `backends/bun`, `packages/cli` | SDK, AST codegen, handler registry, CLI, build/publish adapter |
| A6 QA/Release | `tests/`, CI, packaging verification | independent client, integration/E2E, clean environment tests, reproducible artifact checks |

Start with fewer agents if the spike does not require full parallelism. A1 owns `protocol/` and schema interface decisions with review from A2/A3/A5. Assign ownership of shared files/lockfile explicitly; A1 resolves integration conflicts. A6 must test actual integrated artifacts rather than merely reviewing agent reports. Windows work starts only after PoC gate; macOS is not assigned yet.

### Rules for every task

- Before implementation: read AGENTS.md, relevant contracts and existing code; identify acceptance tests and files owned.
- Implement the smallest complete change. Add or update tests, run relevant checks and inspect results. Do not fabricate test output or substitute mocks for final integration verification.
- Report changed files, commands executed, results, unresolved risks and any contract changes. Do not mark a feature complete when a required test is skipped or infrastructure is absent.
- Update `docs/status.md` with completed milestones, blockers, remaining tasks and actual evidence. Keep `docs/decisions/` for significant deviations, not every trivial choice.
- Pin dependencies and commit lockfile changes intentionally. Avoid speculative refactors, additional platforms, unused abstractions or dependency churn.
- Do not overwrite user modifications, force-push shared branches, publish packages/releases externally, spend money, or access credentials without authorization. Local builds and tests are expected.
- Escalate only blockers requiring credentials, external permissions, spending, missing infrastructure or a genuine product-level decision. Make reversible engineering decisions autonomously and document them. If a blocker cannot be solved within the allotted stage, deliver working partial results with an explicit failure report.

## 14. Tests and CI

Set up one Linux CI path first. Separate fast unit checks from GUI/integration tests. Use a virtual display (such as Xvfb) when suitable, and document which checks require a real interactive GUI. A headless test is not a substitute for validating actual designer workflows.

Required test layers:

- **Unit:** manifest/events validation, XML edits and unsupported node preservation, widget metadata, naming collisions, idempotent handler generation, deterministic generated files, malformed paths/messages.
- **Native:** QUiLoader fixtures, signal/argument marshalling, allowlisted property reads/writes, GUI-thread handling, lifecycle and invalid requests.
- **Protocol:** cross-language conformance, partial/multiple frames, Unicode, malformed/oversize messages, IDs, errors, timeout, disconnection, log isolation, reentrant RPC during callback.
- **Designer webview:** toolbox, drag/drop, resize, inspector and double-click message flow (Playwright or equivalent).
- **VS Code integration:** install/run VSIX in actual VS Code test environment; open `.ui` custom editor; real document edits, save/reopen, double-click source navigation, existing handler preservation, external modification and command invocation. Use the supported VS Code integration harness plus GUI automation/manual recorded verification if needed; webview-only tests are insufficient.
- **Qt Designer round-trip:** open/save in official Designer, reopen/edit in VS Code, preserve unsupported XML, and load the result in native host. Include external rename/orphan binding diagnostics.
- **End-to-end:** create the sample utility, run actual native Qt with upstream Bun, interact with controls, verify a real filesystem/subprocess operation and GUI output, confirm close/shutdown, publish and launch artifact on a clean compatible Linux environment without separately installed Bun.

CI should run format/lint, typecheck, unit tests, CMake build/CTest, protocol and integration tests and package VSIX/native artifacts. Record environment/toolchain versions. For MVP add native Windows jobs and platform-specific smoke tests. Do not add macOS CI as a required gate until post-MVP.

## 15. PoC definition of done — mandatory acceptance checklist

All items must have evidence, or be explicitly reported as failing/blocked. The PoC is not complete simply because a Qt window opens.

- [ ] CLI scaffolds a Bun project without VS Code.
- [ ] Installable VSIX opens a standard `.ui` in an integrated VS Code designer.
- [ ] Create and position all five supported widgets by drag/drop; resize and edit basic properties.
- [ ] Double-click a button creates a typed TypeScript callback and navigates to its body.
- [ ] A subsequent double-click navigates to the same callback without modifying user code or creating duplicates.
- [ ] Designer saves/reopens the form with valid standard Qt XML; basic document undo/redo works.
- [ ] Official Qt Designer opens/saves the same form without conversion; external edits are reflected in VS Code.
- [ ] Editing in our designer preserves unsupported XML features; tested with representative Qt Designer fixtures.
- [ ] External widget rename/deletion produces an orphan-binding diagnostic instead of losing the handler.
- [ ] CLI validation and deterministic type/handler registry generation work without VS Code.
- [ ] Native Qt host loads the form through QUiLoader and displays real Qt Widgets, not HTML.
- [ ] Backend runs on upstream Bun and uses Bun-specific APIs successfully.
- [ ] A real UI callback reads a file or launches a subprocess and updates a native control; the GUI remains responsive for asynchronous work.
- [ ] An independent minimal non-Bun client passes the documented protocol conformance path.
- [ ] Published Linux application runs in a clean compatible environment without separately installed Bun; dependency requirements are documented.
- [ ] Malformed IPC, backend termination and normal window closure are handled without hanging or orphaning processes.
- [ ] No mandatory Linux-only APIs in shared architecture that block a future Windows/macOS port.
- [ ] No execution of untrusted project code during preview; workspace trust and basic security controls are verified.
- [ ] Five-minute quickstart, protocol spec, architecture decisions, limitations, licensing notes and actual test results are included.

Acceptance demo: from an empty project created using the CLI or project wizard, drag a line edit, button and output control onto the form, set names/properties, double-click the button, write a short Bun file-reading or JSON-conversion callback, run the real Qt window, verify output, refine the form using official Qt Designer, reopen in VS Code, run again, publish and launch the artifact. Do not hand-author the demo form or bypass the callback generator for the primary acceptance path. Keep a separate committed fixture for repeatable automated tests.

## 16. Required final delivery

Lead must provide:

- Working repository with reproducible setup/build/test instructions and pinned toolchain versions.
- Installable VSIX and CLI invocation/install instructions.
- Linux native host and example standalone application artifact (or reproducible artifact build and explicit infrastructure blocker).
- `README.md` and `docs/quickstart.md`: create -> design -> double-click -> run -> publish.
- `protocol/specification.md`, schemas and protocol fixtures sufficient for an independent language implementation.
- Architecture decisions and documented limitations, including Qt compatibility subset, tested OS scope, packaging dependencies, source-protection limitations and licensing obligations.
- Actual test/CI results, pass/fail checklist, observed time-to-first-callback, remaining issues and proposed next-stage tasks.

Do not claim Windows/macOS support, full Qt Designer compatibility, native AOT source protection, or completed testing unless demonstrated. Do not silently relax the owner requirements to satisfy a deadline.

## 17. Reference documentation to verify during the spike

Use primary documentation and pin the version relevant to the installed toolchain. These references are starting points, not proof that the proposed combination works.

- Qt UI XML format: https://doc.qt.io/qt-6/designer-ui-file-format.html
- QUiLoader: https://doc.qt.io/qt-6/quiloader.html
- QWidget rendering: https://doc.qt.io/qt-6/qwidget.html#render
- QMetaObject: https://doc.qt.io/qt-6/qmetaobject.html
- QProcess: https://doc.qt.io/qt-6/qprocess.html
- Qt deployment: https://doc.qt.io/qt-6/deployment.html
- Qt licensing: https://www.qt.io/licensing/
- VS Code custom editors: https://code.visualstudio.com/api/extension-guides/custom-editors
- VS Code webviews: https://code.visualstudio.com/api/extension-guides/webview
- VS Code Workspace Trust: https://code.visualstudio.com/api/extension-guides/workspace-trust
- VS Code extension testing: https://code.visualstudio.com/api/working-with-extensions/testing-extension
- JSON-RPC 2.0: https://www.jsonrpc.org/specification
- Bun executables: https://bun.com/docs/bundler/executables

## 18. First action for the lead agent

Read this file, inspect the repository and available toolchains. If starting from an empty repository, initialize the minimal workspace and `docs/status.md`. Break Stage 0 into small tasks with explicit test evidence and parallelize only independent work. Establish the actual Qt/Bun/VS Code feasibility before locking implementation choices. After the spike, publish the decision record and contracts, then assign Stage 2 worktrees. Keep the owner out of routine decisions.

The measure of success is a developer using the actual designer to create a working native desktop tool with almost no UI-related code. Everything else exists to support that workflow.

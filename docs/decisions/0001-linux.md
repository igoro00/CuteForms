# Linux feasibility decision

Use Debian 13 amd64, GCC 14.2, CMake 3.31.6, Qt 6.8.2 (dynamic Widgets, UiTools), upstream Bun 1.3.5, TypeScript 5.9.3 and desktop VS Code 1.100.3 (minimum 1.100). Keep wire v1 experimental. Freeze the project and adapter boundaries in [contracts](../contracts.md). No runtime browser or embedded JS engine. No future-platform code.

Stage 0 observations on Xvfb:

1. PASS. CMake/Ninja built qtf-host and QUiLoader loaded protocol/fixtures/Main.ui.
2. PASS. A real xdotool click yielded clicked(bool) with [false]. Bun.file read message.txt, widget.set followed by widget.get returned “Bun ✓”, app.quit replied null and the process exited successfully.
3. PASS. Repeated with bun build --compile --minify spike.ts and PATH excluding Bun. An initial sandbox build returned success but produced a zero-filled header. A regular unsandboxed build produced a working ELF. This spike alone does not establish clean distribution.
4. PASS. qtf-preview --render - with native/tests/Form.ui at QT_SCALE_FACTOR 1, 1.5 and 2 offscreen yielded 540 × 300 logical, font height 14, hidden status, run at (20,22) under group. Observed 63/40/53 ms including startup and PNG. Keep the editor overlay DOM-based for low latency and partial editing around unsupported features. The independent native preview rejects layouts/custom classes and intentionally ignores rich content. It constructs known controls directly to avoid executing plugins or loading workspace assets.
5. PASS for the minimal spike. VS Code 1.100.3 extension test host opened Main.ui. Two Playwright double clicks generated one typed exported function and reached line 2 column 3. The shipping integration is tested separately.
6. PASS. Native compilation and execution used Debian Qt packages. Require a compatible installed Qt at runtime. Review Qt module licenses and Bun redistribution before release. No framework license granted by this decision.

For the wire spike run from protocol/fixtures with a display:
```sh
../../build/qtf-host Main.ui Main.events.json bun spike.ts
bun build --compile --minify spike.ts --outfile ../../build/spike
../../build/qtf-host Main.ui Main.events.json ../../build/spike
```
Click Run once per invocation and inspect stderr. This fixed trace is a test peer only.

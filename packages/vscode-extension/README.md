# CuteForms

Open a local trusted folder containing a CuteForms project, then open forms/Main.ui with **CuteForms Designer**. The toolbox supports drag and drop and click to add. Double-click to create or open an `override` handler in the `Main` class. Use `@events.control.signal` on any method to give a handler your own name. Save any other edited project files before generating callbacks, renaming controls or running. Basic property and geometry edits support undo.

When renaming a control, choose **Update References** to update `this.control` and `@events.control` references in src/Main.ts. The handler keeps its original name. **Run** skips broken events and reports them. Use **Reconnect…** for an external rename, **Recreate empty callback** for a missing function or **Disconnect event** to remove a binding without deleting code. Resolve all events before publishing.

Click empty canvas space or the caption to edit the window title, size and size limits. Drag the blue handles to resize. Absolute controls stay at their original coordinates.

Use **CuteForms: Create Project** to create a blank project in a new directory. Open that folder for **CuteForms: Run** (Ctrl+Alt+F5) and **CuteForms: Preview**. This Linux x64 VSIX includes `qtf`, the Qt host and preview helper. You need upstream Bun on PATH and compatible system Qt 6 libraries (Core, Gui, Widgets, UiTools and a platform plugin). An absolute `QTF_CLI` path optionally overrides the bundled CLI. Run grants the backend normal process permissions.

The editor shows approximate controls. Native Preview displays supported built-in widgets. Use Qt Designer for layouts and unsupported widgets.

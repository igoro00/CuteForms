# CuteForms

Open a local trusted folder containing a CuteForms project, then open forms/Main.ui with **CuteForms Designer**. The toolbox supports drag and drop and click to add. Double-click to create or open a callback. Save any other edited project files before generating callbacks, renaming controls or running. Basic property and geometry edits support undo.

When renaming a control, choose **Update References** to update direct form accesses in src/Main.ts. The handler keeps its original name. **Run** skips broken events and reports them. Use **Reconnect…** for an external rename, **Recreate empty callback** for a missing function or **Disconnect event** to remove a binding without deleting code. Resolve all events before publishing.

Use **CuteForms: Create Project** to create a blank project in a new directory. **CuteForms: Run** (Ctrl+Alt+F5) and **CuteForms: Preview** require the Linux CLI on PATH or an absolute QTF_CLI environment variable pointing to the executable qtf. Set it before launching VS Code. Run grants the backend normal process permissions.

The editor shows approximate controls. Native Preview displays supported built-in widgets. Use Qt Designer for layouts and unsupported widgets.

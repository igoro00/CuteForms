# QtForms

Open a local trusted folder containing a QtForms project, then open forms/Main.ui with **QtForms Designer**. The toolbox supports drag and drop and click to add. Double-click to create or open a callback. Save any other edited project files before generating callbacks, renaming controls or running. Basic property and geometry edits support undo. Renaming a bound widget updates project files together on disk. Repair stale bindings in Main.events.json before generating or launching.

Use **QtForms: Create Project** to create a blank project in a new directory. **QtForms: Run** (Ctrl+Alt+F5) and **QtForms: Preview** require the Linux CLI on PATH or an absolute QTF_CLI environment variable pointing to the executable qtf. Set it before launching VS Code. Run grants the backend normal process permissions.

The editor shows approximate controls. Native Preview displays supported built-in widgets. Use Qt Designer for layouts and unsupported widgets.

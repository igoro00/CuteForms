# From an empty form to a file reader

Start after [setup](../README.md). Work in a local folder you trust. Save your changes before generating callbacks, running, or editing with another tool.

## 1. Create a blank project

```sh
qtf init Reader --lang bun --empty
cd Reader
printf 'Hello from Bun!\n' >input.txt
code .
```

Alternatively use **CuteForms: Create Project** in a trusted VS Code window. Choose a parent folder and project name. Open the resulting project folder for running tasks and create `input.txt` there. The Linux VSIX includes the tools for Preview and Run; the shell commands in this guide use the standalone CLI.

## 2. Design

Open **forms/Main.ui**. If VS Code shows XML, use **Reopen Editor With → CuteForms Designer**. Drag a LineEdit, PushButton and TextEdit from the toolbox onto separate rows. Change their objectName fields to `input`, `readFile` and `output` respectively. Press Enter after each edit. Set the button text to **Read file**. Drag the lower-right handle to resize the output. Positions and sizes snap to the 10 px grid; hold Alt while dragging for pixel precision. Ctrl+click or drag a rectangle on empty space to select several controls, then drag, use the arrow keys (Alt for 1 px), Delete, Ctrl+C/X/V or Ctrl+D (duplicate). Copies get new names and no events. **Layouts:** with nothing selected (the form), a GroupBox or a TabWidget selected, use **Layout → Vertical / Horizontal / Grid** to let Qt arrange the controls by their current order and positions; they then resize with the window. Controls dropped into a laid-out container join the layout; **Move up / Move down** change the order; **Break** returns them to where they were. Nested layouts and spacers made in Qt Designer are preserved but edited there. Click a tab in a TabWidget to show its page and drop controls onto it; edit `tabs` (one title per line) to add, rename or remove empty pages. Drop controls into a GroupBox to group them; drag them out again onto the form. Their positions are relative to the box. Code reaches them directly, e.g. `this.checkBox1`, and `this.groupBox1.setText(...)` changes the box title. Save.

The designer updates `src/generated/Main.generated.ts` from the open form as you edit. For example, drop a Label and `await this.label1.setText("Ready")` is available inside the form class immediately. You don't need to save or create a callback for the label.

Click the empty form or its caption to edit **Window** properties. Set `windowTitle`, `width`, `height` and optional minimum/maximum dimensions. Drag the blue handles at the right, bottom or corner to resize. New limits adjust the starting size if needed. Controls keep their absolute positions. Use **Preview** to check the native window.

## 3. Double-click and run

Double-click the button. The editor adds `override async readFile_Click(checked: boolean)` to the `Main` class in **src/Main.ts** and puts the cursor inside its body. Insert these lines there.

```ts
const path = await this.input.getText();
const text = await Bun.file(path).text();
await this.output.setText(text);
```

Controls, `this.dialog` and `this.quit()` come from the generated `MainForm` base class. Keep application state in ordinary class fields.

Save. Run **CuteForms: Run** from the command palette or use Ctrl+Alt+F5 in the form. Enter `input.txt` in the native window and click **Read file**. The output shows the file contents. A second double-click in the designer reopens the same function and refreshes missing or outdated files in `src/generated`, including after a fresh checkout. The [Reader example](../examples/Reader/src/Main.ts) also handles cancellation and errors.

### Choose your own method name

Replace the `override` with a typed decorator. The binding stays the same, so `Main.events.json` needs no edit.

```ts
import { MainForm, events } from "./generated/Main.generated";

export default class Main extends MainForm {
  @events.readFile.clicked
  async loadDocument(checked: boolean) {
    await this.output.setText(await Bun.file(await this.input.getText()).text());
  }
}
```

TypeScript checks the control, the signal and the parameter types. Keep one handler per event: an override and a decorator for the same event is reported as a conflict. Unknown overrides, unknown decorated events and methods named like a control are errors. Renaming a control in the designer also updates `this.oldName`, `@events.oldName` and a default-named handler (`oldName_Click` becomes `newName_Click`, including calls to it). Decorated methods keep their own names.

### More controls

| Control | Members on `this.name` | Double-click event |
|---|---|---|
| ComboBox | `getItems()`, `setItems([...])`, `getCurrentIndex()`, `setCurrentIndex(i)` | `name_CurrentIndexChanged(index: number)` |
| SpinBox | `getValue()`, `setValue(n)`, `getMinimum()`/`setMinimum`, `getMaximum()`/`setMaximum` | `name_ValueChanged(value: number)` |
| ProgressBar | same value and range methods as SpinBox | none |
| TableWidget | `getColumns()`, `setColumns([...])`, `getRows()`, `setRows([[...], ...])` | `name_CellClicked(row: number, column: number)` |
| TabWidget | `getCurrentIndex()`, `setCurrentIndex(i)`, `getTabs()`, `setTabs([...])` (rename only) | `name_CurrentChanged(index: number)` |
| ListWidget | `getItems()`, `setItems([...])`, `getCurrentRow()`, `setCurrentRow(i)` (-1 = none) | `name_CurrentRowChanged(row: number)` |

Edit list and combo box items the same way; for a table enter one row per line with cells separated by `|`. All controls also have `getEnabled`/`setEnabled`, `getToolTip`/`setToolTip`; line and text edits add `getPlaceholderText`/`setPlaceholderText` and `getReadOnly`/`setReadOnly` (also on spin boxes), and `getVisible`/`setVisible`. Edit combo box items in the inspector, one per line; press Ctrl+Enter or leave the field to apply. Values outside the range are clamped by Qt. Setting values from code also fires the control's event.

### Wrapping a command-line tool

```ts
override async btnRun_Click() {
  await this.btnRun.setEnabled(false);
  const { exitCode } = await this.runProcess(["ping", "-c", "3", await this.host.getText()], { output: this.log });
  await this.log.appendText(`\nExit code ${exitCode}\n`);
  await this.btnRun.setEnabled(true);
}
```

`runProcess` runs the program directly (no shell), streams stdout and stderr into the text edit as they arrive and returns `{ exitCode, output }`. The window stays responsive. `appendText` adds plain text at the end of a text edit and scrolls to it.

### More windows

Run **CuteForms: Add Form** (or `qtf form add Settings`). It creates `forms/Settings.ui` and `src/Settings.ts` with `export default class Settings extends SettingsForm`. Design it and double-click its controls as usual. Open it from code:

```ts
import Settings from "./Settings";

override async btnOptions_Click() {
  const settings = new Settings();
  await settings.showModal();          // waits until it closes; show() does not wait
  await this.label1.setText(settings.choice);
}
```

In `Settings`, set fields such as `choice` and call `await this.close()`. Each window has its own `onLoad`, `onShown`, `onClosing` and `onClosed`. Closing the main window ends the application. Keep all forms in the same `forms/` folder.

### Errors

If a handler throws, the app shows the message in a native error dialog and keeps running. During **Run** the error also appears in VS Code's **Problems** view, linked to the line in `src/Main.ts`; the full stack is in the CuteForms terminal.

Mistakes in `src/Main.ts` that only affect one event, such as an `override` with a misspelled name, a decorator for a missing control or a deleted handler, are shown as warnings at the method (in the designer, in Problems during Run and as `file:line:col: warning:` from `qtf run`). The rest of the form keeps working. Fix them before publishing.

### Window events

Override any of `onLoad()` (before the window appears), `onShown()`, `onResize(width, height)`, `onClosing()` and `onClosed()`. Return `false` from `onClosing()` to keep the window open. `this.close()` asks `onClosing()` first.

Projects created before 0.3 keep their exported functions and continue to work. To migrate, wrap them in `export default class Main extends MainForm`, turn each function into an `override` method of the same name and replace `form.x` with `this.x`.

### Native message boxes

Inside a handler:

```ts
const answer = await this.dialog.question("Reader", "Clear the output?");
if (answer === "yes") await this.output.setText("");
```

To save a file, ask for the path, then write it with Bun:

```ts
const path = await this.dialog.saveFile("Export", "report.txt", "Text files (*.txt)");
if (path) await Bun.write(path, await this.output.getText());
```

`saveFile` returns `null` when cancelled and asks before overwriting. `openFile(title, filter)` accepts the same kind of filter. `question` returns `"yes"`, `"no"` or `"cancel"` (also Escape or close). `information`, `warning` and `error` take the same two strings and return `"ok"`. `dialog.message` remains available for a plain message. For an older project, reopen the form to refresh the SDK and use the updated host.

## 4. Refine and publish

Close the app. Open the saved file with `/usr/lib/qt6/bin/designer forms/Main.ui`, move the input and save. Check the refreshed form in VS Code, run again, then close the app. If Qt Designer saves while the CuteForms designer has unsaved edits, VS Code asks whether to **Load from Disk** or **Keep My Changes** (which overwrites the file).

In VS Code use **Publish** in the designer (or **CuteForms: Publish**). From a Linux shell:

```sh
qtf validate
qtf generate
qtf publish --target linux-x64
./dist/Reader/Reader
```

On Windows, use `qtf publish --target windows-x64 --archive` with `windeployqt` on PATH. Extract `dist/Reader-windows-x64.zip` and run `Reader/Reader.exe`.

On Linux add `--archive` to also get `dist/<Name>-linux-x64.tar.gz`, a byte-for-byte reproducible archive (fixed times and owners; set `SOURCE_DATE_EPOCH` to choose the time). Keep resources, licenses, runtime and the launcher together. The example uses a relative input path, so launch it from the project directory or enter an absolute path. Publication does not copy arbitrary user data.

## CLI only

Without `--empty`, init includes btnRun. This sequence needs no editor.

```sh
qtf init Hello --lang bun
cd Hello
qtf handler ensure Main btnRun clicked --json
qtf validate --json
qtf generate
qtf preview Main
qtf run
qtf build
qtf publish --target linux-x64
```

The empty handler is ready for your code. Build produces dist/.build and publish produces dist/Hello. JSON output uses zero-based UTF-16 line and column positions. Status 0 indicates success. CLI errors return 1 and child failures may propagate other exit codes. Diagnostics use stderr.

## Repair

Save the form and code. **Run** reports broken events and keeps the remaining callbacks active. **Preview** still shows the form. `qtf validate`, `generate`, `build` and `publish` require all bindings to be valid.

- **Renaming a control:** change `objectName` in the designer. **Update References** updates direct `this.oldName`, `form.oldName` and literal bracket accesses in the form's own source, its binding and default-named overrides. Custom handler names stay stable. Cancel to leave all files alone.
- **Other files:** Run and the designer warn about stale `form`, `events` and typed form instance accesses in other `.ts`/`.tsx` files under `src`. Click the warning in Problems to fix the reference. Validate, Generate and Publish require these fixes. Helpers are never rewritten. Check destructuring, dynamic keys and untyped values manually.
- **External rename:** use **Reconnect…** on the orphan diagnostic to choose the new, unbound widget with the same signal. For a deleted widget, restore it or choose **Disconnect event** to remove only the link.
- **Deleted callback:** restore the original body from undo or version control, or choose **Recreate empty callback** to start with a typed stub. **Disconnect event** removes the binding without deleting user code. If you renamed the export by mistake, restore its original ID.

Equivalent CLI operations (choose the one that matches the problem):

```sh
qtf widget rename Main btnRun btnStart --update-references
qtf widget reconnect Main btnRun btnStart --update-references
qtf handler restore Main btnStart
qtf handler disconnect Main btnStart
```

Keep a single manifest. Newly created projects use **cuteforms.json**. A legacy **qtforms.json** is accepted by itself.

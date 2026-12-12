# From an empty form to a file reader

Start after [setup](../README.md). Work in a local folder you trust. Save your changes before generating callbacks, running, or editing with another tool.

## 1. Create a blank project

```sh
qtf init Reader --lang bun --empty
cd Reader
printf 'Hello from Bun!\n' >input.txt
code .
```

Alternatively use **CuteForms: Create Project** in a trusted VS Code window. Choose a parent folder and project name. Open the resulting project folder for running tasks.

## 2. Design

Open **forms/Main.ui**. If VS Code shows XML, use **Reopen Editor With → CuteForms Designer**. Drag a LineEdit, PushButton and TextEdit from the toolbox onto separate rows. Change their objectName fields to `input`, `readFile` and `output` respectively. Press Enter after each edit. Set the button text to **Read file**. Drag the lower-right handle to resize the output. Save.

## 3. Double-click and run

Double-click the button. The editor opens the generated function in **src/Main.ts** with the cursor inside its body. Insert these lines there.

```ts
const path = await form.input.getText();
const text = await Bun.file(path).text();
await form.output.setText(text);
```

Save. Run **CuteForms: Run** from the command palette or use Ctrl+Alt+F5 in the form. Enter `input.txt` in the native window and click **Read file**. The output shows the file contents. A second double-click in the designer reopens the same function and refreshes missing or outdated files in `src/generated`, including after a fresh checkout. The [Reader example](../examples/Reader/src/Main.ts) also handles cancellation and errors.

## 4. Refine and publish

Close the app. Open the saved file with `/usr/lib/qt6/bin/designer forms/Main.ui`, move the input and save. Check the refreshed form in VS Code, run again, then close the app.

```sh
qtf validate
qtf generate
qtf publish --target linux-x64
./dist/Reader/Reader
```

Keep resources, licenses, runtime and the launcher together. The example uses a relative input path, so launch it from the project directory or enter an absolute path. Publication does not copy arbitrary user data.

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

Keep a single manifest. Newly created projects use **cuteforms.json**. A legacy **qtforms.json** is accepted by itself. After an external rename, restore the widget name or fix its widget entry in **forms/Main.events.json**. Preserve the handler ID to keep the original function. After external deletion restore the widget or explicitly remove its stale binding. Restore a missing export or correct its handler ID before generating. Review old property references in business logic after any rename. Generated code is replaceable.

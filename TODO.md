# CuteForms — next developer experience improvements

- [ ] **Resize the form.** Drag the window edges/corner in the designer or enter width and height. Save the root `geometry` in standard Qt XML. Test undo, redo, reopen and resizing the running window at different display scales.
- [ ] **Window properties.** Select the form by clicking empty canvas space. Expose `windowTitle`, size and minimum/maximum dimensions in the inspector. Verify the title and size in native Preview and Run.
- [ ] **Freely rename callbacks.** Separate the stable event identity from the user-chosen function name. Keep double-click generation/navigation and typed parameters. Support ordinary TypeScript Rename Symbol and existing `Main.foo_Click` projects. See the proposal below.
- [ ] **Message boxes from user code.** The current SDK already exposes `await dialog.message(title, text)` from `./generated/Main.generated`. Add discoverable information, warning, error and question variants with typed button results and cancellation. Back them with native `QMessageBox` and document the protocol extension.
- [ ] **Bundle `qtf` with the Linux VSIX.** Ship the CLI, host and preview helper with the extension; resolve them relative to the installed extension. Keep the standalone CLI available. Verify Create → Preview → Run in a fresh profile with no `qtf` on `PATH`, no `QTF_CLI` and no repository checkout. Document Qt and Bun prerequisites separately.

## Callback proposal: stable exports, ordinary local functions

Give each new binding a stable opaque ID, independent of both `objectName` and the function name. Generate a readable initial name in `src/Main.ts` and a named export alias for the ID. For example:

```ts
import { form } from "./generated/Main.generated";

async function showTotal(checked: boolean) {
  await form.total.setText(checked ? "Selected" : "Ready");
}

export { showTotal as event_1 };
```

The generated registry resolves `Main.event_1`. TypeScript Rename Symbol updates the local declaration and the left side of the export, while the ID stays fixed. The adapter must follow the alias to the function body, reject ambiguous exports and offer a repair when a function is removed. Keep existing named exports valid; migrate only on explicit request. No manual registration or changes to `.ui` required.

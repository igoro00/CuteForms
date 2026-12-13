const vscode = require("vscode");
const { strict: assert } = require("node:assert");
const { existsSync } = require("node:fs");
const { join } = require("node:path");

exports.run = async function () {
  const root = vscode.workspace.workspaceFolders[0].uri;
  const ui = vscode.Uri.joinPath(root, "forms/Main.ui");
  await vscode.commands.executeCommand("vscode.openWith", ui, "cuteforms.designer");
  assert.equal(vscode.window.tabGroups.activeTabGroup.activeTab.input.viewType, "cuteforms.designer");
  const published = new Promise(resolve => {
    const sub = vscode.tasks.onDidEndTaskProcess(e => {
      if (e.execution.task.definition.command !== "publish") return;
      sub.dispose();
      resolve(e.exitCode);
    });
  });
  await vscode.commands.executeCommand("cuteforms.publish");
  assert.equal(await published, 0);
  const output = join(root.fsPath, "dist", "Hello");
  for (const file of ["Hello.exe", "runtime/backend.exe", "platforms/qwindows.dll"])
    assert(existsSync(join(output, file)), file);
  console.log("Installed Windows VSIX opened the designer and published Hello");
};

import { dialog, form } from "./generated/Main.generated";

export async function pushButton1_Click(checked: boolean): Promise<void> {
  const path = (await form.lineEdit1.getText()) || await dialog.openFile("Choose a text file");
  if (!path) return;

  await form.lineEdit1.setText(path);
  try {
    const file = Bun.file(path);
    if (file.size > 128 * 1024) throw Error("Choose a file up to 128 KiB.");
    await form.textEdit1.setText(await file.text());
  } catch (error) {
    await dialog.message("Could not read the file", String(error));
  }
}

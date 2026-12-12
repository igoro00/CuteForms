import { MainForm, events } from "./generated/Main.generated";

export default class Main extends MainForm {
  // A decorator lets the method have its own name. Double-click creates an override instead.
  @events.pushButton1.clicked
  async readFile(): Promise<void> {
    const path = (await this.lineEdit1.getText()) || await this.dialog.openFile("Choose a text file");
    if (!path) return;

    await this.lineEdit1.setText(path);
    try {
      const file = Bun.file(path);
      if (file.size > 128 * 1024) throw Error("Choose a file up to 128 KiB.");
      await this.textEdit1.setText(await file.text());
    } catch (error) {
      await this.dialog.error("Could not read the file", String(error));
    }
  }
}

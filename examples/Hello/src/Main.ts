import { MainForm } from "./generated/Main.generated";

export default class Main extends MainForm {
  private clicks = 0;

  override async btnRun_Click(checked: boolean): Promise<void> {
    await this.btnRun.setText(`Bun ${Bun.version} · ${++this.clicks}`);
  }
}

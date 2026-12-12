import { form } from "./generated/Main.generated";

let clicks = 0;

export async function btnRun_Click(checked: boolean): Promise<void> {
  await form.btnRun.setText(`Bun ${Bun.version} · ${++clicks}`);
}

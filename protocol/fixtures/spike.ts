export {};
// Fixed sequence reference trace for the Stage 0 host, run from this directory.
let id = 0;
function send(method: string, params: object) {
  console.log(JSON.stringify({jsonrpc:"2.0", id:++id, method, params}));
}
const formId = "main-1";
const button = {formId, widget:"btnRun", property:"text"};
async function click(checked: boolean) {
  if (checked !== false) throw Error("wrong argument");
  send("widget.set", {...button, value:(await Bun.file("message.txt").text()).trim()});
}
send("initialize",{version:1});
let data = "";
const decoder = new TextDecoder();
for await (const chunk of Bun.stdin.stream()) {
  data += decoder.decode(chunk, {stream:true});
  while (data.includes("\n")) {
    const end = data.indexOf("\n");
    const rpc = JSON.parse(data.slice(0,end));
    data = data.slice(end+1);
    console.error(rpc);
    if (rpc.error) throw Error(rpc.error.message);
    if (rpc.id === 1) send("form.open",{formId});
    if (rpc.method === "event.dispatch") await click(rpc.params.args[0]);
    if (rpc.id === 3) send("widget.get", button);
    if (rpc.id === 4 && rpc.result === "Bun ✓") send("app.quit",{});
  }
}
if (id !== 5) throw Error("incomplete trace");

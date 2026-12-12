#!/usr/bin/env bash
# Run in a private X display, e.g. xvfb-run -a bash tests/qt-roundtrip/designer.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
cleanup() {
  if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
export XDG_CONFIG_HOME="$work/config"
cp tests/qt-roundtrip/{assets.qrc,status.svg} "$work/"
bun -e '
  import {updateWidget} from "./packages/ui-xml/index.ts";
  const xml = await Bun.file("tests/qt-roundtrip/Complex.ui").text();
  console.log(updateWidget(xml, "run", {x: 25, text: "Nowy & 🐈"}));
' >"$work/Main.ui"
cp "$work/Main.ui" "$work/before"
"${DESIGNER:-designer}" "$work/Main.ui" &
pid=$!
window=$(timeout 10 xdotool search --onlyvisible --sync --pid "$pid" --name "Qt Widgets Designer" | head -1)
sleep 1
xdotool windowfocus --sync "$window"
xdotool key ctrl+s
for i in {1..50}; do
  if ! cmp -s "$work/before" "$work/Main.ui"; then break; fi
  sleep .1
done
if cmp -s "$work/before" "$work/Main.ui"; then echo "Designer did not save" >&2; exit 1; fi
kill "$pid"
unset pid
bun -e '
  import {parseUi} from "./packages/ui-xml/index.ts";
  const path = process.argv.at(-1);
  const xml = await Bun.file(path).text();
  const [, run] = parseUi(xml);
  if (run.x !== 25 || run.text !== "Nowy & 🐈") throw Error("Designer edit mismatch");
  for (const token of ["<customwidgets>", "<connections>", "assets.qrc", "QHBoxLayout", "styleSheet", "日本語"])
    if (!xml.includes(token)) throw Error("Missing " + token);

  // The host rejects unavailable custom widgets. For the native readback
  // case only, explicitly use the promoted widget’s declared base class.
  if (!xml.includes(`class="CustomLabel"`)) throw Error("Promotion lost");
  await Bun.write(path, xml.replace(`class="CustomLabel"`, `class="QLabel"`));
' "$work/Main.ui"

echo '{"schemaVersion":1,"form":"Main.ui","bindings":[]}' >"$work/Main.events.json"
timeout 10 "${QTF_HOST:-build/qtf-host}" "$work/Main.ui" "$work/Main.events.json" python3 -B -c '
import sys
sys.path.insert(0, "tests/protocol")
from client import request, response, write, form
write(request(1, "initialize", {"version":1}))
response(1, {"version":1, "capabilities":["widgets","dialogs","messageBox"]})
write(request(2, "form.open", form))
response(2)
write(request(3, "widget.get", dict(form, widget="run", property="text")))
response(3, "Nowy & 🐈")
write(request(4, "form.close", form))
response(4)
print("Designer round trip and QUiLoader readback passed", file=sys.stderr)
'

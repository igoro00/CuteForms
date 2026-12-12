#!/bin/bash
set -eu
designer "$1" &
pid=$!
trap 'kill "$pid" || true' EXIT
window=$(timeout 8 xdotool search --onlyvisible --sync --pid "$pid" --name 'Qt Widgets Designer' | head -1)
sleep 1
# Default dock and toolbar heights differ between Debian and Arch.
for y in 117 130; do
  xdotool windowfocus "$window" mousemove --window "$window" 320 "$y" click 1 key Right key ctrl+s
  sleep .5
  if grep -q '<x>30</x>' "$1"; then exit 0; fi
done
echo "Designer did not move the line edit to x=30" >&2
exit 1

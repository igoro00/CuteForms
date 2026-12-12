#!/bin/bash
set -eu
designer "$1" &
pid=$!
trap 'kill "$pid" || true' EXIT
window=$(timeout 8 xdotool search --onlyvisible --sync --pid "$pid" --name 'Qt Widgets Designer' | head -1)
sleep 1
# Debian Qt 6.8 Designer default dock positions, 96 DPI, no WM.
xdotool windowfocus "$window" mousemove --window "$window" 320 117 click 1 key Right key ctrl+s
sleep .5
grep -q '<x>30</x>' "$1"

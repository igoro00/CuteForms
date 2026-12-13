#!/bin/bash
# Run a command in a private, headless KWin Wayland session: own HOME, runtime
# directory and D-Bus, no X11 server. The desktop session is never touched.
#   bash tests/wayland/session.sh python3 tests/wayland/test.py
set -eu
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
export HOME=$base/home XDG_RUNTIME_DIR=$base/run
export XDG_CONFIG_HOME=$HOME/.config XDG_DATA_HOME=$HOME/.local/share XDG_CACHE_HOME=$HOME/.cache
mkdir -p "$HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
unset DISPLAY XAUTHORITY WAYLAND_DISPLAY QT_QPA_PLATFORM QT_QPA_PLATFORMTHEME DBUS_SESSION_BUS_ADDRESS
# No desktop portals run in this private session; keep Qt from activating them.
export XDG_SESSION_TYPE=wayland LANG=C.UTF-8 QT_NO_XDG_DESKTOP_PORTAL=1
dbus-run-session -- bash -c '
  # Script output goes to the log, which the test reads for window geometry.
  QT_FORCE_STDERR_LOGGING=1 QT_LOGGING_RULES="kwin_scripting.debug=true" \
    kwin_wayland --virtual --no-lockscreen --socket cuteforms-test --width 1280 --height 800 \
    >"$XDG_RUNTIME_DIR/kwin.log" 2>&1 &
  kwin=$!
  trap "kill $kwin 2>/dev/null; wait $kwin 2>/dev/null" EXIT
  export WAYLAND_DISPLAY=cuteforms-test KWIN_LOG="$XDG_RUNTIME_DIR/kwin.log"
  for i in $(seq 100); do qdbus6 org.kde.KWin /Scripting >/dev/null 2>&1 && break; sleep .1; done
  "$@"' bash "$@"

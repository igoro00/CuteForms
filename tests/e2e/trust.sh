#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
export PROFILE=$(mktemp -d)
echo "Test profile $PROFILE"
mkdir -p "$PROFILE/user/User"
echo '{"update.mode":"none","telemetry.telemetryLevel":"off","workbench.startupEditor":"none"}' > "$PROFILE/user/User/settings.json"
opts=(--no-sandbox --disable-gpu --user-data-dir="$PROFILE/user" --extensions-dir="$PROFILE/ext")
"$CODE_DIR/bin/code" "${opts[@]}" --install-extension "$PWD/dist/cuteforms.vsix"
./qtf init "$PROFILE/App"
"$CODE_DIR/code" "${opts[@]}" --skip-welcome --skip-release-notes --remote-debugging-port=0 "$PROFILE/App" "$PROFILE/App/forms/Main.ui" > "$PROFILE/log" 2>&1 &
pid=$!
trap 'kill "$pid" || true' EXIT
timeout 15 bash -c 'until test -s "$PROFILE/user/DevToolsActivePort"; do sleep .2; done'
node tests/e2e/trust.mjs

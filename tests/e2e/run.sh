#!/bin/bash
# Run in a disposable Xvfb session. CODE_DIR is the extracted VS Code Linux x64 archive.
set -eu
cd "$(dirname "$0")/../.."
unset QTF_CLI QTF_HOST
export VSCODE_CLI=1 QTF_TEST_PATH="$PATH"
export DEMO_DIR=$(mktemp -d)
echo "Evidence in $DEMO_DIR"
export XDG_CONFIG_HOME="$DEMO_DIR/config"
mkdir -p "$DEMO_DIR/user/User"
echo '{"terminal.integrated.inheritEnv":true,"update.mode":"none","telemetry.telemetryLevel":"off","workbench.startupEditor":"none","extensions.autoUpdate":false}' >"$DEMO_DIR/user/User/settings.json"
opts=(--no-sandbox --disable-gpu --user-data-dir="$DEMO_DIR/user" --extensions-dir="$DEMO_DIR/ext")
"$CODE_DIR/bin/code" "${opts[@]}" --install-extension "$PWD/dist/cuteforms.vsix"
export TEST_INSTALLED_CLI=$(find "$DEMO_DIR/ext" -path '*/dist/bin/qtf.mjs' -print -quit)
bun --no-env-file --config=/dev/null --no-install "$TEST_INSTALLED_CLI" doctor --json
export STARTED_MS=$(date +%s%3N)
bun --no-env-file --config=/dev/null --no-install "$TEST_INSTALLED_CLI" init "$DEMO_DIR/Reader" --lang bun --empty
echo 'Hello from Bun' >"$DEMO_DIR/Reader/input.txt"
timeout 120 "$CODE_DIR/code" "${opts[@]}" --disable-workspace-trust --skip-welcome --skip-release-notes \
  --remote-debugging-port=0 --extensionDevelopmentPath="$PWD/tests/e2e/driver" \
  --extensionTestsPath="$PWD/tests/e2e/harness.cjs" "$DEMO_DIR/Reader" >"$DEMO_DIR/code.log" 2>&1 || {
    tail -40 "$DEMO_DIR/code.log"; exit 1;
  }
cat "$DEMO_DIR/pass"

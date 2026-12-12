#!/bin/sh
# Run under xvfb-run after packaging. CODE_HOME points at extracted VS Code Linux x64.
set -eu
cd "$(dirname "$0")/../../.."
: "${CODE_HOME:?Set CODE_HOME}"
tmp=$(mktemp -d)
echo "Test profile $tmp"
export QTF_CLI="$PWD/qtf"
export VSCODE_CLI=1
export QTF_TEST_XDO=$(command -v xdotool)
mkdir -p "$tmp/user/User"
echo '{"telemetry.telemetryLevel":"off","update.mode":"none","chat.disableAIFeatures":true}' >"$tmp/user/User/settings.json"
./qtf init "$tmp/TestApp" --empty
"$CODE_HOME/bin/code" --user-data-dir="$tmp/user" --extensions-dir="$tmp/extensions" --install-extension "$PWD/dist/cuteforms.vsix"
export QTF_TEST_PROFILE="$tmp/user"
"$CODE_HOME/code" --user-data-dir="$tmp/user" --extensions-dir="$tmp/extensions" --disable-workspace-trust --skip-welcome --skip-release-notes --disable-gpu --no-sandbox --remote-debugging-port=0 --extensionDevelopmentPath="$PWD/packages/vscode-extension/test" --extensionTestsPath="$PWD/packages/vscode-extension/test/runner.cjs" "$tmp/TestApp"

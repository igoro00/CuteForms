# CuteForms

Build a Linux desktop utility by dragging controls in VS Code, double-clicking a button and writing a TypeScript callback. A C++ host loads standard Designer XML through Qt 6 UiTools. A separate Bun process executes the callback.

[Five-minute quickstart](docs/quickstart.md) · [Test evidence and limitations](docs/status.md) · [Architecture](docs/architecture.md) · [IPC v1](protocol/specification.md)

![Creating Reader in the installed VS Code custom editor](docs/evidence/editor.png)

## Build on Debian 13 x86-64

Use upstream Bun 1.3.5 and Node.js 24 for build tools and extension tests. The desktop application uses Qt 6.8 and upstream Bun. Install the following as a system administrator, or use a compatible private Qt prefix and set CMAKE_PREFIX_PATH and the loader library path.

```sh
apt-get update
apt-get install -y cmake ninja-build g++ qt6-base-dev qt6-tools-dev designer-qt6 qt6-qpa-plugins python3 xvfb xauth xdotool fonts-dejavu-core bubblewrap
npm install -g bun@1.3.5
```

From the repository root as the developer, with Bun and Node on PATH, run the following.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run native
export PATH="$PWD:$PATH"
export QTF_CLI="$PWD/qtf"
qtf doctor --json
(cd packages/vscode-extension && bun run package)
code --install-extension dist/cuteforms.vsix
```

Restart desktop VS Code from this shell so its extension host inherits PATH. The CLI is the executable `qtf` in the checkout. The VSIX embeds the designer, core and generator. Run and Preview call the separately installed CLI. Set QTF_HOST to an absolute path to override build/qtf-host and place qtf-preview beside it.

## Try it

```sh
(cd examples/Reader && qtf run)
(cd examples/Reader && qtf publish --target linux-x64)
examples/Reader/dist/Reader/Reader
```

Click **Read file** with an empty field to choose a small text file. The published application needs the entire output directory and compatible system Qt libraries. It runs without a Bun installation. Relative input paths refer to the current directory. For a minimal button counter try `(cd examples/Hello && qtf run)`.

![Reader running with native Qt Widgets](docs/evidence/reader.png)

## Verify

```sh
bun run typecheck
bun run test
ctest --test-dir build --output-on-failure
xvfb-run -a python3 tests/protocol/test_host.py
DESIGNER=/usr/lib/qt6/bin/designer xvfb-run -a bash tests/qt-roundtrip/designer.sh
xvfb-run -a python3 tests/integration/linux.py
```

The last command requires bubblewrap and user namespaces. [Integration notes](tests/integration/README.md) explain the weaker PATH-only mode. See [status](docs/status.md) for VS Code tests and the specific versions exercised.

CuteForms is an experimental independent project. See [LICENSE](LICENSE) for GPL v3. Third-party distribution terms and name availability require review. The [distribution notes](docs/architecture.md) cover Qt, Bun and source visibility.

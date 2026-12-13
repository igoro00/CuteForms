# CuteForms

Build a Linux or Windows x64 desktop utility by dragging controls in VS Code, double-clicking a button and writing a TypeScript callback. A C++ host loads standard Designer XML through Qt 6 UiTools. A separate Bun process executes the callback.

[Five-minute quickstart](docs/quickstart.md) · [Test evidence and limitations](docs/status.md) · [Architecture](docs/architecture.md) · [IPC v1](protocol/specification.md) · [TODO](TODO.md)

![Creating Reader in the installed VS Code custom editor](docs/evidence/editor.png)

## Build on Linux x86-64

Use upstream Bun 1.3.5 and Node.js 24 for build tools and extension tests. The desktop application uses Qt 6.8 or newer and upstream Bun. Install the prerequisites for your system, or use a compatible private Qt prefix and set CMAKE_PREFIX_PATH and the loader library path.

**Debian 13** (as administrator):

```sh
apt-get update
apt-get install -y cmake ninja-build g++ qt6-base-dev qt6-tools-dev designer-qt6 qt6-qpa-plugins python3 xvfb xauth xdotool fonts-dejavu-core bubblewrap
npm install -g bun@1.3.5
```

**Arch Linux** (as administrator, on a current system):

```sh
pacman -S --needed cmake ninja gcc qt6-base qt6-tools python xorg-server-xvfb xorg-xauth xdotool ttf-dejavu bubblewrap npm
```

If your system has different Bun or Node versions, install the tested binaries locally from the repository root as the developer. Source `build/activate` again in new shells from that directory.

```sh
npm install --prefix "$PWD/build/toolchain" --save-exact --ignore-scripts @oven/bun-linux-x64@1.3.5 node-linux-x64@24.12.0
cat > build/activate <<'EOF'
export PATH="$PWD/build/toolchain/node_modules/@oven/bun-linux-x64/bin:$PWD/build/toolchain/node_modules/.bin:/usr/bin:$PATH"
export PATH="$PWD:$PATH"
EOF
. build/activate
```

**Build and install** (both distributions):

From the repository root as the developer, with Bun and Node on PATH, run the following.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run native
export PATH="$PWD:$PATH"
qtf doctor --json
(cd packages/vscode-extension && bun run package)
code --install-extension dist/cuteforms.vsix
```

The Linux x64 VSIX includes `qtf`, `qtf-host` and `qtf-preview`. **Create Project**, **Preview** and **Run** work without the checkout or a separate CLI installation. VS Code must be able to find upstream `bun` on PATH and load compatible system Qt 6 libraries and a platform plugin. A VSIX built on Arch targets that system's library versions; build on the oldest supported distribution for distribution to other machines.

Adding the checkout to PATH above is for terminal commands only. Developers can override the extension CLI using an absolute `QTF_CLI` path, or set `QTF_HOST` to a host binary with `qtf-preview` beside it. Unset those variables and restart VS Code to return to the bundled tools.

## Build on Windows x64

Use an x64 MSVC developer PowerShell with CMake, Ninja, Qt 6.8.3 MSVC x64 (including UiTools and `windeployqt`), Bun 1.3.5 and Node.js 24 on PATH. Set `CMAKE_PREFIX_PATH` to the Qt installation if CMake cannot find it.

```powershell
bun install --frozen-lockfile --ignore-scripts
cmake -S native -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
ctest --test-dir build --output-on-failure
$env:PATH = "$PWD;$env:PATH"
qtf.cmd doctor --json
Push-Location packages/vscode-extension
bun run package
Pop-Location
code --install-extension dist/cuteforms-win32-x64.vsix
```

`qtf.cmd` is the Windows launcher for the CLI commands below. The VSIX bundles Qt for Run and Preview. For Publish, also put `windeployqt` from a matching Qt build on PATH (or set `QTF_WINDEPLOYQT` to its absolute path) before starting VS Code. Use `qtf publish --target windows-x64 --archive` from the project directory.

Extract the full ZIP before running the app. A compatible Microsoft Visual C++ x64 runtime is required; run the included `vc_redist.x64.exe` if needed. The GUI smoke test (`python tests/windows/smoke.py` from a desktop session) exercises a real click, a file read, a child process and clean shutdown twice: from source and from the extracted ZIP with only Windows directories on PATH.

## Try it on Linux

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

Native Wayland (needs kwin_wayland, qdbus6, wayland-scanner and Wayland client headers; runs in a private headless session):

```sh
bash tests/wayland/session.sh python3 tests/wayland/test.py
```

Apps run natively on Wayland when Qt's Wayland plugin is installed (Arch: part of qt6-base; Debian: `qt6-wayland`), otherwise through XWayland. `qtf doctor` shows which one (`"platform"`) and warns if `QT_QPA_PLATFORM` forces X11.

The integration command above requires bubblewrap and user namespaces. [Integration notes](tests/integration/README.md) explain the weaker PATH-only mode. See [status](docs/status.md) for VS Code tests, Xvfb setup on Arch and the specific versions exercised.

CuteForms is an experimental independent project. See [LICENSE](LICENSE) for GPL v3. Third-party distribution terms and name availability require review. The [distribution notes](docs/architecture.md) cover Qt, Bun and source visibility.

# Designer compatibility fixture

Qt Widgets Designer 6.8.2 saved `Complex.ui` on Debian 13. It has a promoted label, QRC icon, native connection, tab order, nested layouts, a tooltip, a stylesheet and Unicode text. The unit test changes a sibling button through the XML editor and compares all other bytes. It also checks that the editor refuses to alter layout-managed geometry or invalidate references.

After building the host and installing dependencies, run

```sh
bun test tests/qt-roundtrip
DESIGNER=/usr/lib/qt6/bin/designer xvfb-run -a bash tests/qt-roundtrip/designer.sh
```

The GUI test needs Qt Designer, Xvfb, xauth, xdotool and Python 3. It saves a modified temporary copy using Ctrl+S in Designer, checks the reloaded XML including promotion metadata, then runs a separate QUiLoader readback on an explicitly unpromoted variant. The native host rejects the unavailable CustomLabel plugin. The test substitutes its declared QLabel base only for readback. The resource reference is preserved in XML. A compiled resource bundle is outside this test.

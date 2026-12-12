# Experimental wire v1

Host invocation: qtf-host UI EVENTS PROGRAM [ARGS...] (no arguments for packaged mode, adjacent resources/Main.ui, resources/Main.events.json, runtime/backend).
Backend stdout and stdin carry JSON-RPC 2.0 objects, LF-delimited UTF-8 (1 MiB maximum excluding LF), no batches. Logs only on stderr. Fatal framing, malformed JSON, unexpected exit or missing handshake within 10 seconds terminates session with failure. Positive increasing integer ids per sender (up to 2^31-1), responses matched by id. Invalid method -32601, invalid params/state -32602, internal -32603. Unknown operations forbidden.

Backend sends requests in order, waiting for each startup response:
1. initialize {"version":1} -> {"version":1,"capabilities":["widgets","dialogs"]}
2. form.open {"formId":"main-1"} -> null (registry already ready)
3. widget.get or widget.set {"formId":"main-1","widget":"btnRun","property":"text"} with additional "value" for set -> current value for get, null for set. enabled, visible bool on all five, checked bool on QCheckBox, text string on all (plain text for QTextEdit).
4. dialog.openFile {"title":"..."} -> string path or null, dialog.message {"title":"...","text":"..."} -> null.
5. form.close {"formId":"main-1"} or app.quit {} -> null then EOF. User window close also closes input. Child exits on EOF, host enforces finite termination grace.

Host sends only event.dispatch notifications as below after open. Handlers execute serially while RPC responses continue asynchronously. Log handler errors on stderr. Fail pending requests on disconnect or 30s timeout (dialogs exempt).
Example event notification:

```json
{"jsonrpc":"2.0","method":"event.dispatch","params":{"formId":"main-1","widget":"btnRun","signal":"clicked(bool)","handler":"Main.btnRun_Click","args":[false]}}
```

Example property request:

```json
{"jsonrpc":"2.0","id":42,"method":"widget.set","params":{"formId":"main-1","widget":"txtOutput","property":"text","value":"Done!"}}
```

Example successful response:

```json
{"jsonrpc":"2.0","id":42,"result":null}
```

Signals: QPushButton clicked(bool), QLineEdit textChanged(QString), QTextEdit textChanged(), QCheckBox toggled(bool), QLabel none. JSON positional args are boolean or string as indicated. No enums, geometry or other complex values.

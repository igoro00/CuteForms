# Experimental wire v1

Host invocation: qtf-host UI EVENTS PROGRAM [ARGS...] (no arguments for packaged mode, adjacent resources/Main.ui, resources/Main.events.json, runtime/backend).
Transport: the host sets `CUTEFORMS_IPC` to the name of a private local socket (Unix domain socket, or named pipe on Windows; current user only, one connection). A backend that connects to it before writing to stdout uses the socket in both directions, and its stdout and stderr are ordinary logs passed through by the host. A backend that writes to stdout first, or when `CUTEFORMS_IPC` is absent, uses stdout and stdin instead and must keep logs on stderr. Either channel carries JSON-RPC 2.0 objects, LF-delimited UTF-8 (1 MiB maximum excluding LF), no batches. Fatal framing, malformed JSON, unexpected exit or missing handshake within 10 seconds terminates session with failure. Positive increasing integer ids per sender (up to 2^31-1), responses matched by id. Invalid method -32601, invalid params/state -32602, internal -32603. Unknown operations forbidden.

Backend sends requests in order, waiting for each startup response:
1. initialize {"version":1} -> {"version":1,"capabilities":["widgets","dialogs","messageBox"]}. Ignore unknown capabilities.
2. form.open {"formId":"main-1"} -> null (registry already ready)
3. widget.get or widget.set {"formId":"main-1","widget":"btnRun","property":"text"} with additional "value" for set -> current value for get, null for set. enabled, visible bool on all controls; checked bool on QCheckBox; text string on QPushButton, QLineEdit, QTextEdit (plain text), QLabel and QCheckBox; minimum, maximum, value integers on QSpinBox and QProgressBar (Qt clamps value into the range); currentIndex integer (-1 for none) and items array of strings on QComboBox; currentRow integer (-1 for none) and items on QListWidget; columns (header strings) and rows (array of string arrays, no longer than columns; shorter rows are padded) on QTableWidget; currentIndex and tabs (page titles; set renames pages and must keep their number) on QTabWidget; toolTip string on all controls; placeholderText string and readOnly bool on QLineEdit and QTextEdit; readOnly on QSpinBox. Setting items replaces all entries. A non-integer number, a non-string item or an unsupported property for that class is invalid (-32602).
4. dialog.openFile {"title":"...","filter"?:"Text files (*.txt)"} -> string path or null, dialog.saveFile {"title":"...","name"?:"report.txt","filter"?:"..."} -> chosen path or null (the host confirms overwriting; the backend writes the file), dialog.message {"title":"...","text":"..."} -> null.
4b. widget.invoke {"formId":"main-1","widget":"log","method":"appendText","args":["text"]} -> null. Allowlist: appendText on QTextEdit (plain text appended at the end, view scrolled to it). Anything else is invalid (-32602).
5. form.close {"formId":"main-1"} or app.quit {} -> null then EOF. User window close also closes input. Child exits on EOF, host enforces finite termination grace.

With the optional `messageBox` capability, `dialog.message` also accepts `kind`. For `information`, `warning` or `error`, the result is `"ok"` on acknowledgement. For `question`, the buttons return `"yes"`, `"no"` or `"cancel"` (also the default, Escape and window close). Messages use plain text. An unknown kind is invalid (-32602). Omit `kind` to retain the original null result. Do not send a kind to an older host: it may silently ignore the field.

### Optional form lifecycle

The backend may request `"lifecycle":true` in `initialize`. A supporting host then appends `"lifecycle"` to its capabilities. Only in this negotiated mode:

- `form.open` loads the hidden form and enables widget and dialog RPCs. The backend runs its load callback, then requests `form.show {"formId":"main-1"}` once. The host shows the window and replies null. The backend runs its shown callback before processing queued events.
- The host notifies `form.resized {"formId":"main-1","width":640,"height":480}` on subsequent resizes (logical pixels), and `form.closing {"formId":"main-1"}` on user close. The window stays responsive while the backend decides. Repeated close requests coalesce. Reply via a new `form.close` request to accept or `form.cancelClose {"formId":"main-1"}` to veto (null result). A stalled decision fails the session after 30 seconds, excluding time in dialogs.
- Several forms (lifecycle only): `form.open {"formId":"Settings-1","form":"Settings"}` opens another instance. `formId` is any identifier the backend chooses (`^[A-Za-z_][A-Za-z0-9_-]{0,63}$`, unique among open forms); `form` names `Settings.ui`/`Settings.events.json` in the folders of the startup form's files (default: the startup form). The first form opened is the main window. Others are owned by it and stay above it. `form.show` accepts `"modal":true` (application-modal). `form.close` on another form closes just that window (null result, no EOF); on the main form it ends the session as before. All `widget.*`, `form.*` notifications and `event.dispatch` carry the instance's `formId`. Dialogs accept an optional `formId` to parent them to that window.
- `app.quit` remains unconditional. EOF signals closed; final backend cleanup cannot call widgets and shares the normal shutdown grace period.

Host sends event.dispatch notifications as below after open. Handlers execute serially while RPC responses continue asynchronously. Log handler errors on stderr. Fail pending requests on disconnect or 30s timeout (dialogs exempt).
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

Signals: QPushButton clicked(bool), QLineEdit textChanged(QString), QTextEdit textChanged(), QCheckBox toggled(bool), QComboBox currentIndexChanged(int), QSpinBox valueChanged(int), QListWidget currentRowChanged(int), QTableWidget cellClicked(int,int) (row, column), QTabWidget currentChanged(int), QLabel and QProgressBar none. JSON positional args are boolean, string or integer as indicated. Signals also fire for changes made through widget.set. No enums, geometry or other complex values.

## Peer implementation notes

- The backend is the request sender in v1. The host can initiate notifications while requests are outstanding. Future host requests would need capability negotiation. Match each response by ID and do not send a reply to an event.
- Register handlers before requesting form.open. Send one UTF-8 object per line, escaping newlines inside strings. A frame may span multiple writes and a single read may contain several frames. No BOM, blank lines, stdout banners or batches. Use the independent [test client](../tests/protocol/client.py) as a reference.
- Complete initialize and form.open within 10 seconds of process start. After startup, pipeline calls if necessary. Read continuously even while running a handler. Native signal notifications can precede the reply to the property write that caused them. Dialog requests can stay pending while other operations finish. At most one dialog is active.
- Validate a response against its request. For example {"jsonrpc":"2.0","id":9,"error":{"code":-32602,"message":"Unknown control, property or incompatible value"}} is recoverable. Protocol corruption, non-increasing IDs and overlong frames are fatal. On a closed pipe reject outstanding calls, release resources and exit. The host allows two seconds before killing a nonresponsive child. An unexpected child exit or crash fails the session. Nonzero exit codes propagate where available.
- [Wire schema](schema/wire.json) describes canonical outgoing objects. Cross-frame sequencing, signal-specific argument types and property compatibility require additional stateful checks. [Examples](fixtures/frames.ndjson) are individual messages, independent of session order.

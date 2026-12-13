"""Small independent CuteForms v1 test peer. It deliberately imports no SDK."""
import json
import os
import sys
import time

form = {"formId": "main-1"}
output = dict(form, widget="txtOutput", property="text")
initialize = {"version": 1}
hello = {"version": 1, "capabilities": ["widgets", "dialogs", "messageBox"]}


def request(number, method, params):
    obj = {"jsonrpc": "2.0", "id": number, "method": method, "params": params}
    return (json.dumps(obj, ensure_ascii=False) + "\n").encode()


def write(data):
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def response(number, result=None, error=None):
    reply = json.loads(sys.stdin.buffer.readline())
    assert reply["jsonrpc"] == "2.0" and reply["id"] == number, reply
    if error is None:
        assert reply["result"] == result and "error" not in reply, reply
    else:
        assert reply["error"]["code"] == error and "result" not in reply, reply
        assert reply["error"]["message"], reply


def startup():
    write(request(1, "initialize", initialize))
    response(1, hello)
    write(request(2, "form.open", form))
    response(2)


def exercise():
    startup()
    event = json.loads(sys.stdin.buffer.readline())
    expected = dict(form, widget="btnRun", signal="clicked(bool)",
                    handler="Main.btnRun_Click", args=[False])
    assert event == {"jsonrpc": "2.0", "method": "event.dispatch", "params": expected}, event
    assert event["params"]["args"][0] is False

    text = "Zażółć 世界\n🪴"
    packet = request(3, "widget.set", dict(output, value=text))
    split = packet.index("世".encode()) + 1
    write(packet[:split])  # partial Unicode code point
    time.sleep(0.05)
    write(packet[split:] + request(4, "widget.get", output))
    response(3)
    response(4, text)
    write(request(5, "widget.invoke", form))
    response(5, error=-32601)
    for i, invalid in enumerate([dict(output, value=False),
                                 dict(output, value="bad", property="styleSheet"),
                                 dict(output, value="bad", formId="wrong"),
                                 dict(output, value="bad", widget="unknown")], 6):
        write(request(i, "widget.set", invalid))
        response(i, error=-32602)
    write(request(10, "form.close", form))
    response(10)
    assert sys.stdin.buffer.read() == b""
    print("conformance passed", file=sys.stderr)


if __name__ == "__main__":
    print(f"peer={os.getpid()}", file=sys.stderr, flush=True)
    mode = sys.argv[1]
    if mode == "click":
        exercise()
    elif mode == "dialogs":
        startup()
        write(request(3, "dialog.message", {"title": "Message probe", "text": "OK?"}))
        write(request(4, "widget.get", output))
        response(4, "")
        response(3)
        write(request(5, "dialog.openFile", {"title": "File probe", "filter": "Text (*.txt)"}))
        response(5)
        write(request(6, "dialog.saveFile", {"title": "Save probe", "name": "out.txt"}))
        response(6)
        write(request(7, "dialog.saveFile", {"title": "Bad", "name": 3}))
        response(7, error=-32602)
        write(request(8, "dialog.message", dict(title="Invalid", text="", kind="other")))
        response(8, error=-32602)
        for i, result in enumerate(["ok", "ok", "ok", "yes", "no", "cancel"], 9):
            kind = {9: "information", 10: "warning", 11: "error"}.get(i, "question")
            write(request(i, "dialog.message", dict(title=f"Box {i}", text="Czy zapisać?", kind=kind)))
            response(i, result)
        write(request(15, "app.quit", {}))
        response(15)
    elif mode == "ignore-eof":
        write(b"malformed frame\n")
        sys.stdin.buffer.read()
        time.sleep(60)
    elif mode == "crash":
        sys.exit(23)
    elif mode == "timeout":
        sys.stdin.buffer.read()
    elif mode == "malformed":
        write(b"accidental logging on stdout\n")
        sys.stdin.buffer.read()
    elif mode == "oversize":
        write(b"x" * (1024 * 1024 + 1))
        sys.stdin.buffer.read()
    elif mode == "duplicate":
        write(request(1, "initialize", initialize) * 2)
        sys.stdin.buffer.read()
    elif mode == "version":
        write(request(1, "initialize", {"version": 2}))
        response(1, error=-32602)
        write(request(2, "initialize", initialize))
        response(2, hello)
        write(request(3, "app.quit", {}))
        response(3)
    else:
        raise ValueError(mode)

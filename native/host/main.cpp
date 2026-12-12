#include <QApplication>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLabel>
#include <QLineEdit>
#include <QProcess>
#include <QPushButton>
#include <QTextEdit>
#include <QTimer>
#include <QUiLoader>
#include <memory>

using Object = QJsonObject;
constexpr auto formId = "main-1";
constexpr int maxFrame = 1024 * 1024;

class Host : public QObject {
    QProcess child;
    QTimer startup;
    std::unique_ptr<QWidget> form;
    QString uiPath, eventsPath;
    QByteArray buffer;
    bool initialized = false;
    bool closing = false;
    bool failed = false;
    int lastId = 0;

    void stop(bool failure = false) {
        failed |= failure;
        if (closing) return;
        closing = true;
        startup.stop();
        if (form) form->hide();
        child.closeWriteChannel();
        QTimer::singleShot(2000, this, [this] {
            if (child.state() != QProcess::NotRunning) {
                qCritical("Backend ignored EOF, killing");
                failed = true;
                child.kill();
            }
        });
    }

    void send(Object message) {
        if (closing) return;
        message["jsonrpc"] = "2.0";
        auto bytes = QJsonDocument(message).toJson(QJsonDocument::Compact);
        if (bytes.size() > maxFrame || child.bytesToWrite() > 4 * maxFrame ||
            child.write(bytes + '\n') < 0) {
            qCritical("Backend write failed or IPC queue limit exceeded");
            stop(true);
        }
    }

    bool load() {
        QFile ui(uiPath), events(eventsPath);
        QUiLoader loader;
        loader.clearPluginPaths();
        if (!ui.open(QIODevice::ReadOnly) || !events.open(QIODevice::ReadOnly))
            return false;
        form.reset(loader.load(&ui));
        const auto bindings = QJsonDocument::fromJson(events.readAll()).object();
        if (!form || bindings["schemaVersion"] != 1 || !bindings["bindings"].isArray())
            return false;
        for (auto item : bindings["bindings"].toArray()) {
            auto binding = item.toObject();
            auto button = form->findChild<QPushButton *>(binding["widget"].toString());
            if (!button || binding["signal"] != "clicked(bool)") return false;
            connect(button, &QPushButton::clicked, this, [this, binding](bool checked) mutable {
                binding["formId"] = formId;
                binding["args"] = QJsonArray{checked};
                send({{"method", "event.dispatch"}, {"params", binding}});
            });
        }
        return true;
    }

    void request(const Object &rpc) {
        auto method = rpc["method"].toString();
        int id = rpc["id"].toInt();
        if (rpc["jsonrpc"] != "2.0" || method.isEmpty() || id <= lastId ||
            !rpc["params"].isObject()) {
            qCritical("Invalid backend request (stdout reserved for protocol)");
            return stop(true);
        }
        lastId = id;
        const auto p = rpc["params"].toObject();
        auto reply = [this, id](QJsonValue value = {}) {
            send({{"id", id}, {"result", value}});
        };
        auto error = [this, id](QString reason = "Invalid params or session state", int code = -32602) {
            send({{"id", id}, {"error", Object{{"code", code}, {"message", reason}}}});
        };

        if (method == "initialize") {
            if (initialized || p["version"] != 1) return error();
            initialized = true;
            return reply(Object{{"version", 1}, {"capabilities", QJsonArray{"widgets", "dialogs"}}});
        }
        if (!initialized) return error();
        if (method == "app.quit") {
            reply();
            return stop();
        }
        if (p["formId"] != formId) return error();
        if (method == "form.open") {
            if (form) return error();
            if (!load()) {
                qCritical("Cannot load form or bindings");
                error("Cannot load form or bindings", -32603);
                return stop(true);
            }
            startup.stop();
            reply();
            return form->show();
        }
        if (!form) return error();
        if (method == "form.close") {
            reply();
            return stop();
        }
        if (method != "widget.set" && method != "widget.get")
            return error("Unknown method", -32601);

        auto widget = form->findChild<QWidget *>(p["widget"].toString());
        if (!widget || p["property"] != "text") return error();
        bool write = method == "widget.set";
        auto value = p["value"];
        if (write && !value.isString()) return error();
        if (auto edit = qobject_cast<QTextEdit *>(widget)) {
            if (!write) return reply(edit->toPlainText());
            edit->setPlainText(value.toString());
        } else if (qobject_cast<QLabel *>(widget) || qobject_cast<QLineEdit *>(widget) ||
                   qobject_cast<QPushButton *>(widget)) {
            if (!write) return reply(widget->property("text").toString());
            widget->setProperty("text", value.toString());
        } else return error();
        reply();
    }

    void receive() {
        buffer += child.readAllStandardOutput();
        while (!closing) {
            auto newline = buffer.indexOf('\n');
            if (newline > maxFrame || (newline < 0 && buffer.size() > maxFrame)) {
                qCritical("Oversize backend frame");
                return stop(true);
            }
            if (newline < 0) return;
            auto rpc = QJsonDocument::fromJson(buffer.first(newline)).object();
            buffer.remove(0, newline + 1);
            request(rpc);
        }
    }

public:
    void start(QStringList args) {
        uiPath = args.takeFirst();
        eventsPath = args.takeFirst();
        auto program = args.takeFirst();
        child.setProcessChannelMode(QProcess::ForwardedErrorChannel);
        connect(&child, &QProcess::readyReadStandardOutput, this, &Host::receive);
        connect(&child, &QProcess::errorOccurred, this, [this](QProcess::ProcessError e) {
            qCritical() << "Backend error:" << child.errorString();
            if (e == QProcess::FailedToStart) QCoreApplication::exit(1);
            else stop(true);
        });
        connect(&child, &QProcess::finished, this, [this](int code, QProcess::ExitStatus status) {
            receive();
            if (!closing || code || status != QProcess::NormalExit || failed) {
                qCritical() << "Backend session failed, child status" << code;
                QCoreApplication::exit(code > 0 ? code : 1);
            } else QCoreApplication::quit();
        });
        connect(qApp, &QApplication::lastWindowClosed, this, [this] { stop(); });
        connect(&startup, &QTimer::timeout, this, [this] {
            qCritical("Timed out waiting for backend to initialize and open");
            stop(true);
        });
        startup.start(10000);
        child.start(program, args);
    }
};

int main(int argc, char **argv) {
    QApplication app(argc, argv);
    app.setQuitOnLastWindowClosed(false);
    auto args = app.arguments().mid(1);
    if (args.isEmpty()) {
        QDir dir(app.applicationDirPath());
        args = {dir.filePath("resources/Main.ui"), dir.filePath("resources/Main.events.json"),
                dir.filePath("runtime/backend")};
    }
    if (args.size() < 3) {
        qCritical("Usage: qtf-host [UI EVENTS PROGRAM [ARGS...]]");
        return 2;
    }
    Host host;
    QTimer::singleShot(0, &host, [&] { host.start(args); });
    return app.exec();
}

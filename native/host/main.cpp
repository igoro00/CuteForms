#include "form.h"
#include <QApplication>
#include <QEvent>
#include <QDir>
#include <QFileDialog>
#include <QMessageBox>
#include <QPointer>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLocalServer>
#include <QLocalSocket>
#include <QFileInfo>
#include <QRegularExpression>
#include <QSet>
#include <QUuid>
#include <map>
#include <cstdio>
#include <QProcess>
#include <QTimer>

using Object = QJsonObject;
constexpr int maxFrame = 1024 * 1024;

class Host : public QObject {
    QProcess child;
    // The protocol runs over a private local socket (named pipe on Windows) if
    // the backend connects, leaving its stdout free for logs. A backend that
    // writes to stdout first, without connecting, uses stdio instead.
    QLocalServer server;
    QPointer<QLocalSocket> socket;
    enum class Channel { Unknown, Stdio, Socket } channel = Channel::Unknown;
    QTimer startup;
    QTimer closeTimeout;
    // Open form instances by formId. The first one is the main window: closing
    // it ends the application; the others are owned by it.
    std::map<QString, std::unique_ptr<Form>> forms;
    QString mainId;
    QSet<QString> shown, deciding;
    Form *find(const QJsonValue &id) {
        auto it = forms.find(id.toString());
        return it == forms.end() ? nullptr : it->second.get();
    }
    QWidget *mainWindow() {
        auto *f = find(mainId);
        return f ? f->window() : nullptr;
    }
    QPointer<QDialog> dialog;
    QString uiPath, eventsPath;
    QByteArray buffer;
    bool initialized = false;
    bool lifecycle = false;
    bool closing = false;
    bool failed = false;
    int lastId = 0;

    void stop(bool failure = false) {
        failed |= failure;
        if (closing) return;
        closing = true;
        startup.stop();
        closeTimeout.stop();
        for (auto &[id, f] : forms)
            if (f->window()) f->window()->hide();
        server.close();
        if (socket) socket->disconnectFromServer();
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
        QIODevice *out = channel == Channel::Socket ? static_cast<QIODevice *>(socket.data()) : &child;
        if (!out || bytes.size() > maxFrame || out->bytesToWrite() > 4 * maxFrame ||
            out->write(bytes + '\n') < 0) {
            qCritical("Backend write failed or IPC queue limit exceeded");
            stop(true);
        }
    }

    bool eventFilter(QObject *watched, QEvent *event) override {
        if (closing) return false;
        Form *f = nullptr;
        for (auto &[id, candidate] : forms)
            if (candidate->window() == watched) f = candidate.get();
        if (!f) return false;
        if (event->type() == QEvent::Resize) {
            send({{"method", "form.resized"}, {"params", Object{
                {"formId", f->id}, {"width", f->window()->width()}, {"height", f->window()->height()}}}});
        } else if (event->type() == QEvent::Close) {
            event->ignore();
            if (!deciding.contains(f->id)) {
                deciding.insert(f->id);
                if (!dialog) closeTimeout.start();
                send({{"method", "form.closing"}, {"params", Object{{"formId", f->id}}}});
            }
            return true;
        }
        return false;
    }

    void request(const Object &rpc) {
        auto method = rpc["method"].toString();
        int id = rpc["id"].toInt();
        if (rpc["jsonrpc"] != "2.0" || method.isEmpty() || id <= lastId ||
            rpc.contains("result") || rpc.contains("error") || !rpc["params"].isObject()) {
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
            if (initialized || p["version"] != 1 || (p.contains("lifecycle") && !p["lifecycle"].isBool())) return error();
            initialized = true;
            lifecycle = p["lifecycle"].toBool();
            QJsonArray capabilities{"widgets", "dialogs", "messageBox"};
            if (lifecycle) capabilities.append("lifecycle");
            return reply(Object{{"version", 1}, {"capabilities", capabilities}});
        }
        if (!initialized) return error();
        if (method == "app.quit") {
            reply();
            return stop();
        }
        if (method == "dialog.openFile" || method == "dialog.saveFile" || method == "dialog.message") {
            // Parent: the requesting form if given, else the main window.
            auto *owner = p.contains("formId") ? find(p["formId"]) : find(mainId);
            if (dialog || !owner || !owner->window() || !p["title"].isString()) return error();
            auto *parent = owner->window();
            auto title = p["title"].toString();
            if (method != "dialog.message") {
                if ((p.contains("filter") && !p["filter"].isString()) || (p.contains("name") && !p["name"].isString()))
                    return error();
                auto *picker = new QFileDialog(parent, title);
                if (method == "dialog.saveFile") {
                    // Qt asks before overwriting an existing file.
                    picker->setAcceptMode(QFileDialog::AcceptSave);
                    picker->setFileMode(QFileDialog::AnyFile);
                    picker->selectFile(p["name"].toString());
                } else picker->setFileMode(QFileDialog::ExistingFile);
                if (p.contains("filter")) picker->setNameFilter(p["filter"].toString());
                connect(picker, &QDialog::finished, this, [picker, reply](int result) {
                    if (result == QDialog::Accepted) reply(picker->selectedFiles().value(0));
                    else reply();
                });
                dialog = picker;
            } else {
                if (!p["text"].isString()) return error();
                const auto kind = p["kind"].toString();
                QMessageBox::Icon icon = QMessageBox::NoIcon;
                if (kind == "information") icon = QMessageBox::Information;
                else if (kind == "warning") icon = QMessageBox::Warning;
                else if (kind == "error") icon = QMessageBox::Critical;
                else if (kind == "question") icon = QMessageBox::Question;
                else if (p.contains("kind")) return error("Unknown message box kind");
                auto *box = new QMessageBox(parent);
                box->setIcon(icon);
                box->setWindowTitle(title);
                box->setTextFormat(Qt::PlainText);
                box->setText(p["text"].toString());
                if (icon == QMessageBox::Question) {
                    box->setStandardButtons(QMessageBox::Yes | QMessageBox::No | QMessageBox::Cancel);
                    box->setDefaultButton(QMessageBox::Cancel);
                    box->setEscapeButton(QMessageBox::Cancel);
                } else box->setStandardButtons(QMessageBox::Ok);
                connect(box, &QDialog::finished, this, [reply, icon](int choice) {
                    if (icon == QMessageBox::NoIcon) reply();
                    else if (icon != QMessageBox::Question) reply("ok");
                    else if (choice == QMessageBox::Yes) reply("yes");
                    else if (choice == QMessageBox::No) reply("no");
                    else reply("cancel");
                });
                dialog = box;
            }
            closeTimeout.stop();
            connect(dialog, &QDialog::finished, this, [this] {
                dialog.clear();
                if (!deciding.isEmpty() && !closing) closeTimeout.start();
            });
            dialog->setAttribute(Qt::WA_DeleteOnClose);
            return dialog->open();
        }
        if (method != "widget.set" && method != "widget.get" && method != "widget.invoke" &&
            method != "form.open" && method != "form.close" &&
            method != "form.show" && method != "form.cancelClose")
            return error("Unknown method", -32601);
        const auto fid = p["formId"].toString();
        static const QRegularExpression valid("^[A-Za-z_][A-Za-z0-9_-]{0,63}$");
        if (!valid.match(fid).hasMatch()) return error();
        if (method == "form.open") {
            // Forms live beside the startup form: NAME.ui and NAME.events.json.
            const auto name = p.contains("form") ? p["form"].toString() : QFileInfo(uiPath).completeBaseName();
            if (find(fid) || !valid.match(name).hasMatch() || name.contains('-') ||
                (!mainId.isEmpty() && !lifecycle)) return error();
            auto dispatch = [this](const Object &event) {
                send({{"method", "event.dispatch"}, {"params", event}});
            };
            auto f = std::make_unique<Form>(fid);
            if (!f->load(QFileInfo(uiPath).dir().filePath(name + ".ui"),
                         QFileInfo(eventsPath).dir().filePath(name + ".events.json"), dispatch)) {
                qCritical() << "Cannot load form or bindings:" << name;
                error("Cannot load form or bindings", -32603);
                if (mainId.isEmpty()) stop(true);
                return;
            }
            if (mainId.isEmpty()) {
                mainId = fid;
                startup.stop();
            } else {
                // A secondary window stays above the main one and goes with it.
                f->window()->setParent(mainWindow(), Qt::Window);
            }
            auto *window = f->window();
            forms.emplace(fid, std::move(f));
            reply();
            if (!lifecycle) window->show();
            return;
        }
        auto *form = find(fid);
        if (!form || !form->window()) return error();
        if (method == "form.show") {
            if (!lifecycle || shown.contains(fid) || (p.contains("modal") && !p["modal"].isBool())) return error();
            shown.insert(fid);
            if (p["modal"].toBool()) form->window()->setWindowModality(Qt::ApplicationModal);
            form->window()->show();
            form->window()->installEventFilter(this);
            return reply();
        }
        if (method == "form.cancelClose") {
            if (!deciding.remove(fid)) return error();
            if (deciding.isEmpty()) closeTimeout.stop();
            return reply();
        }
        if (method == "form.close") {
            reply();
            if (fid == mainId) return stop();
            deciding.remove(fid);
            if (deciding.isEmpty()) closeTimeout.stop();
            shown.remove(fid);
            form->window()->hide();
            forms.erase(fid);
            return;
        }
        auto value = method == "widget.invoke" ? form->invoke(p) : form->access(p, method == "widget.set");
        if (value.isUndefined()) return error("Unknown control, property or incompatible value");
        reply(value);
    }

    void readStdout() {
        auto bytes = child.readAllStandardOutput();
        if (channel == Channel::Unknown && !bytes.isEmpty()) {
            channel = Channel::Stdio;
            server.close();
        }
        if (channel == Channel::Socket) { // Ordinary program output: pass it through.
            std::fwrite(bytes.constData(), 1, bytes.size(), stdout);
            std::fflush(stdout);
            return;
        }
        receive(bytes);
    }

    void receive(const QByteArray &bytes) {
        if (closing) return; // Drain late writes without retaining unbounded data.
        buffer += bytes;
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
        connect(&child, &QProcess::readyReadStandardOutput, this, &Host::readStdout);
        server.setSocketOptions(QLocalServer::UserAccessOption);
        connect(&server, &QLocalServer::newConnection, this, [this] {
            auto *peer = server.nextPendingConnection();
            if (channel != Channel::Unknown) return peer->abort();
            channel = Channel::Socket;
            socket = peer;
            server.close(); // Exactly one peer.
            connect(peer, &QLocalSocket::readyRead, this, [this] { receive(socket->readAll()); });
        });
        auto env = QProcessEnvironment::systemEnvironment();
        if (server.listen("cuteforms-" + QUuid::createUuid().toString(QUuid::WithoutBraces)))
            env.insert("CUTEFORMS_IPC", server.fullServerName());
        else
            qWarning() << "Local socket unavailable, using stdio:" << server.errorString();
        child.setProcessEnvironment(env);
        connect(&child, &QProcess::errorOccurred, this, [this](QProcess::ProcessError e) {
            qCritical() << "Backend error:" << child.errorString();
            if (e == QProcess::FailedToStart) QCoreApplication::exit(1);
            else stop(true);
        });
        connect(&child, &QProcess::finished, this, [this](int code, QProcess::ExitStatus status) {
            readStdout();
            if (socket) receive(socket->readAll());
            if (!closing || code || status != QProcess::NormalExit || failed) {
                qCritical() << "Backend session failed, child status" << code;
                QCoreApplication::exit(code > 0 ? code : 1);
            } else QCoreApplication::quit();
        });
        connect(qApp, &QApplication::lastWindowClosed, this, [this] {
            if (!lifecycle || !shown.isEmpty()) stop();
        });
        closeTimeout.setSingleShot(true);
        closeTimeout.setInterval(30000);
        connect(&closeTimeout, &QTimer::timeout, this, [this] {
            qCritical("Timed out waiting for close decision");
            stop(true);
        });
        connect(&startup, &QTimer::timeout, this, [this] {
            qCritical("Timed out waiting for backend to initialize and open");
            stop(true);
        });
        startup.start(10000);
        child.start(program, args);
    }
};

int main(int argc, char **argv) {
    // Backend arguments such as "-style" must be passed through verbatim.
    QStringList args;
    for (int i = 1; i < argc; ++i) args.append(QString::fromLocal8Bit(argv[i]));
    int qtArgc = 1;
    QApplication app(qtArgc, argv);
    app.setQuitOnLastWindowClosed(false);
    if (args.isEmpty()) {
        QDir dir(app.applicationDirPath());
        args = {dir.filePath("resources/Main.ui"), dir.filePath("resources/Main.events.json"),
#ifdef Q_OS_WIN
                dir.filePath("runtime/backend.exe")};
#else
                dir.filePath("runtime/backend")};
#endif
    }
    if (args.size() < 3) {
        qCritical("Usage: qtf-host [UI EVENTS PROGRAM [ARGS...]]");
        return 2;
    }
    Host host;
    QTimer::singleShot(0, &host, [&] { host.start(args); });
    return app.exec();
}

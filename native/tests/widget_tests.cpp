#include "../host/form.h"
#include <QJsonArray>
#include <QJsonDocument>
#include <QProcess>
#include <QPushButton>
#include <QTest>

class WidgetTests : public QObject {
    Q_OBJECT

private slots:
    void form() {
        QList<QJsonObject> events;
        Form form;
        QVERIFY(form.load(QFINDTESTDATA("Form.ui"), QFINDTESTDATA("Form.events.json"),
                          [&](const QJsonObject &event) {
                              QCOMPARE(QThread::currentThread(), qApp->thread());
                              events << event;
                          }));
        form.window()->show();

        auto read = [&](QString widget, QString key) {
            return form.access({{"widget", widget}, {"property", key}}, false);
        };
        auto write = [&](QString widget, QString key, QJsonValue value) {
            return form.access({{"widget", widget}, {"property", key}, {"value", value}}, true);
        };

        QCOMPARE(read("status", "text"), QJsonValue("Zażółć"));
        QCOMPARE(read("status", "visible"), QJsonValue(false));
        QVERIFY(write("status", "visible", true).isNull());
        QCOMPARE(read("status", "visible"), QJsonValue(true));
        QVERIFY(write("input", "enabled", false).isNull());
        QCOMPARE(read("input", "enabled"), QJsonValue(false));
        QVERIFY(read("Main", "text").isUndefined());
        QVERIFY(read("qt_scrollarea_viewport", "visible").isUndefined());
        QVERIFY(read("run", "checked").isUndefined());
        QVERIFY(write("input", "text", 123).isUndefined());
        QVERIFY(write("status", "styleSheet", "color: red").isUndefined());
        QVERIFY(write("toggle", "checked", "true").isUndefined());
        QVERIFY(events.isEmpty());

        auto *button = form.window()->findChild<QPushButton *>("run");
        QVERIFY(button);
        QTest::mouseClick(button, Qt::LeftButton);
        QVERIFY(write("toggle", "checked", true).isNull());
        QVERIFY(write("input", "text", "🌳").isNull());
        QVERIFY(write("output", "text", "<b>plain</b>").isNull());
        QCOMPARE(read("output", "text"), QJsonValue("<b>plain</b>"));
        QCOMPARE(events.size(), 4);
        QCOMPARE(events[0]["formId"].toString(), "main-1");
        QCOMPARE(events[0]["handler"].toString(), "Form.Run");
        QCOMPARE(events[0]["args"].toArray(), QJsonArray{false});
        QCOMPARE(events[1]["args"].toArray(), QJsonArray{true});
        QCOMPARE(events[2]["args"].toArray(), QJsonArray{"🌳"});
        QCOMPARE(events[3]["args"].toArray(), QJsonArray{});
    }

    void preview() {
        QProcess child;
        child.setStandardInputFile(QFINDTESTDATA("Form.ui"));
        child.start(QCoreApplication::applicationDirPath() + "/qtf-preview", {"--render", "-"});
        QVERIFY(child.waitForFinished(5000));
        QCOMPARE(child.exitCode(), 0);
        auto result = QJsonDocument::fromJson(child.readAll()).object();
        QCOMPARE(result.value("dpr").toDouble(), 1.5);
        auto png = QByteArray::fromBase64(result.value("png").toString().toLatin1());
        QCOMPARE(QImage::fromData(png).size(), QSize(810, 450));
        auto widgets = result["widgets"].toArray();
        QCOMPARE(widgets.size(), 6);
        QCOMPARE(widgets[1].toObject()["parent"].toString(), "group");
        QCOMPARE(widgets[1].toObject()["x"].toInt(), 20);
        QCOMPARE(widgets[1].toObject()["y"].toInt(), 22);
        QVERIFY(widgets[1].toObject()["fontHeight"].toInt() > 0);
        QVERIFY(widgets[5].toObject()["hidden"].toBool());
    }

    void unsafePreview() {
        for (auto markup : {"<!DOCTYPE ui><ui><widget class='QWidget'/></ui>",
                            "<ui><widget class='QWidget'><widget class='MyPlugin'/></widget></ui>"}) {
            QProcess child;
            child.start(QCoreApplication::applicationDirPath() + "/qtf-preview", {"--render", "-"});
            child.write(markup);
            child.closeWriteChannel();
            QVERIFY(child.waitForFinished(5000));
            QCOMPARE(child.exitCode(), 2);
            QVERIFY(child.readAll().isEmpty());
        }
    }
};

QTEST_MAIN(WidgetTests)
#include "widget_tests.moc"

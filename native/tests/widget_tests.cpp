#include "../host/form.h"
#include <QJsonArray>
#include <QJsonDocument>
#include <QProcess>
#include <QPushButton>
#include <QGroupBox>
#include <QTableWidget>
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
        QCOMPARE(form.window()->windowTitle(), "Reader & Writer");
        QCOMPARE(form.window()->size(), QSize(540, 300));
        form.window()->resize(200, 720);
        QCOMPARE(form.window()->size(), QSize(360, 600));
        form.window()->resize(900, 120);
        QCOMPARE(form.window()->size(), QSize(800, 200));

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
        QVERIFY(write("input", "placeholderText", "Szukaj…").isNull());
        QCOMPARE(read("input", "placeholderText"), QJsonValue("Szukaj…"));
        QVERIFY(write("output", "readOnly", true).isNull());
        QCOMPARE(read("output", "readOnly"), QJsonValue(true));
        QVERIFY(write("toggle", "placeholderText", "x").isUndefined());
        QVERIFY(events.isEmpty());

        auto *button = form.window()->findChild<QPushButton *>("run");
        QVERIFY(button);
        QTest::mouseClick(button, Qt::LeftButton);
        QVERIFY(write("toggle", "checked", true).isNull());
        QVERIFY(write("input", "text", "🌳").isNull());
        QVERIFY(write("output", "text", "<b>plain</b>").isNull());
        QCOMPARE(read("output", "text"), QJsonValue("<b>plain</b>"));
        auto invoke = [&](QString widget, QString method, QJsonArray args) {
            return form.invoke({{"widget", widget}, {"method", method}, {"args", args}});
        };
        QVERIFY(invoke("output", "appendText", {"\n<i>log</i> 🌳"}).isNull());
        QCOMPARE(read("output", "text"), QJsonValue("<b>plain</b>\n<i>log</i> 🌳"));
        QVERIFY(invoke("input", "appendText", {"x"}).isUndefined());
        QVERIFY(invoke("output", "clear", {}).isUndefined());
        QVERIFY(invoke("output", "appendText", {1}).isUndefined());
        QCOMPARE(events.size(), 5); // appendText also fires textChanged()
        QCOMPARE(events[4]["handler"].toString(), "Form.Write");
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
        const auto scale = qEnvironmentVariable("QT_SCALE_FACTOR").toDouble();
        QCOMPARE(result.value("dpr").toDouble(), scale);
        auto png = QByteArray::fromBase64(result.value("png").toString().toLatin1());
        QCOMPARE(QImage::fromData(png).size(), QSize(540, 300) * scale);
        auto widgets = result["widgets"].toArray();
        QCOMPARE(widgets.size(), 6);
        QCOMPARE(widgets[1].toObject()["parent"].toString(), "group");
        QCOMPARE(widgets[1].toObject()["x"].toInt(), 20);
        QCOMPARE(widgets[1].toObject()["y"].toInt(), 22);
        QVERIFY(widgets[1].toObject()["fontHeight"].toInt() > 0);
        QVERIFY(widgets[5].toObject()["hidden"].toBool());
    }

    void choices() {
        QList<QJsonObject> events;
        Form form;
        QVERIFY(form.load(QFINDTESTDATA("Choices.ui"), QFINDTESTDATA("Choices.events.json"),
                          [&](const QJsonObject &event) { events << event; }));
        auto read = [&](QString widget, QString key) {
            return form.access({{"widget", widget}, {"property", key}}, false);
        };
        auto write = [&](QString widget, QString key, QJsonValue value) {
            return form.access({{"widget", widget}, {"property", key}, {"value", value}}, true);
        };
        // Designer order: currentIndex is restored after the items, value inside the range.
        QCOMPARE(read("pick", "items"), QJsonValue(QJsonArray{"Ąę", "B", "C"}));
        QCOMPARE(read("pick", "currentIndex"), QJsonValue(2));
        QCOMPARE(read("count", "value"), QJsonValue(150));
        QCOMPARE(read("count", "maximum"), QJsonValue(500));
        QCOMPARE(read("progress", "value"), QJsonValue(50));
        QCOMPARE(read("rows", "items"), QJsonValue(QJsonArray{"Pierwszy", "Drugi"}));
        QCOMPARE(read("rows", "currentRow"), QJsonValue(1));
        QCOMPARE(read("grid", "columns"), QJsonValue(QJsonArray{"Imię", "Wiek"}));
        QCOMPARE(read("pages", "tabs"), QJsonValue(QJsonArray{"Ogólne", "Sieć"}));
        QCOMPARE(read("pages", "currentIndex"), QJsonValue(1));
        QVERIFY(write("host", "text", "example.org").isNull());
        QVERIFY(write("pages", "tabs", QJsonArray{"A", "B"}).isNull());
        QCOMPARE(read("pages", "tabs"), QJsonValue(QJsonArray{"A", "B"}));
        QVERIFY(write("pages", "tabs", QJsonArray{"Only"}).isUndefined());
        QCOMPARE(read("box", "text"), QJsonValue("Opcje"));
        QCOMPARE(read("inside", "text"), QJsonValue("W środku"));
        QVERIFY(write("box", "text", "Ustawienia").isNull());
        QCOMPARE(form.window()->findChild<QGroupBox *>("box")->title(), "Ustawienia");
        QCOMPARE(form.window()->findChild<QWidget *>("inside")->parentWidget()->objectName(), "box");
        QCOMPARE(read("grid", "rows"), QJsonValue(QJsonArray{QJsonArray{"Ala", ""}, QJsonArray{"", "7"}}));
        QVERIFY(events.isEmpty());

        QVERIFY(write("count", "value", 7).isNull()); // Qt clamps to minimum 10.
        QCOMPARE(read("count", "value"), QJsonValue(10));
        QVERIFY(write("pick", "currentIndex", 0).isNull());
        QVERIFY(write("pick", "items", QJsonArray{"X", "Y"}).isNull());
        QCOMPARE(read("pick", "items"), QJsonValue(QJsonArray{"X", "Y"}));
        QVERIFY(write("progress", "value", 120).isNull());
        QCOMPARE(read("progress", "value"), QJsonValue(120));
        for (auto bad : {QJsonValue(1.5), QJsonValue("3"), QJsonValue(3e10)})
            QVERIFY(write("count", "value", bad).isUndefined());
        QVERIFY(write("pick", "items", QJsonArray{"ok", 1}).isUndefined());
        QVERIFY(write("pick", "items", "X").isUndefined());
        QVERIFY(read("pick", "text").isUndefined());
        QVERIFY(read("progress", "currentIndex").isUndefined());
        QVERIFY(read("pick", "currentRow").isUndefined());
        QVERIFY(write("pick", "toolTip", "Wybierz").isNull());
        QCOMPARE(read("pick", "toolTip"), QJsonValue("Wybierz"));
        QCOMPARE(read("count", "readOnly"), QJsonValue(false));
        QVERIFY(write("count", "readOnly", true).isNull());
        QCOMPARE(read("count", "readOnly"), QJsonValue(true));
        QVERIFY(write("count", "readOnly", "yes").isUndefined());
        QVERIFY(write("count", "placeholderText", "x").isUndefined());
        QVERIFY(write("pick", "readOnly", true).isUndefined());
        QVERIFY(write("grid", "columns", QJsonArray{"A", "B", "C"}).isNull());
        QVERIFY(write("grid", "rows", QJsonArray{QJsonArray{"1", "2", "3"}, QJsonArray{"x"}}).isNull());
        QCOMPARE(read("grid", "rows"), QJsonValue(QJsonArray{QJsonArray{"1", "2", "3"}, QJsonArray{"x", "", ""}}));
        QCOMPARE(read("grid", "columns"), QJsonValue(QJsonArray{"A", "B", "C"}));
        QVERIFY(write("grid", "rows", QJsonArray{QJsonArray{"1", "2", "3", "4"}}).isUndefined());
        QVERIFY(write("grid", "rows", QJsonArray{"flat"}).isUndefined());
        QVERIFY(write("grid", "text", "x").isUndefined());
        auto *grid = form.window()->findChild<QTableWidget *>("grid");
        emit grid->cellClicked(1, 2);
        QVERIFY(write("rows", "currentRow", 0).isNull());
        QVERIFY(write("rows", "items", QJsonArray{"Ż"}).isNull());
        QCOMPARE(read("rows", "items"), QJsonValue(QJsonArray{"Ż"}));
        QCOMPARE(read("rows", "currentRow"), QJsonValue(-1));

        QVERIFY(write("pages", "currentIndex", 0).isNull());
        QCOMPARE(events.last()["handler"].toString(), "Choices.pages_CurrentChanged");
        QCOMPARE(events.last()["args"].toArray(), QJsonArray{0});
        events.removeLast();
        // value 10, index 0, cleared (-1) and repopulated (0), cell (1, 2), list row 0, cleared (-1).
        QCOMPARE(events.size(), 7);
        QCOMPARE(events[4]["handler"].toString(), "Choices.grid_CellClicked");
        QCOMPARE(events[4]["args"].toArray(), (QJsonArray{1, 2}));
        QCOMPARE(events[5]["handler"].toString(), "Choices.rows_CurrentRowChanged");
        QCOMPARE(events[5]["args"].toArray(), QJsonArray{0});
        QCOMPARE(events[6]["args"].toArray(), QJsonArray{-1});
        QCOMPARE(events[0]["handler"].toString(), "Choices.count_ValueChanged");
        QCOMPARE(events[0]["args"].toArray(), QJsonArray{10});
        QCOMPARE(events[1]["args"].toArray(), QJsonArray{0});
        QCOMPARE(events[2]["args"].toArray(), QJsonArray{-1});
        QCOMPARE(events[3]["args"].toArray(), QJsonArray{0});

        QProcess child;
        child.setStandardInputFile(QFINDTESTDATA("Choices.ui"));
        child.start(QCoreApplication::applicationDirPath() + "/qtf-preview", {"--render", "-"});
        QVERIFY(child.waitForFinished(5000));
        QCOMPARE(child.exitCode(), 0);
        const auto rendered = QJsonDocument::fromJson(child.readAll()).object()["widgets"].toArray();
        QCOMPARE(rendered.size(), 11);
        bool nested = false;
        for (auto w : rendered)
            if (w.toObject()["name"] == "inside")
                nested = w.toObject()["parent"] == "box" && w.toObject()["x"].toInt() == 188;
        QVERIFY(nested);
        QHash<QString, bool> hidden;
        for (auto w : rendered) hidden[w.toObject()["name"].toString()] = w.toObject()["hidden"].toBool();
        QVERIFY(hidden["general"] && !hidden["network"] && !hidden["host"]); // currentIndex 1
    }

    void layouts() {
        QProcess child;
        child.start(QCoreApplication::applicationDirPath() + "/qtf-preview", {"--render", "-"});
        child.write(R"(<ui version="4.0"><widget class="QWidget" name="Main">
          <property name="geometry"><rect><x>0</x><y>0</y><width>300</width><height>200</height></rect></property>
          <layout class="QVBoxLayout" name="v">
           <item><widget class="QPushButton" name="first"><property name="geometry"><rect><x>200</x><y>150</y><width>10</width><height>10</height></rect></property></widget></item>
           <item><widget class="QGroupBox" name="box"><layout class="QGridLayout" name="g">
             <item row="0" column="1"><widget class="QLabel" name="right"/></item>
             <item row="1" column="0"><widget class="QLabel" name="below"/></item>
           </layout></widget></item>
          </layout></widget></ui>)");
        child.closeWriteChannel();
        QVERIFY(child.waitForFinished(5000));
        QCOMPARE(child.exitCode(), 0);
        QHash<QString, QJsonObject> at;
        for (auto w : QJsonDocument::fromJson(child.readAll()).object()["widgets"].toArray())
            at[w.toObject()["name"].toString()] = w.toObject();
        // The layout, not the stored geometry, places the button: full width, at the top.
        QVERIFY(at["first"]["width"].toInt() > 250);
        QVERIFY(at["first"]["y"].toInt() < 20);
        QVERIFY(at["box"]["y"].toInt() > at["first"]["y"].toInt());
        QVERIFY(at["right"]["x"].toInt() > at["below"]["x"].toInt());
        QVERIFY(at["below"]["y"].toInt() > at["right"]["y"].toInt());
    }

    void windowConstraints() {
        QProcess child;
        child.start(QCoreApplication::applicationDirPath() + "/qtf-preview", {"--render", "-"});
        child.write(R"(<ui><widget class="QWidget">
          <property name="windowTitle"><string>Reader &amp; Writer</string></property>
          <property name="geometry"><rect><x>0</x><y>0</y><width>120</width><height>420</height></rect></property>
          <property name="minimumSize"><size><width>240</width><height>0</height></size></property>
          <property name="maximumSize"><size><width>16777215</width><height>300</height></size></property>
        </widget></ui>)");
        child.closeWriteChannel();
        QVERIFY(child.waitForFinished(5000));
        QCOMPARE(child.exitCode(), 0);
        auto result = QJsonDocument::fromJson(child.readAll()).object();
        QCOMPARE(result["windowTitle"].toString(), "Reader & Writer");
        QCOMPARE(result["width"].toInt(), 240);
        QCOMPARE(result["height"].toInt(), 300);
    }

    void unsafePreview() {
        for (auto markup : {"<!DOCTYPE ui><ui><widget class='QWidget'/></ui>",
                            "<ui><widget class='QWidget'><widget class='MyPlugin'/></widget></ui>",
                            "<ui><widget class='QWidget'><property name='minimumSize'><size><width>99999</width><height>1</height></size></property></widget></ui>"}) {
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

#include <QApplication>
#include <QBuffer>
#include <QBoxLayout>
#include <QCheckBox>
#include <QGridLayout>
#include <QComboBox>
#include <QGroupBox>
#include <QProgressBar>
#include <QSpinBox>
#include <QElapsedTimer>
#include <QFile>
#include <QImage>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QTabWidget>
#include <QTableWidget>
#include <QPushButton>
#include <QTextEdit>
#include <QXmlStreamReader>
#include <memory>

namespace {
constexpr int maxBytes = 2 * 1024 * 1024;

// Unlike the trusted runtime, never feed workspace XML to a plugin-aware loader.
// Construct only built-in widgets, ignoring resources, connections and rich text.
class Preview {
    QXmlStreamReader xml;
    QList<QWidget *> widgets;
    std::unique_ptr<QWidget> root;
    int pendingIndex = -2;

    void property(QWidget *widget) {
        const auto key = xml.attributes().value("name").toString();
        while (xml.readNextStartElement()) {
            auto type = xml.name();
            if (key == "geometry" && type == u"rect") {
                QRect rect;
                while (xml.readNextStartElement()) {
                    auto field = xml.name().toString();
                    bool ok;
                    int n = xml.readElementText().toInt(&ok);
                    if (!ok || n < -4096 || n > 4096) {
                        xml.raiseError("Preview geometry outside supported range");
                        return;
                    }
                    if (field == "x") rect.moveLeft(n);
                    if (field == "y") rect.moveTop(n);
                    if (field == "width") rect.setWidth(n);
                    if (field == "height") rect.setHeight(n);
                }
                widget->setGeometry(rect);
            } else if (widget == root.get() && type == u"size" &&
                       (key == "minimumSize" || key == "maximumSize")) {
                const bool minimum = key == "minimumSize";
                QSize size;
                while (xml.readNextStartElement()) {
                    const auto field = xml.name().toString();
                    bool ok;
                    const int value = xml.readElementText().toInt(&ok);
                    if (!ok || value < (minimum ? 0 : 1) || value > (minimum ? 4096 : QWIDGETSIZE_MAX)) {
                        xml.raiseError("Preview size constraint outside supported range");
                        return;
                    }
                    if (field == "width") size.setWidth(value);
                    if (field == "height") size.setHeight(value);
                }
                if (!size.isValid()) xml.raiseError("Incomplete window size constraint");
                else if (minimum) widget->setMinimumSize(size);
                else widget->setMaximumSize(size);
            } else if (type == u"number" && (key == "value" || key == "minimum" || key == "maximum" || key == "currentIndex" || key == "currentRow")) {
                bool ok;
                const int n = xml.readElementText().toInt(&ok);
                if (!ok) {
                    xml.raiseError("Invalid number");
                    return;
                }
                if ((key == "currentIndex" && (qobject_cast<QComboBox *>(widget) || qobject_cast<QTabWidget *>(widget))) ||
                    (key == "currentRow" && qobject_cast<QListWidget *>(widget)))
                    pendingIndex = n; // Items follow the properties; select afterwards.
                else if (qobject_cast<QSpinBox *>(widget) || qobject_cast<QProgressBar *>(widget))
                    widget->setProperty(key.toLatin1(), n);
            } else if (type == u"bool" && (key == "enabled" || key == "checked" || key == "visible")) {
                bool on = xml.readElementText() == "true";
                if (key == "enabled") widget->setEnabled(on);
                if (key == "visible" && !on) widget->hide();
                if (key == "checked")
                    if (auto box = qobject_cast<QCheckBox *>(widget)) box->setChecked(on);
            } else if (type == u"string" && key == "placeholderText" &&
                       (qobject_cast<QLineEdit *>(widget) || qobject_cast<QTextEdit *>(widget))) {
                widget->setProperty("placeholderText", xml.readElementText().left(4096));
            } else if (type == u"bool" && key == "readOnly" && (qobject_cast<QLineEdit *>(widget) ||
                       qobject_cast<QTextEdit *>(widget) || qobject_cast<QSpinBox *>(widget))) {
                widget->setProperty("readOnly", xml.readElementText() == "true");
            } else if (type == u"string" && key == "title" && qobject_cast<QGroupBox *>(widget)) {
                static_cast<QGroupBox *>(widget)->setTitle(xml.readElementText().left(4096));
            } else if (type == u"string" && (key == "text" || key == "plainText" || key == "windowTitle")) {
                auto value = xml.readElementText().left(4096);
                if (key == "windowTitle") widget->setWindowTitle(value);
                else if (auto edit = qobject_cast<QTextEdit *>(widget)) edit->setPlainText(value);
                else widget->setProperty("text", value);
            } else xml.skipCurrentElement();
        }
    }

    // <item><property name="text"><string>..</string></property></item>
    void item(QWidget *owner) {
        QString text;
        while (xml.readNextStartElement()) {
            if (xml.name() == u"property" && xml.attributes().value("name") == u"text")
                while (xml.readNextStartElement())
                    if (xml.name() == u"string") text = xml.readElementText().left(4096);
                    else xml.skipCurrentElement();
            else xml.skipCurrentElement();
        }
        if (auto combo = qobject_cast<QComboBox *>(owner); combo && combo->count() < 10000) combo->addItem(text);
        if (auto list = qobject_cast<QListWidget *>(owner); list && list->count() < 10000) list->addItem(text);
    }

    // Designer order: <row>s, <column>s, then <item row= column=> cells.
    void cellEntry(QTableWidget *t) {
        const auto tag = xml.name().toString();
        const int r = xml.attributes().value("row").toInt(), c = xml.attributes().value("column").toInt();
        QString text;
        while (xml.readNextStartElement()) {
            if (xml.name() == u"property" && xml.attributes().value("name") == u"text")
                while (xml.readNextStartElement())
                    if (xml.name() == u"string") text = xml.readElementText().left(4096);
                    else xml.skipCurrentElement();
            else xml.skipCurrentElement();
        }
        if (tag == "row" && t->rowCount() < 10000) t->setRowCount(t->rowCount() + 1);
        if (tag == "column" && t->columnCount() < 1000) {
            t->setColumnCount(t->columnCount() + 1);
            t->setHorizontalHeaderItem(t->columnCount() - 1, new QTableWidgetItem(text));
        }
        if (tag == "item" && r >= 0 && c >= 0 && r < t->rowCount() && c < t->columnCount())
            t->setItem(r, c, new QTableWidgetItem(text));
    }

    // One vertical, horizontal or grid layout of widgets; nested layouts and spacers are Designer's.
    void layout(QWidget *owner, int depth) {
        const auto kind = xml.attributes().value("class");
        QLayout *box;
        QGridLayout *grid = nullptr;
        if (kind == u"QVBoxLayout") box = new QVBoxLayout(owner);
        else if (kind == u"QHBoxLayout") box = new QHBoxLayout(owner);
        else if (kind == u"QGridLayout") box = grid = new QGridLayout(owner);
        else return xml.raiseError("Unsupported layout, use Qt Designer");
        while (xml.readNextStartElement()) {
            if (xml.name() != u"item") {
                xml.skipCurrentElement();
                continue;
            }
            const int row = xml.attributes().value("row").toInt(), column = xml.attributes().value("column").toInt();
            while (xml.readNextStartElement()) {
                if (xml.name() != u"widget") return xml.raiseError("Nested layouts and spacers: use Qt Designer");
                const auto before = widgets.size();
                add(owner, depth + 1);
                if (xml.hasError() || widgets.size() <= before) return;
                if (grid) grid->addWidget(widgets[before], row, column);
                else static_cast<QBoxLayout *>(box)->addWidget(widgets[before]);
            }
        }
    }

    void add(QWidget *parent, int depth) {
        if (depth > 32 || widgets.size() >= 512) {
            xml.raiseError("Too many widgets for preview");
            return;
        }
        auto type = xml.attributes().value("class");
        QWidget *w;
        if (type == u"QWidget") w = new QWidget(parent);
        else if (parent && type == u"QPushButton") w = new QPushButton(parent);
        else if (parent && type == u"QLineEdit") w = new QLineEdit(parent);
        else if (parent && type == u"QTextEdit") w = new QTextEdit(parent);
        else if (parent && type == u"QCheckBox") w = new QCheckBox(parent);
        else if (parent && type == u"QComboBox") w = new QComboBox(parent);
        else if (parent && type == u"QSpinBox") w = new QSpinBox(parent);
        else if (parent && type == u"QProgressBar") w = new QProgressBar(parent);
        else if (parent && type == u"QListWidget") w = new QListWidget(parent);
        else if (parent && type == u"QTableWidget") w = new QTableWidget(parent);
        else if (parent && type == u"QGroupBox") w = new QGroupBox(parent);
        else if (parent && type == u"QTabWidget") w = new QTabWidget(parent);
        else if (parent && type == u"QLabel") {
            auto label = new QLabel(parent);
            label->setTextFormat(Qt::PlainText);
            w = label;
        } else {
            xml.raiseError("Unsupported preview class, use Qt Designer");
            return;
        }
        if (!parent) root.reset(w);
        widgets.append(w);
        w->setObjectName(xml.attributes().value("name").toString());
        int index = -2; // currentIndex/currentRow, applied once the entries exist
        QString title;  // tab page title
        while (xml.readNextStartElement()) {
            if (xml.name() == u"property") {
                pendingIndex = -2;
                property(w);
                if (pendingIndex > -2) index = pendingIndex;
            } else if (xml.name() == u"attribute" && xml.attributes().value("name") == u"title") {
                while (xml.readNextStartElement())
                    if (xml.name() == u"string") title = xml.readElementText().left(4096);
                    else xml.skipCurrentElement();
            }
            else if (xml.name() == u"widget") add(w, depth + 1);
            else if (xml.name() == u"item" && (qobject_cast<QComboBox *>(w) || qobject_cast<QListWidget *>(w))) item(w);
            else if (auto t = qobject_cast<QTableWidget *>(w);
                     t && (xml.name() == u"row" || xml.name() == u"column" || xml.name() == u"item")) cellEntry(t);
            else if (xml.name() == u"layout") layout(w, depth);
            else xml.skipCurrentElement();
        }
        if (auto tabs = qobject_cast<QTabWidget *>(parent)) tabs->addTab(w, title);
        if (index > -2) {
            if (auto combo = qobject_cast<QComboBox *>(w)) combo->setCurrentIndex(index);
            if (auto list = qobject_cast<QListWidget *>(w)) list->setCurrentRow(index);
            if (auto tabs = qobject_cast<QTabWidget *>(w)) tabs->setCurrentIndex(index);
        }
    }

public:
    bool load(const QByteArray &ui) {
        if (ui.size() > maxBytes) return false;
        xml.addData(ui);
        while (!xml.atEnd()) {
            if (xml.readNext() == QXmlStreamReader::DTD) xml.raiseError("DTD not allowed");
            if (!xml.isStartElement()) continue;
            if (xml.name() != u"ui") return false;
            while (xml.readNextStartElement()) {
                if (xml.name() == u"widget" && !root) add(nullptr, 0);
                else xml.skipCurrentElement();
            }
        }
        if (xml.hasError()) qCritical() << xml.errorString();
        return root && !xml.hasError();
    }

    void show() { root->show(); }

    bool render(QElapsedTimer &timer) {
        const auto dpr = root->devicePixelRatioF();
        if (dpr <= 0 || dpr > 4 || root->width() * root->height() * dpr * dpr > 16000000)
            return false;
        // Apply layouts without showing the window.
        for (auto *w : widgets)
            if (w->layout()) w->layout()->activate();
        QImage canvas(root->size() * dpr, QImage::Format_ARGB32_Premultiplied);
        if (canvas.isNull()) return false;
        canvas.setDevicePixelRatio(dpr);
        canvas.fill(Qt::transparent);
        root->render(&canvas);

        QJsonArray bounds;
        for (auto *w : widgets) {
            if (w == root.get()) continue;
            auto p = w->mapTo(root.get(), QPoint());
            bounds.append(QJsonObject{
                {"name", w->objectName()}, {"parent", w->parentWidget()->objectName()},
                {"x", p.x()}, {"y", p.y()}, {"width", w->width()}, {"height", w->height()},
                {"hidden", !w->isVisibleTo(root.get())}, {"fontHeight", w->fontMetrics().height()}});
        }
        QBuffer png;
        png.open(QIODevice::WriteOnly);
        if (!canvas.save(&png, "PNG")) return false;
        QJsonObject result{
            {"png", QString::fromLatin1(png.data().toBase64())},
            {"windowTitle", root->windowTitle()},
            {"width", root->width()}, {"height", root->height()}, {"dpr", dpr},
            {"widgets", bounds}, {"elapsedMs", timer.elapsed()}};
        auto bytes = QJsonDocument(result).toJson(QJsonDocument::Compact);
        return fwrite(bytes.constData(), 1, bytes.size(), stdout) == size_t(bytes.size());
    }
};
}

int main(int argc, char **argv) {
    QElapsedTimer timer;
    timer.start();
    QApplication app(argc, argv);
    auto args = app.arguments().mid(1);
    if (args == QStringList{"--qpa-name"}) // Which display backend Qt picks here (wayland, xcb...).
        return puts(qPrintable(QGuiApplication::platformName())) < 0;
    bool render = args.value(0) == "--render";
    if (render) args.removeFirst();
    QFile input(args.value(0));
    Preview preview;
    if (args.size() != 1 || !(args.first() == "-" ? input.open(stdin, QIODevice::ReadOnly)
                                                  : input.open(QIODevice::ReadOnly)) ||
        !preview.load(input.read(maxBytes + 1))) {
        qCritical("Expected qtf-preview [--render] UI (max 2 MiB, built-in absolute widgets only)");
        return 2;
    }
    if (render) return preview.render(timer) ? 0 : 1;
    preview.show();
    return app.exec();
}

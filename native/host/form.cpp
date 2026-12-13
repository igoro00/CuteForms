#include "form.h"
#include <cmath>
#include <QCheckBox>
#include <QComboBox>
#include <QGroupBox>
#include <QProgressBar>
#include <QSpinBox>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QTabWidget>
#include <QTableWidget>
#include <QPushButton>
#include <QSet>
#include <QScrollBar>
#include <QTextCursor>
#include <QTextEdit>
#include <QUiLoader>
#include <QXmlStreamReader>

namespace {
class Loader : public QUiLoader {
public:
    QHash<QString, QWidget *> controls;
    QSet<QString> assigned;
    bool valid = true;

    QWidget *createWidget(const QString &type, QWidget *parent, const QString &name) override {
        auto w = QUiLoader::createWidget(type, parent, name);
        if (!w || name.isEmpty() || assigned.contains(name) || (!parent && type != "QWidget"))
            valid = false;
        assigned.insert(name);
        // Only .ui declarations are addressable, never Qt's internal children.
        if (type == "QPushButton" || type == "QCheckBox" || type == "QTextEdit" ||
            type == "QLabel" || type == "QLineEdit" || type == "QComboBox" ||
            type == "QSpinBox" || type == "QProgressBar" || type == "QListWidget" ||
            type == "QTableWidget" || type == "QGroupBox" || type == "QTabWidget")
            controls.insert(name, w);
        return w;
    }
};

bool bindSignal(QWidget *widget, const QJsonObject &binding, const Form::Dispatch &dispatch, const QString &formId) {
    auto signal = binding["signal"].toString();
    auto notify = [dispatch, binding, formId](QJsonArray args) {
        dispatch({{"widget", binding["widget"]}, {"handler", binding["handler"]},
                  {"signal", binding["signal"]}, {"args", args}, {"formId", formId}});
    };
    if (auto button = qobject_cast<QPushButton *>(widget); button && signal == "clicked(bool)")
        QObject::connect(button, &QPushButton::clicked, button, [notify](bool on) { notify({on}); });
    else if (auto box = qobject_cast<QCheckBox *>(widget); box && signal == "toggled(bool)")
        QObject::connect(box, &QCheckBox::toggled, box, [notify](bool on) { notify({on}); });
    else if (auto edit = qobject_cast<QLineEdit *>(widget); edit && signal == "textChanged(QString)")
        QObject::connect(edit, &QLineEdit::textChanged, edit, [notify](const QString &s) { notify({s}); });
    else if (auto area = qobject_cast<QTextEdit *>(widget); area && signal == "textChanged()")
        QObject::connect(area, &QTextEdit::textChanged, area, [notify] { notify({}); });
    else if (auto combo = qobject_cast<QComboBox *>(widget); combo && signal == "currentIndexChanged(int)")
        QObject::connect(combo, &QComboBox::currentIndexChanged, combo, [notify](int i) { notify({i}); });
    else if (auto tabs = qobject_cast<QTabWidget *>(widget); tabs && signal == "currentChanged(int)")
        QObject::connect(tabs, &QTabWidget::currentChanged, tabs, [notify](int i) { notify({i}); });
    else if (auto table = qobject_cast<QTableWidget *>(widget); table && signal == "cellClicked(int,int)")
        QObject::connect(table, &QTableWidget::cellClicked, table, [notify](int r, int c) { notify({r, c}); });
    else if (auto list = qobject_cast<QListWidget *>(widget); list && signal == "currentRowChanged(int)")
        QObject::connect(list, &QListWidget::currentRowChanged, list, [notify](int row) { notify({row}); });
    else if (auto spin = qobject_cast<QSpinBox *>(widget); spin && signal == "valueChanged(int)")
        QObject::connect(spin, &QSpinBox::valueChanged, spin, [notify](int v) { notify({v}); });
    else return false;
    return true;
}
}

bool Form::load(const QString &uiPath, const QString &eventsPath, const Dispatch &dispatch) {
    QFile ui(uiPath), events(eventsPath);
    if (!ui.open(QIODevice::ReadOnly) || !events.open(QIODevice::ReadOnly)) return false;
    QXmlStreamReader xml(&ui);
    while (!xml.atEnd())
        if (xml.readNext() == QXmlStreamReader::DTD) return false;
    if (xml.hasError() || !ui.seek(0)) return false;

    Loader loader;
    loader.clearPluginPaths();
    root.reset(loader.load(&ui));
    auto data = QJsonDocument::fromJson(events.readAll()).object();
    if (!root || !loader.valid || data["schemaVersion"] != 1 || !data["bindings"].isArray())
        return false;
    controls = loader.controls;
    QSet<QPair<QString, QString>> bound;
    for (auto item : data["bindings"].toArray()) {
        auto b = item.toObject();
        auto name = b["widget"].toString();
        auto key = qMakePair(name, b["signal"].toString());
        if (bound.contains(key) || b["handler"].toString().isEmpty() ||
            !bindSignal(controls.value(name), b, dispatch, id)) return false;
        bound.insert(key);
    }
    return true;
}

QJsonValue Form::invoke(const QJsonObject &p) {
    auto area = qobject_cast<QTextEdit *>(controls.value(p["widget"].toString()));
    auto args = p["args"].toArray();
    if (!area || p["method"] != "appendText" || args.size() != 1 || !args[0].isString())
        return QJsonValue::Undefined;
    // Plain text at the end, then keep the end visible like a log.
    QTextCursor cursor(area->document());
    cursor.movePosition(QTextCursor::End);
    cursor.insertText(args[0].toString());
    area->verticalScrollBar()->setValue(area->verticalScrollBar()->maximum());
    return QJsonValue::Null;
}

QJsonValue Form::access(const QJsonObject &p, bool write) {
    auto widget = controls.value(p["widget"].toString());
    auto key = p["property"].toString();
    auto value = p["value"];
    if (!widget) return QJsonValue::Undefined;
    const auto combo = qobject_cast<QComboBox *>(widget);
    const auto list = qobject_cast<QListWidget *>(widget);
    const auto table = qobject_cast<QTableWidget *>(widget);
    const auto tabs = qobject_cast<QTabWidget *>(widget);
    auto strings = [](const QJsonValue &v, QStringList &out) {
        if (!v.isArray()) return false;
        for (auto s : v.toArray()) {
            if (!s.isString()) return false;
            out << s.toString();
        }
        return true;
    };
    auto cell = [table](int r, int c) {
        auto *item = table->item(r, c);
        return item ? item->text() : QString();
    };
    const bool ranged = qobject_cast<QSpinBox *>(widget) || qobject_cast<QProgressBar *>(widget);
    if ((ranged && (key == "value" || key == "minimum" || key == "maximum")) || ((combo || tabs) && key == "currentIndex") ||
        (list && key == "currentRow")) {
        // Integers only: reject fractions and values outside int.
        const double n = value.toDouble();
        if (write && (!value.isDouble() || n != std::trunc(n) || std::abs(n) > 2147483647))
            return QJsonValue::Undefined;
        if (!write) return widget->property(key.toLatin1()).toInt();
        widget->setProperty(key.toLatin1(), int(n));
    } else if ((combo || list) && key == "items") {
        if (!write) {
            QJsonArray items;
            for (int i = 0; i < (combo ? combo->count() : list->count()); ++i)
                items.append(combo ? combo->itemText(i) : list->item(i)->text());
            return items;
        }
        QStringList items;
        for (auto item : value.toArray()) {
            if (!item.isString()) return QJsonValue::Undefined;
            items << item.toString();
        }
        if (!value.isArray()) return QJsonValue::Undefined;
        if (combo) {
            combo->clear();
            combo->addItems(items);
        } else {
            list->clear();
            list->addItems(items);
        }
    } else if (tabs && key == "tabs") {
        QStringList titles;
        if (!write) {
            QJsonArray out;
            for (int i = 0; i < tabs->count(); ++i) out.append(tabs->tabText(i));
            return out;
        }
        // Pages hold designed controls, so code may rename but not add or remove them.
        if (!strings(value, titles) || titles.size() != tabs->count()) return QJsonValue::Undefined;
        for (int i = 0; i < titles.size(); ++i) tabs->setTabText(i, titles[i]);
    } else if (table && key == "columns") {
        QStringList headers;
        if (!write) {
            QJsonArray out;
            for (int c = 0; c < table->columnCount(); ++c) {
                auto *h = table->horizontalHeaderItem(c);
                out.append(h ? h->text() : QString());
            }
            return out;
        }
        if (!strings(value, headers)) return QJsonValue::Undefined;
        table->setColumnCount(headers.size());
        table->setHorizontalHeaderLabels(headers);
    } else if (table && key == "rows") {
        if (!write) {
            QJsonArray rows;
            for (int r = 0; r < table->rowCount(); ++r) {
                QJsonArray row;
                for (int c = 0; c < table->columnCount(); ++c) row.append(cell(r, c));
                rows.append(row);
            }
            return rows;
        }
        if (!value.isArray()) return QJsonValue::Undefined;
        QList<QStringList> rows;
        for (auto r : value.toArray()) {
            QStringList row;
            if (!strings(r, row) || row.size() > table->columnCount()) return QJsonValue::Undefined;
            rows << row;
        }
        table->clearContents();
        table->setRowCount(rows.size());
        for (int r = 0; r < rows.size(); ++r)
            for (int c = 0; c < rows[r].size(); ++c) table->setItem(r, c, new QTableWidgetItem(rows[r][c]));
    } else if (key == "toolTip" || ((key == "placeholderText" || key == "readOnly") &&
               (qobject_cast<QLineEdit *>(widget) || qobject_cast<QTextEdit *>(widget) ||
                (key == "readOnly" && qobject_cast<QSpinBox *>(widget))))) {
        const bool flag = key == "readOnly";
        if (write && (flag ? !value.isBool() : !value.isString())) return QJsonValue::Undefined;
        if (!write) return QJsonValue::fromVariant(widget->property(key.toLatin1()));
        widget->setProperty(key.toLatin1(), value.toVariant());
    } else if (key == "text" && (combo || list || table || tabs || ranged)) {
        return QJsonValue::Undefined;
    } else if (key == "text") {
        if (write && !value.isString()) return QJsonValue::Undefined;
        if (auto area = qobject_cast<QTextEdit *>(widget)) {
            if (!write) return area->toPlainText();
            area->setPlainText(value.toString());
        } else {
            // A group box's text is its title.
            const char *name = qobject_cast<QGroupBox *>(widget) ? "title" : "text";
            if (!write) return widget->property(name).toString();
            widget->setProperty(name, value.toString());
        }
    } else {
        if (write && !value.isBool()) return QJsonValue::Undefined;
        if (key == "enabled") {
            if (!write) return widget->isEnabled();
            widget->setEnabled(value.toBool());
        } else if (key == "visible") {
            if (!write) return widget->isVisible();
            widget->setVisible(value.toBool());
        } else if (auto box = qobject_cast<QCheckBox *>(widget); box && key == "checked") {
            if (!write) return box->isChecked();
            box->setChecked(value.toBool());
        } else return QJsonValue::Undefined;
    }
    return QJsonValue::Null;
}

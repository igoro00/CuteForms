#include "form.h"
#include <QCheckBox>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QLabel>
#include <QLineEdit>
#include <QPushButton>
#include <QSet>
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
            type == "QLabel" || type == "QLineEdit")
            controls.insert(name, w);
        return w;
    }
};

bool bindSignal(QWidget *widget, const QJsonObject &binding, const Form::Dispatch &dispatch) {
    auto signal = binding["signal"].toString();
    auto notify = [dispatch, binding](QJsonArray args) {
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
            !bindSignal(controls.value(name), b, dispatch)) return false;
        bound.insert(key);
    }
    return true;
}

QJsonValue Form::access(const QJsonObject &p, bool write) {
    auto widget = controls.value(p["widget"].toString());
    auto key = p["property"].toString();
    auto value = p["value"];
    if (!widget) return QJsonValue::Undefined;
    if (key == "text") {
        if (write && !value.isString()) return QJsonValue::Undefined;
        if (auto area = qobject_cast<QTextEdit *>(widget)) {
            if (!write) return area->toPlainText();
            area->setPlainText(value.toString());
        } else {
            if (!write) return widget->property("text").toString();
            widget->setProperty("text", value.toString());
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

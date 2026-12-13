#pragma once

#include <QHash>
#include <QJsonObject>
#include <QWidget>
#include <functional>
#include <memory>

class Form {
public:
    explicit Form(QString id = "main-1") : id(std::move(id)) {}
    const QString id; // formId on the wire
    using Dispatch = std::function<void(QJsonObject)>;
    bool load(const QString &ui, const QString &events, const Dispatch &dispatch);
    QWidget *window() const { return root.get(); }
    // Null on successful write, undefined on invalid target, property or type.
    QJsonValue access(const QJsonObject &params, bool write);
    // Allowlisted operations (widget.invoke); undefined if not allowed.
    QJsonValue invoke(const QJsonObject &params);

private:
    QHash<QString, QWidget *> controls;
    std::unique_ptr<QWidget> root;
};

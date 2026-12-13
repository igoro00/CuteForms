#pragma once

#include <QHash>
#include <QJsonObject>
#include <QWidget>
#include <functional>
#include <memory>

inline constexpr auto formId = "main-1";

class Form {
public:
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

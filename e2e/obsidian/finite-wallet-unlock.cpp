// Synthetic bench wallet only. No passwords or derived keys on argv/stdout.
// KDE kwallet-pam v6.7.3 pam_kwallet.c: KWALLET_PAM_KEYSIZE/SALTSIZE=56,
// ITERATIONS=50000, PBKDF2-HMAC-SHA512. KDE kwallet v6.28.0 exposes pamOpen
// through org.kde.KWallet and opens the same prehashed backend key.
// https://github.com/KDE/kwallet-pam/blob/v6.7.3/pam_kwallet.c
// https://github.com/KDE/kwallet/blob/v6.28.0/src/runtime/ksecretd/ksecretd.cpp
#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDBusConnection>
#include <QDBusConnectionInterface>
#include <QDBusMessage>
#include <QDBusReply>
#include <QElapsedTimer>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPasswordDigestor>
#include <QSaveFile>
#include <QThread>
#include <cstdio>
#include <stdexcept>

static QJsonObject receipt;
static QString receiptPath;
static void saveReceipt() {
    QSaveFile file(receiptPath);
    if (!file.open(QIODevice::WriteOnly) || file.write(QJsonDocument(receipt).toJson()) < 0 || !file.commit())
        throw std::runtime_error("cannot persist wallet preflight receipt");
    QFile::setPermissions(receiptPath, QFileDevice::ReadOwner | QFileDevice::WriteOwner);
}
static void require(bool ok, const char *reason) { if (!ok) throw std::runtime_error(reason); }
static QByteArray readPrivate(const QString &path) {
    QFile file(path);
    require(file.open(QIODevice::ReadOnly), "cannot read synthetic wallet input");
    require((QFileInfo(file).permissions() & (QFileDevice::ReadGroup | QFileDevice::WriteGroup | QFileDevice::ReadOther | QFileDevice::WriteOther)) == 0,
            "synthetic wallet input is not private");
    return file.readAll();
}
static QDBusMessage call(const QString &service, const QString &path, const QString &interface, const QString &method, const QVariantList &args = {}) {
    auto msg = QDBusMessage::createMethodCall(service, path, interface, method);
    msg.setArguments(args);
    auto reply = QDBusConnection::sessionBus().call(msg, QDBus::Block, 10000);
    if (reply.type() == QDBusMessage::ErrorMessage) throw std::runtime_error(("D-Bus " + method + " failed: " + reply.errorName()).toStdString());
    return reply;
}
static bool walletBool(const QString &method, bool backend = false) {
    const auto result = call(backend ? "org.kde.ksecretd" : "org.kde.kwalletd6", backend ? "/ksecretd" : "/modules/kwalletd6", "org.kde.KWallet", method,
                             method == "isOpen" ? QVariantList{QStringLiteral("kdewallet")} : QVariantList{});
    require(result.arguments().size() == 1 && result.arguments()[0].metaType().id() == QMetaType::Bool,
            "wallet query did not return a boolean");
    return result.arguments()[0].toBool();
}
int main(int argc, char **argv) {
    QCoreApplication app(argc, argv);
    if (argc != 4) { std::fprintf(stderr, "usage: finite-wallet-unlock unlock|verify BENCH_ROOT RECEIPT\n"); return 2; }
    const QString mode = QString::fromLocal8Bit(argv[1]), root = QFileInfo(QString::fromLocal8Bit(argv[2])).canonicalFilePath();
    receiptPath = QString::fromLocal8Bit(argv[3]);
    receipt = QJsonObject{{"mode", mode}, {"passed", false}, {"unlockSubmitted", false}};
    try {
        require(mode == "unlock" || mode == "verify", "invalid wallet preflight mode");
        require(!root.isEmpty() && root.endsWith("/yaos-bench"), "invalid isolated bench root");
        const QString config = QFileInfo(qEnvironmentVariable("XDG_CONFIG_HOME")).canonicalFilePath();
        const QString data = QFileInfo(qEnvironmentVariable("XDG_DATA_HOME")).canonicalFilePath();
        require(config.startsWith(root + "/keyrings/") && data.startsWith(root + "/keyrings/"), "wallet XDG paths are not isolated");
        require(QFileInfo(receiptPath).absolutePath().startsWith(root + "/results/"), "wallet receipt escaped bench results");
        require(QDBusConnection::sessionBus().isConnected(), "private session bus unavailable");
        auto bus = QDBusConnection::sessionBus().interface();
        if (mode == "unlock") {
            // Exactly one startup mechanism: D-Bus activation. Do not launch a
            // competing kwalletd6 process and then query an unowned service.
            const auto started = call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "StartServiceByName",
                                      {QStringLiteral("org.kde.kwalletd6"), uint(0)});
            receipt["activationResult"] = int(started.arguments().value(0).toUInt());
        }
        const QStringList services{"org.kde.kwalletd6", "org.kde.ksecretd", "org.freedesktop.secrets"};
        QElapsedTimer ready; ready.start();
        for (;;) {
            bool all = true;
            for (const auto &name : services) {
                const auto registered = bus->isServiceRegistered(name); // nonactivating
                if (!registered.isValid() || !registered.value()) all = false;
            }
            if (all) break;
            require(ready.elapsed() < 10000, "wallet services did not register on private bus");
            QThread::msleep(50);
        }
        QJsonArray owners;
        for (const auto &service : services) {
            const auto pid = bus->servicePid(service);
            require(pid.isValid() && pid.value() > 0, "wallet service PID unavailable");
            QFile env(QStringLiteral("/proc/%1/environ").arg(pid.value()));
            require(env.open(QIODevice::ReadOnly), "cannot inspect wallet service isolation");
            const auto variables = env.readAll().split('\0');
            require(variables.contains("XDG_CONFIG_HOME=" + config.toUtf8()) && variables.contains("XDG_DATA_HOME=" + data.toUtf8()),
                    "wallet service escaped isolated XDG directories");
            owners.append(QJsonObject{{"service", service}, {"pid", int(pid.value())}, {"isolated", true}});
        }
        receipt["services"] = owners;
        receipt["isEnabled"] = walletBool("isEnabled");
        require(receipt["isEnabled"].toBool(), "synthetic wallet backend disabled");
        const bool wasOpen = walletBool("isOpen", true);
        receipt["wasOpen"] = wasOpen;
        if (!wasOpen && mode == "unlock") {
            QByteArray password = readPrivate(root + "/keys/keyring-session.pass");
            if (password.endsWith('\n')) password.chop(1);
            if (password.endsWith('\r')) password.chop(1);
            require(!password.isEmpty() && !password.contains('\0'), "invalid synthetic password file");
            const QByteArray salt = readPrivate(data + "/kwalletd/kdewallet.salt");
            require(salt.size() == 56, "unexpected synthetic wallet salt size");
            QByteArray key = QPasswordDigestor::deriveKeyPbkdf2(QCryptographicHash::Sha512, password, salt, 50000, 56);
            password.fill('\0');
            require(key.size() == 56, "synthetic wallet key derivation failed");
            // A supported KDE PAM API; key stays in this process and the private
            // D-Bus message, never a subprocess argument or diagnostics file.
            const auto pam = call("org.kde.ksecretd", "/ksecretd", "org.kde.KWallet", "pamOpen", {QStringLiteral("kdewallet"), key, 0});
            receipt["pamReplyArguments"] = pam.arguments().size();
            if (!pam.arguments().isEmpty() && pam.arguments()[0].canConvert<int>()) receipt["pamResult"] = pam.arguments()[0].toInt();
            key.fill('\0');
            receipt["unlockSubmitted"] = true;
        }
        QElapsedTimer unlocked; unlocked.start();
        while (!walletBool("isOpen", true)) {
            if (mode != "unlock" || unlocked.elapsed() >= 10000) {
                const auto backendOpen = call("org.kde.ksecretd", "/ksecretd", "org.kde.KWallet", "isOpen", {QStringLiteral("kdewallet")});
                if (!backendOpen.arguments().isEmpty()) receipt["backendOpen"] = backendOpen.arguments()[0].toBool();
                throw std::runtime_error("synthetic encrypted wallet is not open");
            }
            QThread::msleep(50);
        }
        receipt["backendOpen"] = true;
        // KDE 6.28's kwalletd6 isOpen reports its client-handle map, whereas
        // ksecretd isOpen reports the actual unlocked backend. Register the
        // ordinary frontend handle only after proving backend unlock, so this
        // normal open cannot prompt for a password.
        if (mode == "unlock" && !walletBool("isOpen")) {
            const auto frontend = call("org.kde.kwalletd6", "/modules/kwalletd6", "org.kde.KWallet", "open",
                                       {QStringLiteral("kdewallet"), qlonglong(0), QStringLiteral("yaos-finite-preflight")});
            require(frontend.arguments().size() == 1 && frontend.arguments()[0].toInt() >= 0, "frontend wallet handle registration failed");
            receipt["frontendHandleRegistered"] = true;
        }
        require(walletBool("isOpen"), "frontend wallet handle is not open");
        receipt["frontendOpen"] = true;
        receipt["isOpen"] = true;
        receipt["passed"] = true;
        saveReceipt();
        return 0;
    } catch (const std::exception &error) {
        receipt["reason"] = QString::fromLocal8Bit(error.what());
        try { saveReceipt(); } catch (...) {}
        std::fprintf(stderr, "Wallet preflight failed: %s\n", error.what());
        return 1;
    }
}

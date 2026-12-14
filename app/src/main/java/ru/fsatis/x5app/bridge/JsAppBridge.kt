package ru.fsatis.x5app.bridge

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebStorage
import android.widget.Toast
import ru.fsatis.x5app.MainActivity
import ru.fsatis.x5app.net.SessionStore
import ru.fsatis.x5app.sync.SyncScheduler
import ru.fsatis.x5app.sync.SyncState

/**
 * Прикладной мост для страницы дашборда (объект window.X5App в JS):
 * запуск синка, статус, вход/выход из X5 Клуба, экспорт CSV, стирание данных.
 */
class JsAppBridge(private val activity: MainActivity) {

    private val main = Handler(Looper.getMainLooper())

    /** Вход подтверждён кнопкой «Готово» + куки живы (см. SessionStore — куки аналитики не считаются). */
    @JavascriptInterface
    fun hasSession(): Boolean = SessionStore.isActive(activity)

    @JavascriptInterface
    fun openLogin() {
        main.post { activity.startLogin() }
    }

    /** Выход: флаг сессии + все куки x5club.ru. Локальные данные аналитики остаются. */
    @JavascriptInterface
    fun logout() {
        SessionStore.clear(activity)
        main.post {
            Toast.makeText(activity, "Вы вышли из X5 Клуба", Toast.LENGTH_SHORT).show()
            activity.evaluateSessionState()
        }
    }

    @JavascriptInterface
    fun syncNow() {
        SyncScheduler.runNow(activity)
        main.post { Toast.makeText(activity, "Синхронизация запущена", Toast.LENGTH_SHORT).show() }
    }

    @JavascriptInterface
    fun getSyncState(): String = SyncState.toJson()

    @JavascriptInterface
    fun exportCsv(fileName: String, content: String) {
        main.post { activity.exportCsv(fileName, content) }
    }

    /** Стирает IndexedDB/localStorage профиля (данные покупок). Куки входа не трогаем. */
    @JavascriptInterface
    fun eraseData() {
        main.post {
            WebStorage.getInstance().deleteAllData()
            activity.reloadAfterErase()
        }
    }

    @JavascriptInterface
    fun toast(msg: String) {
        main.post { Toast.makeText(activity, msg, Toast.LENGTH_SHORT).show() }
    }

    @JavascriptInterface
    fun appVersion(): String =
        ru.fsatis.x5app.BuildConfig.VERSION_NAME
}

package ru.fsatis.x5app.bridge

import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebStorage
import android.widget.Toast
import android.content.Intent
import ru.fsatis.x5app.MainActivity
import ru.fsatis.x5app.LoginActivity
import ru.fsatis.x5app.Web
import ru.fsatis.x5app.sync.SyncScheduler
import ru.fsatis.x5app.sync.SyncState
import ru.fsatis.x5app.net.SessionStore

/**
 * Прикладной мост для страницы дашборда (объект window.X5App в JS):
 * запуск синка, статус, вход в X5 Клуб, экспорт CSV, стирание данных.
 */
class JsAppBridge(private val activity: MainActivity) {

    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun hasSession(): Boolean =
        SessionStore.isActive(activity.applicationContext)

    @JavascriptInterface
    fun openLogin() {
        main.post { activity.startLogin() }
    }

    /** Полный выход: флаг входа + куки x5club.ru (SessionStore.clear), затем экран входа. */
    @JavascriptInterface
    fun logout() {
        main.post {
            SessionStore.clear(activity.applicationContext)
            val intent = Intent(activity, LoginActivity::class.java)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            activity.startActivity(intent)
            activity.finish()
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

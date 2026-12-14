package ru.fsatis.x5app.bridge

import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.widget.Toast
import ru.fsatis.x5app.MainActivity
import ru.fsatis.x5app.Web
import ru.fsatis.x5app.sync.SyncScheduler
import ru.fsatis.x5app.sync.SyncState

/**
 * Прикладной мост для страницы дашборда (объект window.X5App в JS):
 * запуск синка, статус, вход в X5 Клуб, экспорт CSV, стирание данных.
 */
class JsAppBridge(private val activity: MainActivity) {

    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun hasSession(): Boolean =
        !CookieManager.getInstance().getCookie(Web.API_ORIGIN).isNullOrEmpty()

    @JavascriptInterface
    fun openLogin() {
        main.post { activity.startLogin() }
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

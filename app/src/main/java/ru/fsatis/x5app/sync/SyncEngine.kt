package ru.fsatis.x5app.sync

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import androidx.webkit.WebViewAssetLoader
import ru.fsatis.x5app.Web
import ru.fsatis.x5app.bridge.JsFetchBridge
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Headless-движок синка: невидимый WebView на отдельном HandlerThread грузит
 * assets/www/sync/sync.html, где работает JS-драйвер синка (тот же код, что в расширении,
 * см. контракт в assets/www/ext/README.md). Запросы к API идут через X5Fetch-мост (OkHttp),
 * данные пишутся в IndexedDB на origin appassets.androidplatform.net — дашборд видит их сразу.
 *
 * Почему WebView, а не OkHttp end-to-end: ответы API упакованы в turbo-stream,
 * декодер уже есть в JS-коде расширения (vendor/turbo-stream.mjs) — переиспользуем его,
 * а не переписываем на Kotlin.
 */
object SyncEngine {

    private const val TAG = "SyncEngine"
    private const val TIMEOUT_BASE_MS = 15 * 60_000L
    // 12 мес — база 15 мин; каждый месяц сверх 12 добавляет 90 с (паузы 429 по 2 мин
    // на 60 месяцах иначе не укладываются в фиксированный лимит). Читается в момент
    // срабатывания таймера: нативный setMonths() (JS X5Sync.setMonths) успевает донести выбор UI.
    private fun timeoutFor(months: Int) = TIMEOUT_BASE_MS + maxOf(0L, (months - 12).toLong() * 90_000L)

    @Volatile private var syncMonths = 12
    @Volatile private var syncRunning = false
    private val runLock = Any()

    /**
     * Ok — синк прошёл; msg — человекочитаемый итог.
     * Auth — X5 отверг сессию (401/403/редирект на логин): ретраить бессмысленно,
     *   воркер сбрасывает флаг «вход выполнен» в SessionStore и завершается без retry.
     * Fail — любой другой сбой (сеть/разовый отказ/таймаут): воркер ретраит.
     */
    sealed class SyncResult {
        data class Ok(val msg: String) : SyncResult()
        data class Auth(val msg: String) : SyncResult()
        data class Fail(val msg: String) : SyncResult()
    }

    /** @return Ok — синк прошёл; Auth — вход отвергнут; Fail — сбой (см. выше). */
    suspend fun run(context: Context): SyncResult {
        // дедуп параллельных синков: периодический и ручной воркеры — разные unique-имена
        // WorkManager и могут стартовать одновременно; два headless WebView в одну IDB.
        synchronized(runLock) {
            if (syncRunning) return SyncResult.Ok("синк уже идёт")
            syncRunning = true
        }
        try {
            val appContext = context.applicationContext
            SyncState.running()
            return suspendCancellableCoroutine { cont ->
                var finished = false
                var webView: WebView? = null
                var thread: HandlerThread? = null
                var handler: Handler? = null
                val main = Handler(Looper.getMainLooper())

                fun finish(kind: String?, ok: Boolean, msg: String) {
                    if (finished) return
                    finished = true
                    if (kind == "auth" || msg.startsWith("вход:")) SyncState.fail(msg)
                    else if (ok) SyncState.ok(msg) else SyncState.fail(msg)
                    val h = handler
                    val wv = webView
                    val t = thread
                    h?.removeCallbacksAndMessages(null)
                    main.post {
                        try {
                            wv?.destroy()
                        } catch (e: Exception) {
                            Log.w(TAG, "webview destroy: ${e.message}")
                        }
                        t?.quitSafely()
                    }
                    if (cont.isActive) cont.resume(when {
                        kind == "auth" || msg.startsWith("вход:") -> SyncResult.Auth(msg)
                        ok -> SyncResult.Ok(msg)
                        else -> SyncResult.Fail(msg)
                    })
                }

                // воркер остановлен/корутина отменена: WebView и поток живут вечно без этого
                cont.invokeOnCancellation {
                    val h = handler
                    val wv = webView
                    val t = thread
                    h?.removeCallbacksAndMessages(null)
                    main.post {
                        try {
                            wv?.destroy()
                        } catch (e: Exception) {
                            Log.w(TAG, "webview destroy (cancel): ${e.message}")
                        }
                        t?.quitSafely()
                    }
                }

                try {
                    val t = HandlerThread("x5-sync-webview").also { it.start() }
                    thread = t
                    handler = Handler(t.looper)
                    val h = handler!!

                    h.postDelayed({ finish(null, false, "таймаут: синк не завершился за " + timeoutFor(syncMonths) / 60000 + " минут (глубина " + syncMonths + " мес)") }, timeoutFor(syncMonths))

                    main.post {
                        try {
                            val wv = WebView(appContext)
                            webView = wv
                            wv.settings.javaScriptEnabled = true
                            wv.settings.domStorageEnabled = true

                            val loader = WebViewAssetLoader.Builder()
                                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(appContext))
                                .build()

                            wv.webViewClient = object : WebViewClient() {
                                override fun shouldInterceptRequest(
                                    view: WebView, request: WebResourceRequest
                                ) = loader.shouldInterceptRequest(request.url)

                                override fun onReceivedError(
                                    view: WebView, request: WebResourceRequest, error: WebResourceError
                                ) {
                                    if (request.isForMainFrame) {
                                        finish(null, false, "страница синка не загрузилась: ${error.description}")
                                    }
                                }
                            }
                            wv.webChromeClient = object : WebChromeClient() {
                                override fun onConsoleMessage(msg: android.webkit.ConsoleMessage): Boolean {
                                    Log.d(TAG, "[sync-js] ${msg.message()} @${msg.lineNumber()}")
                                    return true
                                }
                            }

                            wv.addJavascriptInterface(JsFetchBridge(), "X5Fetch")
                            wv.addJavascriptInterface(object : Any() {
                                @JavascriptInterface
                                fun progress(done: Int, total: Int, label: String) {
                                    SyncState.progress(done, total, label)
                                }

                                @JavascriptInterface
                                fun done(ok: Boolean, msg: String, kind: String?) {
                                    finish(kind, ok, msg)
                                }

                                @JavascriptInterface
                                fun log(s: String) {
                                    Log.d(TAG, "[sync] $s")
                                }

                                // глубина истории из UI («Ещё → Глубина истории»):
                                // sync-core.js зовёт это до runSync(); таймаут масштабируется выбором.
                                @JavascriptInterface
                                fun setMonths(n: Double) {
                                    if (n.isFinite()) syncMonths = n.toInt().coerceIn(12, 60)
                                }
                            }, "X5Sync")

                            wv.loadUrl(Web.SYNC)
                        } catch (e: Throwable) {
                            Log.e(TAG, "headless WebView не создался", e)
                            finish(null, false, "headless WebView не создался: ${e.message}")
                        }
                    }
                } catch (e: Throwable) {
                    // HandlerThread(...).start() и т.п. — иначе SyncState навсегда остался бы running
                    Log.e(TAG, "поток синка не стартовал", e)
                    finish(null, false, "поток синка x5-sync-webview не стартовал: ${e.message}")
                }
            }
        } finally {
            synchronized(runLock) { syncRunning = false }
        }
    }
}
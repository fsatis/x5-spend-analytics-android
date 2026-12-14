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
    private const val TIMEOUT_MS = 15 * 60_000L

    /** @return true — синк прошёл, false — ошибка (msg — человекочитаемая причина) */
    suspend fun run(context: Context): Pair<Boolean, String> {
        val appContext = context.applicationContext
        SyncState.running()
        return suspendCancellableCoroutine { cont ->
            var finished = false
            var webView: WebView? = null
            var thread: HandlerThread? = null
            var handler: Handler? = null

            fun finish(ok: Boolean, msg: String) {
                if (finished) return
                finished = true
                if (ok) SyncState.ok(msg) else SyncState.fail(msg)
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
                if (cont.isActive) cont.resume(ok to msg)
            }

            val t = HandlerThread("x5-sync-webview").also { it.start() }
            thread = t
            val h = Handler(t.looper)
            handler = h
            val main = Handler(Looper.getMainLooper())

            h.postDelayed({ finish(false, "таймаут: синк не завершился за 15 минут") }, TIMEOUT_MS)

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
                                finish(false, "страница синка не загрузилась: ${error.description}")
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
                        fun done(ok: Boolean, msg: String) {
                            finish(ok, msg)
                        }

                        @JavascriptInterface
                        fun log(s: String) {
                            Log.d(TAG, "[sync] $s")
                        }
                    }, "X5Sync")

                    wv.loadUrl(Web.SYNC)
                } catch (e: Throwable) {
                    Log.e(TAG, "headless WebView не создался", e)
                    finish(false, "headless WebView не создался: ${e.message}")
                }
            }
        }
    }
}

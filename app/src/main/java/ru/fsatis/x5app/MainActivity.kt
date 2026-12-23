package ru.fsatis.x5app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import org.json.JSONObject
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import ru.fsatis.x5app.bridge.JsAppBridge
import ru.fsatis.x5app.bridge.JsFetchBridge
import ru.fsatis.x5app.sync.SyncState

/**
 * Дашборд. WebView грузит index.html из assets через WebViewAssetLoader
 * (origin https://appassets.androidplatform.net): IndexedDB и localStorage переживают
 * перезапуски и шарятся между дашбордом и headless-страницей синка.
 *
 * Плюсы схемы: страница из assets при обычном fetch на x5club.ru упёрлась бы в CORS
 * (другой origin), поэтому запросы к API перехватывает шим window.fetch (assets/www/bridge.js)
 * и отдаёт их нативному X5Fetch-мосту (OkHttp с куками из CookieManager).
 *
 * Push состояния синка: MainActivity собирает SyncState.flow и при изменении статуса
 * зовёт window.__x5RefreshSync в JS (ре-рендер «Чеков» после синка и свежая плашка
 * без опроса каждые 20 с — фаза 2 ревью 14.12). Медленный тик 60 с в app.js остаётся
 * только для старения текста «N мин назад».
 */
class MainActivity : ComponentActivity() {

    companion object {
        private const val TAG = "MainActivity"
        private const val PENDING_CSV_FILE = "pending-csv.json"
    }

    private lateinit var webView: WebView
    private lateinit var loginLauncher: ActivityResultLauncher<Intent>
    private var pendingCsv: Pair<String, String>? = null
    private val syncPushScope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private var lastPushedSyncStatus: String? = null

    private val csvLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
            var csv = pendingCsv
            if (csv == null) {
                // Процесс мог умереть между выбором «Выгрузка CSV» и ответом SAF:
                // содержимое переживает смерть в cache dir, а не в памяти поля.
                val f = cacheDir.resolve(PENDING_CSV_FILE)
                if (f.exists()) {
                    try {
                        val stored = JSONObject(f.readText(Charsets.UTF_8))
                        val name = stored.optString("name")
                        val content = stored.optString("content")
                        if (name.isNotEmpty() && content.isNotEmpty()) csv = name to content
                    } catch (_: Exception) {}
                    f.delete()
                }
            }
            if (uri != null && csv != null) {
                contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(csv.second.toByteArray(Charsets.UTF_8))
                }
            }
            pendingCsv = null
            cacheDir.resolve(PENDING_CSV_FILE).delete()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        webView.setBackgroundColor(0xFF121419.toInt())
        setContentView(webView)
        configureWebView()

        // Вход через registerForActivityResult: без startActivityForResult/1001, вызов живой
        // и после смерти процесса (контракт пере-регистрируется в onCreate каждого создания).
        loginLauncher = registerForActivityResult(StartActivityForResult()) {
            webView.evaluateJavascript("window.__onResume && window.__onResume()", null)
        }

        // Нажатие «Назад»: под-экраны (Наблюдения, шторка фильтров) в JS сделаны через
        // history.pushState — сначала уходим туда, потом выходим из приложения.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        // Push изменения статуса синка в дашборд (см. комментарий над классом).
        webView.addJavascriptInterface(JsAppBridge(this), "X5App")
        syncPushScope.launch {
            SyncState.flow.collect { info ->
                if (info.status != lastPushedSyncStatus) {
                    lastPushedSyncStatus = info.status
                    webView.evaluateJavascript("window.__x5RefreshSync && window.__x5RefreshSync()", null)
                }
            }
        }

        askNotificationPermissionIfNeeded()
        webView.loadUrl(Web.HOME)
    }

    private fun configureWebView() {
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true            // IndexedDB + localStorage
            databaseEnabled = true
            allowFileAccess = false            // всё содержимое — через AssetLoader
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            // UA WebView по умолчанию — ничего не переопределяем (присваивание
            // userAgentString = userAgentString было no-op и только путало)
        }
        CookieManager.getInstance().setAcceptCookie(true)

        // Тёмная тема страницы — по системной (prefers-color-scheme в CSS).
        if (Build.VERSION.SDK_INT >= 33) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true)
        } else {
            @Suppress("DEPRECATION")
            WebSettingsCompat.setForceDark(webView.settings, WebSettingsCompat.FORCE_DARK_AUTO)
        }

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView, request: WebResourceRequest
            ) = loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(
                view: WebView, request: WebResourceRequest
            ): Boolean {
                // Внутренние страницы (appassets...) открываем в приложении,
                // внешние ссылки — системным браузером. Как в LoginActivity,
                // нестандартные схемы (intent:, javascript: и пр.) гасим, а
                // tel:/sms:/mailto: отдаём системе — иначе intent: мог бы
                // дёрнуть произвольное приложение.
                val scheme = request.url.scheme
                if (scheme != "http" && scheme != "https") {
                    if (scheme == "tel" || scheme == "sms" || scheme == "mailto" || scheme == "telprompt") {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    }
                    return true
                }
                return if (request.url.host == "appassets.androidplatform.net") false
                else {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    true
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                CookieManager.getInstance().flush()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(msg: android.webkit.ConsoleMessage): Boolean {
                Log.d(TAG, "[www] ${msg.message()} @${msg.sourceId()}:${msg.lineNumber()}")
                return true
            }
        }

        webView.addJavascriptInterface(JsFetchBridge(), "X5Fetch")
    }

    private fun askNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    /** Вызывается из JsAppBridge (кнопка «Войти» в onboarding). */
    fun startLogin() {
        loginLauncher.launch(Intent(this, LoginActivity::class.java))
    }

    /** Вызывается из JsAppBridge («Выгрузка CSV»). */
    fun exportCsv(fileName: String, content: String) {
        pendingCsv = fileName to content
        // JSONObject сам экранирует переводы строк и кавычки: ручная сборка JSON
        // с replace("\"","\\\"") не покрывала \n и портила файл (ревью 17.12, 7.3)
        cacheDir.resolve(PENDING_CSV_FILE).writeText(
            JSONObject()
                .put("name", fileName)
                .put("content", content)
                .toString(),
            Charsets.UTF_8
        )
        csvLauncher.launch(fileName)
    }

    /** Вызывается из JsAppBridge («Стереть локальные данные»). */
    fun reloadAfterErase() {
        webView.loadUrl(Web.HOME)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.evaluateJavascript("window.__onResume && window.__onResume()", null)
    }

    override fun onDestroy() {
        syncPushScope.cancel()
        CookieManager.getInstance().flush()
        webView.destroy()
        super.onDestroy()
    }
}
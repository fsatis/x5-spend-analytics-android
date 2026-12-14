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
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import ru.fsatis.x5app.bridge.JsAppBridge
import ru.fsatis.x5app.bridge.JsFetchBridge

/**
 * Дашборд. WebView грузит index.html из assets через WebViewAssetLoader
 * (origin https://appassets.androidplatform.net): IndexedDB и localStorage переживают
 * перезапуски и шарятся между дашбордом и headless-страницей синка.
 *
 * Плюсы схемы: страница из assets при обычном fetch на x5club.ru упёрлась бы в CORS
 * (другой origin), поэтому запросы к API перехватывает шим window.fetch (assets/www/bridge.js)
 * и отдаёт их нативному X5Fetch-мосту (OkHttp с куками из CookieManager).
 */
class MainActivity : ComponentActivity() {

    companion object {
        private const val TAG = "MainActivity"
    }

    private lateinit var webView: WebView
    private var pendingCsv: Pair<String, String>? = null

    private val csvLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
            val csv = pendingCsv
            if (uri != null && csv != null) {
                contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(csv.second.toByteArray(Charsets.UTF_8))
                }
            }
            pendingCsv = null
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        webView.setBackgroundColor(0xFF121419.toInt())
        setContentView(webView)
        configureWebView()

        // Нажатие «Назад»: под-экраны (Наблюдения, шторка фильтров) в JS сделаны через
        // history.pushState — сначала уходим туда, потом выходим из приложения.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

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
            userAgentString = userAgentString   // UA WebView по умолчанию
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
                // внешние ссылки (например, помощь) — системным браузером.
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
        webView.addJavascriptInterface(JsAppBridge(this), "X5App")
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
        startActivityForResult(Intent(this, LoginActivity::class.java), 1001)
    }

    /** Вызывается из JsAppBridge («Выгрузка CSV»). */
    fun exportCsv(fileName: String, content: String) {
        pendingCsv = fileName to content
        csvLauncher.launch(fileName)
    }

    /** Вызывается из JsAppBridge («Стереть локальные данные»). */
    fun reloadAfterErase() {
        webView.loadUrl(Web.HOME)
    }

    /** Просит страницу дашборда обновить состояние входа/синка (window.__onResume). */
    fun evaluateSessionState() {
        webView.evaluateJavascript("window.__onResume && window.__onResume()", null)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        evaluateSessionState()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 1001) {
            // Вернулись с экрана входа — обновляем баннер/статусы (вход мог завершиться).
            evaluateSessionState()
        }
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        webView.destroy()
        super.onDestroy()
    }
}

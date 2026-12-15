package ru.fsatis.x5app

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import ru.fsatis.x5app.net.SessionStore

/**
 * Экран входа: WebView на https://x5club.ru. Пользователь логинится как обычно
 * (смс/пароль X5 Клуб), куки падают в общий CookieManager, откуда их читают
 * и нативный OkHttp (синк), и шим fetch (дашборд). Сами куки никуда не отправляются,
 * кроме api-домена X5.
 */
class LoginActivity : ComponentActivity() {

    private lateinit var statusView: TextView
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        statusView = TextView(this).apply {
            text = getString(R.string.login_hint)
            textSize = 13f
            setTextColor(0xFF5d6a7a.toInt())
            setPadding(48, 32, 48, 16)
        }
        val done = Button(this).apply {
            text = getString(R.string.login_done)
            isAllCaps = false
            setOnClickListener { finishLogin() }
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setBackgroundColor(Color.WHITE)
            addView(statusView)
            addView(done)
        }

        web = WebView(this)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView, request: WebResourceRequest
            ): Boolean {
                // Вход и вся навигация — только внутри x5club.ru / цикла входа X5 (id.x5.ru).
                // Точное имя или суффикс через точку: endsWith пропускал бы phish-x5club.ru / notx5.ru.
                val scheme = request.url.scheme
                if (scheme != "http" && scheme != "https") {
                    // «Позвонить» на странице входа X5ID (tel:), «Войти через SMS» (sms:),
                    // mailto: — открыть системным приложением, а не гасить переход.
                    if (scheme == "tel" || scheme == "sms" || scheme == "mailto" || scheme == "telprompt") {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    }
                    return true
                }
                val host = request.url.host ?: return true
                if (host == "x5club.ru" || host.endsWith(".x5club.ru")) return false
                if (host == "x5.ru" || host.endsWith(".x5.ru")) return false
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                updateStatus()
            }
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(
                web, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f
                )
            )
            addView(
                bottom, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            )
        }
        setContentView(root)

        web.loadUrl(Web.API_ORIGIN)
    }

    private fun updateStatus() {
        val cookies = CookieManager.getInstance().getCookie(Web.API_ORIGIN)
        val hasCookies = !cookies.isNullOrEmpty()
        statusView.text = if (hasCookies) {
            "✓ Куки сессии X5 получены — можно нажимать «Готово».\n\n" +
                "Если вы ещё не вошли, введите телефон/пароль на странице выше."
        } else {
            getString(R.string.login_hint)
        }
        statusView.setTextColor(
            if (hasCookies) 0xFF059669.toInt() else 0xFF5d6a7a.toInt()
        )
    }

    private fun finishLogin() {
        SessionStore.markLoggedIn(this)
        CookieManager.getInstance().flush()
        setResult(RESULT_OK)
        finish()
    }

    // Системное «Назад» внутри OAuth-цикла не закрывает экран: пока WebView может
    // вернуться назад — идём назад внутри него (кнопка «Назад» браузера в середине
    // входа), иначе закрываем экран.
    override fun onBackPressed() {
        if (this::web.isInitialized && web.canGoBack()) {
            web.goBack()
        } else {
            super.onBackPressed()
        }
    }
}

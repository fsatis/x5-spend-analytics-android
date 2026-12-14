package ru.fsatis.x5app

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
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
 * (телефон/код X5 Клуб), куки падают в общий CookieManager, откуда их читают
 * и нативный OkHttp (синк), и шим fetch (дашборд).
 *
 * Вход устроен как SSO: кнопка «Войти» на x5club.ru ведёт через 302/JS на
 * Keycloak https://id.x5.ru (realm ssox5id), а «тихая» авторизация (auth/silent)
 * грузит id.x5.ru в скрытых iframe. Поэтому:
 *  1) навигация разрешена на домены первой стороны X5 (x5club.ru и *.x5.ru),
 *     остальное блокируем — иначе SPA после редиректа на id.x5.ru молча стоит
 *     с вечным спинером;
 *  2) включены сторонние куки: без них silent-авторизация в iframe не работает.
 *
 * Сессией считается только явное завершение входа кнопкой «Готово» — сам факт
 * куков ничего не значит (сайт ставит куки аналитики до логина).
 */
class LoginActivity : ComponentActivity() {

    /** Домены первой стороны X5: сам клуб, SSO (id.x5.ru) и api/gp.x5.ru. */
    private fun isX5Host(host: String?): Boolean {
        if (host == null) return false
        val h = host.lowercase()
        return h == "x5club.ru" || h.endsWith(".x5club.ru") ||
            h == "x5.ru" || h.endsWith(".x5.ru")
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val hint = TextView(this).apply {
            text = getString(R.string.login_hint)
            textSize = 12.5f
            setTextColor(0xFF5d6a7a.toInt())
            setPadding(52, 30, 52, 14)
        }
        val done = Button(this).apply {
            text = getString(R.string.login_done)
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.WHITE)
            // X5-красная, чтобы кнопка читалась как главное действие экрана
            backgroundTintList = android.content.res.ColorStateList.valueOf(0xFFE30613.toInt())
            setOnClickListener { finishLogin() }
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setBackgroundColor(Color.WHITE)
            addView(hint)
            addView(
                done, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { setMargins(40, 4, 40, 40) }
            )
        }

        val web = WebView(this)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        // Silent-авторизация x5club.ru обращается к id.x5.ru из скрытых iframe —
        // без сторонних кук SSO-сессия туда не доезжает.
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView, request: WebResourceRequest
            ): Boolean {
                // Разрешаем переходы только по доменам X5 (см. isX5Host):
                // сам логин живёт на id.x5.ru. Остальное (маркетинговые сайты
                // x5paket.ru, myapelsin.ru, ...) — не грузим.
                val allowed = isX5Host(request.url.host)
                if (!allowed) android.util.Log.w(
                    "LoginActivity", "заблокирована навигация: ${request.url}"
                )
                return !allowed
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

    private fun finishLogin() {
        CookieManager.getInstance().flush()
        // Фиксируем вход только по явному действию пользователя: куки сами по себе
        // (аналитика, AB-тесты) — не признак авторизации.
        SessionStore.markLoggedIn(this)
        setResult(RESULT_OK)
        finish()
    }
}

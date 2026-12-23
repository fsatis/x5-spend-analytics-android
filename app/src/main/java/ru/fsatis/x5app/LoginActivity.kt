package ru.fsatis.x5app

import android.annotation.SuppressLint
import android.content.Intent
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
import androidx.activity.OnBackPressedCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ru.fsatis.x5app.net.ApiClient
import ru.fsatis.x5app.net.SessionStore

/**
 * Экран входа: WebView на https://x5club.ru. Пользователь логинится как обычно
 * (смс/пароль X5 Клуб), куки падают в общий CookieManager, откуда их читают
 * и нативный OkHttp (синк), и шим fetch (дашборд). Сами куки никуда не отправляются,
 * кроме api-домена X5.
 *
 * «Готово» не завершает вход по факту «есть хоть какие-то куки»: сайт ставит
 * аналитические куки первого захода ещё до логина, и зелёная галочка по любым
 * кукам порождала ложное «вход выполнен» (ревью 17.12, раздел 6). Кнопка
 * запускает живую проверку: одна страница истории за 45 дней тем же OkHttp,
 * что и синк. Успех — markLoggedIn; отказ X5 — честное «вход не завершён».
 */
class LoginActivity : ComponentActivity() {

    private lateinit var statusView: TextView
    private lateinit var web: WebView
    private lateinit var doneBtn: Button
    // как MainActivity: свой scope вместо lifecycleScope — зависимость lifecycle-*-ktx
    // в зависимостях модуля явно нет, тянуть транзитивно не будем
    private val verifyScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        statusView = TextView(this).apply {
            text = getString(R.string.login_hint)
            textSize = 13f
            setTextColor(0xFF5d6a7a.toInt())
            setPadding(48, 32, 48, 16)
        }
        doneBtn = Button(this).apply {
            text = getString(R.string.login_done)
            isAllCaps = false
            setOnClickListener { verifyAndFinish() }
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setBackgroundColor(Color.WHITE)
            addView(statusView)
            addView(doneBtn)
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

        // Системное «Назад» внутри OAuth-цикла не закрывает экран: пока WebView может
        // вернуться назад — идём назад внутри него (кнопка «Назад» браузера в середине
        // входа), иначе закрываем экран. OnBackPressedDispatcher — не deprecated
        // onBackPressed, и контракт живёт в onCreate каждого создания.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (this@LoginActivity::web.isInitialized && web.canGoBack()) web.goBack()
                else finish()
            }
        })

        web.loadUrl(Web.API_ORIGIN)
    }

    override fun onDestroy() {
        verifyScope.cancel()
        if (this::web.isInitialized) {
            web.destroy()
        }
        super.onDestroy()
    }

    private fun updateStatus() {
        val cookies = CookieManager.getInstance().getCookie(Web.API_ORIGIN)
        val hasCookies = !cookies.isNullOrEmpty()
        statusView.text = if (hasCookies) {
            "Куки x5club.ru получены. Нажмите «Готово» — приложение проверит,\n" +
                "что вход действительно выполнен (одна страница истории за 45 дней).\n\n" +
                "Если вы ещё не вошли, введите телефон/пароль на странице выше."
        } else {
            getString(R.string.login_hint)
        }
        statusView.setTextColor(0xFF5d6a7a.toInt())
    }

    /**
     * Живая проверка доступа тем же OkHttp, что и синк: POST /lk/history.data
     * за последние 45 дней. Мёртвая сессия отвечает 202 + redirect на /auth/…
     * (тело turbo-stream), живая — данными. Гасим ложное «вход выполнен»,
     * которое раньше ставилось по факту любых кук x5club.ru.
     */
    private fun verifyAndFinish() {
        CookieManager.getInstance().flush()
        doneBtn.isEnabled = false
        statusView.text = "Проверяем сессию — один запрос к истории покупок…"
        statusView.setTextColor(0xFF5d6a7a.toInt())

        verifyScope.launch {
            val ok = checkAccess()
            withContext(Dispatchers.Main) {
                doneBtn.isEnabled = true
                if (!isFinishing) {
                    if (ok) {
                        SessionStore.markLoggedIn(this@LoginActivity)
                        statusView.text = "✓ Вход подтверждён — сессия X5 Клуб активна"
                        statusView.setTextColor(0xFF059669.toInt())
                        setResult(RESULT_OK)
                        finish()
                    } else {
                        statusView.text = "Похоже, вход не завершён: X5 отвечает страницей входа.\n" +
                            "Введите телефон/пароль на странице выше и нажмите «Готово» ещё раз."
                        statusView.setTextColor(0xFFb45309.toInt())
                    }
                }
            }
        }
    }

    /** Одна страница истории за 45 дней: true — сессия живая, false — нет/сбой проверки. */
    private fun checkAccess(): Boolean {
        val today = java.time.LocalDate.now().toString()
        val from = java.time.LocalDate.now().minusDays(45).toString()
        // форма как её шлёт сам сайт (см. postHistory в ext/logic/sync.js):
        // isNewData=true без page — первая страница истории
        val body = "isNewData=true&type=receipts&from=$from&to=$today&codeTc=D,S,VK,SL,VP"
        val res = ApiClient.execute(
            "${Web.API_ORIGIN}lk/history.data", // API_ORIGIN кончается на '/': без второго слэша
            "POST",
            mapOf(
                "accept" to "*/*",
                "content-type" to "application/x-www-form-urlencoded;charset=UTF-8",
                "origin" to Web.API_ORIGIN,
                "referer" to Web.API_ORIGIN, // «https://x5club.ru/» — как postHistory в sync.js
            ),
            body
        )
        // мёртвая сессия: 202 + turbo-stream с redirect на /auth/…; страница
        // логина (после OkHttp-редиректа) — HTML «<». 401/403 — куки отвергнуты.
        if (res.status !in 200..299) return false
        val text = res.body
        if (res.status == 202 && text.contains("\"redirect\"") && text.contains("/auth/")) return false
        if (text.trimStart().startsWith("<")) return false
        return true
    }
}

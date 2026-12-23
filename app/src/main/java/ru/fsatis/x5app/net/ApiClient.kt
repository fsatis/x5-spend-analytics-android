package ru.fsatis.x5app.net

import android.webkit.CookieManager
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/**
 * Единственный HTTP-клиент для синка.
 *
 * Куки не хранятся в OkHttp: CookieJar смотрит в общий android.webkit.CookieManager,
 * поэтому синк видит ту же сессию x5club.ru, что была получена на экране входа,
 * а Set-Cookie из ответов API автоматически оседает туда же.
 */
object ApiClient {

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)   // выгрузка месяца покупок бывает долгой
            .writeTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .cookieJar(webkitCookieJar())
            .build()
    }

    private fun webkitCookieJar(): CookieJar = object : CookieJar {
        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val raw = CookieManager.getInstance().getCookie(url.toString()) ?: return emptyList()
            return raw.split(";")
                .map { it.trim() }
                .filter { it.isNotEmpty() }
                .mapNotNull { runCatching { Cookie.parse(url, it) }.getOrNull() }
        }

        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val cm = CookieManager.getInstance()
            cookies.forEach { cm.setCookie(url.toString(), "${it.name}=${it.value}; Path=/") }
        }
    }

    data class Result(
        val status: Int,          // 0 — сетевая ошибка (см. error)
        val body: String,
        val contentType: String,
        val error: String? = null
    )

    fun execute(
        url: String,
        method: String,
        headers: Map<String, String>,
        body: String?,
        manualRedirect: Boolean = false
    ): Result {
        val builder = Request.Builder().url(url)
        headers.forEach { (k, v) -> builder.header(k, v) }
        when (method.uppercase()) {
            "GET" -> builder.get()
            "HEAD" -> builder.head()
            else -> {
                val mediaType = headers.entries
                    .firstOrNull { it.key.equals("content-type", ignoreCase = true) }
                    ?.value?.toMediaType()
                builder.method(method.uppercase(), (body ?: "").toRequestBody(mediaType))
            }
        }
        return try {
            // manualRedirect: fetch({redirect:"manual"}) — клиент сам решает, что
            // делать с 3xx (refreshSession читает статус как признак ошибки).
            // followRedirects у OkHttpClient immutable — клонируем билдер под запрос.
            val call = if (manualRedirect) {
                client.newBuilder()
                    .followRedirects(false)
                    .followSslRedirects(false)
                    .build()
                    .newCall(builder.build())
            } else {
                client.newCall(builder.build())
            }
            call.execute().use { resp ->
                val ct = resp.header("Content-Type") ?: "text/plain"
                Result(resp.code, resp.body?.string() ?: "", ct)
            }
        } catch (e: Exception) {
            Result(0, "", "text/plain", e.message ?: "network error")
        }
    }
}

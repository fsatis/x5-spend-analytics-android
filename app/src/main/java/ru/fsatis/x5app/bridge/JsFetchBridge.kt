package ru.fsatis.x5app.bridge

import android.webkit.JavascriptInterface
import org.json.JSONObject
import ru.fsatis.x5app.Web
import ru.fsatis.x5app.net.ApiClient

/**
 * window.fetch-шим: страница дашборда/синка вызывает обычный fetch('https://x5club.ru/...'),
 * JS-обёртка (assets/www/bridge.js) перехватывает запросы к x5club.ru и отдаёт их сюда.
 *
 * Метод вызывается на background-потоке JS-моста, поэтому блокирующий OkHttp-запрос
 * безопасен. Ответ возвращается синхронно JSON-конвертом:
 *   {"status": 200, "contentType": "...", "body": "..."}   — успех
 *   {"status": 0,   "error": "..."}                        — сетевая ошибка (JS-шим бросит TypeError, как настоящий fetch)
 */
class JsFetchBridge {

    @JavascriptInterface
    fun request(payloadJson: String): String {
        return try {
            val req = JSONObject(payloadJson)
            val url = req.optString("url")
            if (!url.startsWith(Web.API_ORIGIN)) {
                envelopeError("запрещённый домен: $url (разрешён только x5club.ru)")
            } else {
                val headers = HashMap<String, String>()
                val h = req.optJSONObject("headers")
                if (h != null) {
                    val keys = h.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        headers[k] = h.optString(k)
                    }
                }
                val body = if (req.has("body") && !req.isNull("body")) req.getString("body") else null
                // redirect-режим из fetch-инициализации: "manual" — не следовать
                // за 3xx (как настоящий fetch), иначе — OkHttp-поведение по умолчанию.
                // refreshSession() в ext/logic/sync.js ждёт именно manual: 3xx там
                // признак мёртвой сессии, а не страница, за которой надо идти.
                val manualRedirect = req.optString("redirect") == "manual"
                val res = ApiClient.execute(
                    url,
                    req.optString("method", "GET"),
                    headers,
                    body,
                    manualRedirect
                )
                if (res.error != null) envelopeError(res.error)
                else JSONObject()
                    .put("status", res.status)
                    .put("contentType", res.contentType)
                    .put("body", res.body)
                    .toString()
            }
        } catch (e: Exception) {
            envelopeError(e.message ?: "bad request payload")
        }
    }

    private fun envelopeError(msg: String): String =
        JSONObject().put("status", 0).put("error", msg).toString()
}

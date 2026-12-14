package ru.fsatis.x5app.net

import android.content.Context
import android.webkit.CookieManager
import ru.fsatis.x5app.Web

/**
 * Честный статус входа в X5 Клуб.
 *
 * Раньше hasSession() считал «вошёл = есть хоть какие-то куки x5club.ru» — но сайт
 * ставит куки аналитики/AB-тестов уже на первый заход, до всякого логина. Отсюда
 * ложное «вход выполнен». Теперь сессией считается только связка:
 * пользователь ЯВНО завершил вход (кнопка «Готово» на экране входа) + куки живы.
 * Если синк поймал 401/403 — флаг сбрасывается (см. SyncWorker).
 */
object SessionStore {

    private const val PREFS = "session"
    private const val KEY_LOGGED_IN = "loggedIn"

    fun markLoggedIn(context: Context) {
        context.applicationContext
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_LOGGED_IN, true).apply()
    }

    fun isActive(context: Context): Boolean {
        if (!context.applicationContext
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getBoolean(KEY_LOGGED_IN, false)
        ) return false
        // флаг есть, но куки могли протухнуть/стереться — тогда входа тоже нет
        return !CookieManager.getInstance().getCookie(Web.API_ORIGIN).isNullOrEmpty()
    }

    /** Полный выход: флаг + куки x5club.ru. */
    fun clear(context: Context) {
        context.applicationContext
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_LOGGED_IN, false).apply()
        CookieManager.getInstance().removeSessionCookies(null)
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
    }
}

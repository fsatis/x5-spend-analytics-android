package ru.fsatis.x5app

/** Внутренние URL приложения. Оба обслуживаются WebViewAssetLoader из assets. */
object Web {
    const val ORIGIN = "https://appassets.androidplatform.net"
    const val HOME = "$ORIGIN/assets/www/index.html"
    const val SYNC = "$ORIGIN/assets/www/sync/sync.html"

    /** Единственный домен, запросы к которому нативный fetch-мост пропускает. */
    const val API_ORIGIN = "https://x5club.ru/"
}

# JavascriptInterface и WebView-классы не вырезаются: R8 знает про них,
# но свои бриджи помечаем на всякий случай.
-keepclassmembers class ru.fsatis.x5app.bridge.** {
    @android.webkit.JavascriptInterface <methods>;
}

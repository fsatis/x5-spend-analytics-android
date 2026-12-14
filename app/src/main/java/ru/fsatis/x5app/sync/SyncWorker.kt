package ru.fsatis.x5app.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import ru.fsatis.x5app.MainActivity
import ru.fsatis.x5app.R
import ru.fsatis.x5app.net.SessionStore

/**
 * Воркер синка. Запускается WorkManager'ом: периодически раз в 6 часов и по кнопке
 * «Обновить сейчас» из дашборда. setForeground показывает уведомление с типом dataSync —
 * так воркер дорабатывает даже в фоне (тип объявлен в манифесте на сервисе WorkManager).
 */
class SyncWorker(appContext: Context, params: WorkerParameters) :
    CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        if (!SessionStore.isActive(applicationContext)) {
            // Без сессии ретраить бессмысленно — пользователь сам обновит после входа.
            SyncState.fail("нет сессии — войдите в X5 Клуб (Экран «Ещё» → Войти)")
            return Result.success()
        }
        try {
            setForeground(createForegroundInfo())
        } catch (e: Exception) {
            // Android 12+ из фона может не пустить в FGS-режим — работаем без уведомления,
            // воркер всё равно доработает (у WorkManager есть собственный budget).
        }
        return try {
            when (val r = SyncEngine.run(applicationContext)) {
                is SyncEngine.SyncResult.Ok -> Result.success()
                is SyncEngine.SyncResult.Auth -> {
                    // X5 отверг сессию (401/403/редирект на логин): флаг «вход выполнен» врёт —
                    // сбрасываем, чтобы дашборд и воркер не считали сессию живой, и не ретраим.
                    SessionStore.markLoggedOut(applicationContext)
                    SyncState.fail(r.msg)
                    Result.success()
                }
                is SyncEngine.SyncResult.Fail -> {
                    SyncState.fail(r.msg)
                    Result.retry()
                }
            }
        } catch (e: Exception) {
            SyncState.fail("неожиданная ошибка синка: ${e.message}")
            Result.retry()
        }
    }

    private fun createForegroundInfo(): ForegroundInfo {
        val channelId = "sync"
        val nm = applicationContext.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(
                channelId,
                applicationContext.getString(R.string.sync_channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
        )
        val intent = Intent(applicationContext, MainActivity::class.java)
        val pi = PendingIntent.getActivity(
            applicationContext, 0, intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notification = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle(applicationContext.getString(R.string.sync_notification_title))
            .setContentText(applicationContext.getString(R.string.sync_notification_text))
            .setOngoing(true)
            .setContentIntent(pi)
            .build()
        return ForegroundInfo(1001, notification)
    }
}

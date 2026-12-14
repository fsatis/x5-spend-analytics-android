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
            val (ok, msg) = SyncEngine.run(applicationContext)
            if (ok) {
                Result.success()
            } else {
                // Синк словил 401/403 — сессия протухла, сбрасываем, чтобы дашборд
                // честно показал «войдите» вместо ложного «всё синхронно».
                if (msg.contains("есси", ignoreCase = true)) {
                    SessionStore.clear(applicationContext)
                }
                Result.retry()
            }
        } catch (e: Exception) {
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

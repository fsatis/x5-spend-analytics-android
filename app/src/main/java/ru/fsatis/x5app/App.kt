package ru.fsatis.x5app

import android.app.Application
import ru.fsatis.x5app.sync.SyncScheduler
import ru.fsatis.x5app.sync.SyncState

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        SyncState.init(this)
        // Периодический фоновый синк каждые 6 часов (WorkManager).
        // KEEP — расписание не сбрасывается при каждом запуске приложения.
        SyncScheduler.ensurePeriodic(this)
    }
}

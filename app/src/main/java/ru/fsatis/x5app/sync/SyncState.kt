package ru.fsatis.x5app.sync

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

/**
 * Состояние синка: SharedPreferences (переживает перезапуск) + StateFlow для UI.
 * Дашборд опрашивает его через JsAppBridge.getSyncState().
 */
object SyncState {

    const val STATUS_IDLE = "idle"
    const val STATUS_RUNNING = "running"
    const val STATUS_OK = "ok"
    const val STATUS_FAIL = "fail"

    data class Info(
        val status: String = STATUS_IDLE,
        val lastRun: Long = 0L,
        val message: String = "",
        val monthsDone: Int = 0,
        val monthsTotal: Int = 0
    )

    private lateinit var prefs: SharedPreferences
    private val _flow = MutableStateFlow(Info())
    val flow = _flow.asStateFlow()

    fun init(context: Context) {
        prefs = context.applicationContext.getSharedPreferences("sync_state", Context.MODE_PRIVATE)
        _flow.value = load()
    }

    fun current(): Info = _flow.value

    fun running() = update(Info(status = STATUS_RUNNING, message = "синхронизация запущена"))

    fun progress(done: Int, total: Int, label: String) {
        val cur = _flow.value
        if (cur.status == STATUS_IDLE) return
        update(cur.copy(status = STATUS_RUNNING, monthsDone = done, monthsTotal = total, message = label))
    }

    fun ok(message: String) =
        update(_flow.value.copy(status = STATUS_OK, lastRun = System.currentTimeMillis(), message = message))

    fun fail(message: String) =
        update(_flow.value.copy(status = STATUS_FAIL, lastRun = System.currentTimeMillis(), message = message))

    private fun update(info: Info) {
        _flow.value = info
        if (this::prefs.isInitialized) {
            prefs.edit()
                .putString("status", info.status)
                .putLong("lastRun", info.lastRun)
                .putString("message", info.message)
                .putInt("monthsDone", info.monthsDone)
                .putInt("monthsTotal", info.monthsTotal)
                .apply()
        }
    }

    private fun load(): Info {
        if (!this::prefs.isInitialized) return Info()
        return Info(
            status = prefs.getString("status", STATUS_IDLE) ?: STATUS_IDLE,
            lastRun = prefs.getLong("lastRun", 0L),
            message = prefs.getString("message", "") ?: "",
            monthsDone = prefs.getInt("monthsDone", 0),
            monthsTotal = prefs.getInt("monthsTotal", 0)
        )
    }

    /** JSON для JS-стороны (дашборд). */
    fun toJson(): String = JSONObject()
        .put("status", current().status)
        .put("lastRun", current().lastRun)
        .put("message", current().message)
        .put("monthsDone", current().monthsDone)
        .put("monthsTotal", current().monthsTotal)
        .put("nextPeriodicHours", SyncScheduler.PERIODIC_HOURS)
        .toString()
}

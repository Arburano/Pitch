package app.lifeos.notify

import android.app.Notification
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.util.TimeZone
import java.util.concurrent.CopyOnWriteArraySet

/**
 * What other plugins of the same app may read from the shade: the one truth about the current task
 * (plugins/lifeos-focus shows the plan over chosen apps by it), and the same actions the shade has.
 * Nothing here is exported outside the app.
 */
object ShadeState {
    private val listeners = CopyOnWriteArraySet<Runnable>()

    /**
     * A fresh copy: `{day, log, timer, checkin}` of `state.json` (see [DayShade]) and `done` — ids of tasks
     * completed in the shade that JS has not applied yet. Unreadable state → no `day`.
     */
    fun read(context: Context): JSONObject {
        val s = NotifyStore.state(context)
        val o = JSONObject()
        for (key in listOf("day", "log", "timer", "checkin")) s.opt(key)?.let { o.put(key, it) }
        return o.put("done", JSONArray(NotifyStore.pendingDone(context)))
    }

    /** «Hide the text on the lock screen» from the notification settings. */
    fun hidePrivate(context: Context): Boolean =
        NotifyStore.state(context).optJSONObject("config")?.optBoolean("hidePrivate") == true

    /** Called after every change of the state, on the thread that made it. */
    fun addListener(listener: Runnable) {
        listeners.add(listener)
    }

    fun removeListener(listener: Runnable) {
        listeners.remove(listener)
    }

    internal fun changed() {
        for (l in listeners) runCatching { l.run() }
    }

    /** Opens the app on the task (the same way as a tap on its notification). */
    fun openTask(context: Context, taskId: String): Intent? {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return launch.putExtra(Actions.EXTRA_OPEN, JSONObject().put("target", "task").put("id", taskId).toString())
    }

    /** A notification of the shade as it looks now; [id] is the one the shade posts it under. */
    class Card(val id: Int, val notification: Notification)

    /**
     * The card about the current task (else the timer, else null), for a foreground service to
     * hang on instead of adding one more notification. Silent, and changes nothing in the state:
     * the shade's own alarm still rings when a task starts.
     */
    fun card(context: Context): Card? = Notifier.card(context)

    /**
     * Puts the task and timer cards in line with the state. Needed after a foreground service let
     * go of a card: while it held it, the shade could neither remove nor move it.
     */
    fun redraw(context: Context) = Notifier.restoreCards(context)

    /** The same as «Done» in the shade. */
    fun completeTask(context: Context, taskId: String) =
        context.sendBroadcast(Notifier.receiverIntent(context, Actions.TASK_DONE, taskId))

    /** The same as «Start» in the shade: a pomodoro on the task (nothing if it already runs). */
    fun startTask(context: Context, taskId: String) =
        context.sendBroadcast(Notifier.receiverIntent(context, Actions.TASK_START, taskId))

    /**
     * The time zone, or null when this phone does not know it (`TimeZone.getTimeZone` would
     * silently answer GMT). Kyiv was renamed in tzdata 2022b, which an Android 13 phone may lack
     * while its WebView already uses the new name.
     */
    fun zone(id: String): TimeZone? {
        val known = TimeZone.getAvailableIDs()
        val name = when {
            id in known -> id
            id == "Europe/Kyiv" -> "Europe/Kiev"
            id == "Europe/Kiev" -> "Europe/Kyiv"
            else -> return null
        }
        return if (name in known) TimeZone.getTimeZone(name) else null
    }
}

package app.lifeos.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.RemoteInput
import org.json.JSONObject

/**
 * Notification actions, alarms and system events. Runs without the WebView (the app process
 * may have been started just for this broadcast): every action is appended to the queue file
 * and the notification is updated optimistically here; JS applies the queue through its normal
 * commands on the next start or resume, or right away if it is alive (`action` event).
 *
 * Work is small file I/O under [NotifyStore]'s lock, so it stays in `onReceive`.
 */
class NotifyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            handle(context.applicationContext, intent)
        } catch (e: Exception) {
            // Never crash the process from the shade; the queue line (if written) is kept.
            Log.e(TAG, "action ${intent.action} failed: ${e.javaClass.simpleName}")
        }
    }

    private fun key(intent: Intent): String = intent.data?.lastPathSegment.orEmpty()

    private fun typed(intent: Intent): String? =
        RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Actions.TEXT)?.toString()?.trim()?.takeIf { it.isNotEmpty() }

    private fun handle(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
            -> Notifier.restoreAll(context)

            Actions.TIMER_PAUSE -> timer(context, "pause", key(intent))
            Actions.TIMER_RESUME -> timer(context, "resume", key(intent))
            Actions.TIMER_STOP -> timer(context, "stop", key(intent))
            Actions.TIMER_END -> {
                val s = NotifyStore.state(context)
                Notifier.showTimerEnd(context, s)
                // The countdown turns into "over the plan" (counting up).
                Notifier.showTimer(context, s)
            }

            Actions.TODAY_DONE, Actions.REMINDER_DONE -> done(context, key(intent))
            Actions.REMINDER_FIRE -> Notifier.fireReminder(context, key(intent))
            Actions.REMINDER_SNOOZE -> Notifier.snooze(context, key(intent))

            Actions.AGENT_REPLY -> {
                val threadId = key(intent)
                val text = typed(intent) ?: return
                NotifyStore.enqueue(context, "agent.reply", JSONObject().put("threadId", threadId).put("text", text))
                // The reply must appear in the conversation, otherwise the shade keeps a spinner.
                val s = NotifyStore.update(context) { Notifier.appendAgent(it, threadId, text, user = true) }
                Notifier.showAgent(context, s, threadId)
                NotifyPlugin.queued()
            }

            Actions.QUICK_NOTE -> quick(context, "quick.note", typed(intent))
            Actions.QUICK_TASK -> quick(context, "quick.task", typed(intent))
            Actions.QUICK_AGENT -> quick(context, "quick.agent", typed(intent))
        }
    }

    /** Pause / resume / stop from the shade; the time of the tap is the queue line's `at`. */
    private fun timer(context: Context, kind: String, entryId: String) {
        NotifyStore.enqueue(context, "timer.$kind", JSONObject().put("entryId", entryId))
        val now = System.currentTimeMillis()
        val s = NotifyStore.update(context) { s ->
            val t = s.optJSONObject("timer") ?: return@update
            if (t.optString("entryId") != entryId) return@update
            val clock = Clock.of(t, now)
            when (kind) {
                "pause" -> t.put("elapsedMs", clock.elapsedMs).put("at", now).put("paused", true)
                "resume" -> t.put("elapsedMs", clock.elapsedMs).put("at", now).put("paused", false)
                "stop" -> s.remove("timer")
            }
        }
        Notifier.showTimer(context, s)
        Notifier.scheduleTimerEnd(context, s)
        NotifyPlugin.queued()
    }

    /** «Виконано» from the today summary or a reminder. */
    private fun done(context: Context, taskId: String) {
        if (taskId.isEmpty()) return
        NotifyStore.enqueue(context, "task.complete", JSONObject().put("taskId", taskId))
        val s = NotifyStore.update(context) { s ->
            Notifier.dropFromToday(s, taskId)
            Notifier.dropReminders(context, s, taskId)
        }
        Notifier.cancelReminder(context, taskId)
        Notifier.showToday(context, s)
        NotifyPlugin.queued()
    }

    private fun quick(context: Context, kind: String, text: String?) {
        if (text == null) return
        NotifyStore.enqueue(context, kind, JSONObject().put("text", text))
        // Redraw (clears the RemoteInput spinner) with what was saved.
        val s = NotifyStore.update(context) { s ->
            s.put("quickStatus", Labels.format(Labels.get(s, "quickSaved"), "text" to text.take(60)))
        }
        Notifier.showQuick(context, s)
        NotifyPlugin.queued()
    }
}

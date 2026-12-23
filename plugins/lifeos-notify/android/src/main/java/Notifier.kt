package app.lifeos.notify

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal const val TAG = "LifeosNotify"

/** Intent actions of [NotifyReceiver] (explicit intents of this app only). */
internal object Actions {
    const val TIMER_PAUSE = "app.lifeos.notify.TIMER_PAUSE"
    const val TIMER_RESUME = "app.lifeos.notify.TIMER_RESUME"
    const val TIMER_STOP = "app.lifeos.notify.TIMER_STOP"
    const val TIMER_END = "app.lifeos.notify.TIMER_END"
    const val TASK_DONE = "app.lifeos.notify.TASK_DONE"
    const val TASK_START = "app.lifeos.notify.TASK_START"
    const val TASK_LATER = "app.lifeos.notify.TASK_LATER"
    const val DAY_TICK = "app.lifeos.notify.DAY_TICK"
    const val PLAN_OK = "app.lifeos.notify.PLAN_OK"
    const val REMINDER_FIRE = "app.lifeos.notify.REMINDER_FIRE"
    const val REMINDER_DONE = "app.lifeos.notify.REMINDER_DONE"
    const val REMINDER_SNOOZE = "app.lifeos.notify.REMINDER_SNOOZE"
    const val AGENT_REPLY = "app.lifeos.notify.AGENT_REPLY"
    const val QUICK_NOTE = "app.lifeos.notify.QUICK_NOTE"
    const val QUICK_TASK = "app.lifeos.notify.QUICK_TASK"
    const val QUICK_AGENT = "app.lifeos.notify.QUICK_AGENT"

    const val CHECKIN_WORKING = "app.lifeos.notify.CHECKIN_WORKING"
    const val CHECKIN_REST = "app.lifeos.notify.CHECKIN_REST"
    const val CHECKIN_DND = "app.lifeos.notify.CHECKIN_DND"
    const val CHECKIN_END = "app.lifeos.notify.CHECKIN_END"
    const val ASK_ANSWER = "app.lifeos.notify.ASK_ANSWER"

    /** Extras of [ASK_ANSWER]; no option — the typed text is the answer. */
    const val EXTRA_THREAD = "app.lifeos.notify.THREAD"
    const val EXTRA_OPTION = "app.lifeos.notify.OPTION"
    const val EXTRA_LABEL = "app.lifeos.notify.LABEL"

    /** RemoteInput result key. */
    const val TEXT = "text"

    /** Activity extra: what to open (`{target, id?}` JSON), read by [NotifyPlugin]. */
    const val EXTRA_OPEN = "app.lifeos.notify.OPEN"
}

/** Builds and posts every notification of the plugin; schedules the alarms. */
internal object Notifier {
    private const val CH_TIMER = "lifeos_timer"
    private const val CH_TIMER_END = "lifeos_timer_end"
    private const val CH_TASK = "lifeos_task"

    /** The silent «Next at …» (the channel of the former «today» summary). */
    private const val CH_TODAY = "lifeos_today"
    private const val CH_PLAN = "lifeos_plan"
    private const val CH_AGENT = "lifeos_agent"
    private const val CH_QUICK = "lifeos_quick"
    private const val CH_REMINDERS = "lifeos_reminders"

    private const val CH_CHECKIN = "lifeos_checkin"

    private const val ID_TIMER = 7001
    private const val ID_TIMER_END = 7002

    /** The «today» summary of the first version: only cancelled now. */
    private const val ID_TODAY = 7003
    private const val ID_QUICK = 7004
    private const val ID_TASK = 7005
    private const val ID_PLAN = 7006
    private const val ID_CHECKIN = 7007
    private const val ID_EVENING = 7008

    /** Key of the single alarm of the task schedule. */
    private const val DAY_KEY = "day"

    /** Messages kept per agent conversation in the shade. */
    const val AGENT_MESSAGES = 8

    /** Snooze from a reminder. */
    const val SNOOZE_MS = 10 * 60 * 1000L

    /** Without SCHEDULE_EXACT_ALARM a reminder may come up to this much later (setWindow). */
    const val WINDOW_MS = 10 * 60 * 1000L

    /** The evening plan leaves the shade by the morning. */
    private const val EVENING_TTL_MS = 8 * 60 * 60 * 1000L

    /** After a reboot, reminders missed by at most this much are still shown. */
    private const val MISSED_MS = 12 * 60 * 60 * 1000L

    fun agentId(threadId: String) = 0x200000 + (threadId.hashCode() and 0xffff)
    fun reminderId(taskId: String) = 0x100000 + (taskId.hashCode() and 0xffff)

    // ---------- permission, channels, posting ----------

    fun permissionGranted(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED

    fun canPost(context: Context): Boolean =
        permissionGranted(context) && NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun exactAlarms(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 31) return true
        val am = context.getSystemService(AlarmManager::class.java) ?: return false
        return am.canScheduleExactAlarms()
    }

    /** Creates or renames the channels (names follow the app language). */
    fun ensureChannels(context: Context, s: JSONObject) {
        fun ch(id: String, nameKey: String, importance: Int, badge: Boolean) =
            NotificationChannelCompat.Builder(id, importance)
                .setName(Labels.get(s, nameKey))
                .setShowBadge(badge)
                .build()
        // Apps of the plugin without a task schedule (Sport, Finance) do not get these channels.
        val tasks = if (!s.has("day")) emptyList() else listOf(
            ch(CH_TASK, "channelTask", NotificationManagerCompat.IMPORTANCE_HIGH, true),
            ch(CH_TODAY, "channelToday", NotificationManagerCompat.IMPORTANCE_LOW, true),
            ch(CH_PLAN, "channelPlan", NotificationManagerCompat.IMPORTANCE_HIGH, true),
        )
        val checkin = if (!s.has("checkin") && !s.optBoolean("checkinButtons")) emptyList() else listOf(
            ch(CH_CHECKIN, "channelCheckin", NotificationManagerCompat.IMPORTANCE_LOW, false),
        )
        NotificationManagerCompat.from(context).createNotificationChannelsCompat(
            tasks + checkin + listOf(
                ch(CH_TIMER, "channelTimer", NotificationManagerCompat.IMPORTANCE_LOW, false),
                ch(CH_TIMER_END, "channelTimerEnd", NotificationManagerCompat.IMPORTANCE_HIGH, false),
                ch(CH_AGENT, "channelAgent", NotificationManagerCompat.IMPORTANCE_HIGH, true),
                ch(CH_QUICK, "channelQuick", NotificationManagerCompat.IMPORTANCE_MIN, false),
                ch(CH_REMINDERS, "channelReminders", NotificationManagerCompat.IMPORTANCE_HIGH, true),
            ),
        )
    }

    @SuppressLint("MissingPermission")
    private fun post(context: Context, id: Int, n: Notification) {
        if (!canPost(context)) return
        try {
            NotificationManagerCompat.from(context).notify(id, n)
        } catch (e: SecurityException) {
            Log.w(TAG, "notification $id not posted: ${e.javaClass.simpleName}")
        }
    }

    private fun cancel(context: Context, id: Int) = NotificationManagerCompat.from(context).cancel(id)

    /** Common builder: icon, channel, lock-screen privacy (`hidePrivate` → a public version). */
    private fun builder(context: Context, s: JSONObject, channel: String, publicKey: String): NotificationCompat.Builder {
        ensureChannels(context, s)
        val b = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.lifeos_notify_small)
            .setOnlyAlertOnce(true)
        // «Do not disturb»: only the end of a pomodoro the owner started himself still rings.
        if (channel != CH_TIMER_END && DayShade.checkin(s, System.currentTimeMillis())?.optString("kind") == "dnd") {
            b.setSilent(true)
        }
        if (s.optJSONObject("config")?.optBoolean("hidePrivate") == true) {
            val redacted = NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.drawable.lifeos_notify_small)
                .setContentTitle(context.applicationInfo.loadLabel(context.packageManager))
                .setContentText(Labels.get(s, publicKey))
                .build()
            b.setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(redacted)
        } else {
            b.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        }
        return b
    }

    /** Tap → the app's launcher activity with [Actions.EXTRA_OPEN]; [requestCode] keeps targets apart. */
    private fun openIntent(context: Context, target: JSONObject, requestCode: Int): PendingIntent? {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        launch.putExtra(Actions.EXTRA_OPEN, target.toString())
        return PendingIntent.getActivity(
            context,
            requestCode,
            launch,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private fun target(name: String, id: String? = null): JSONObject =
        JSONObject().put("target", name).apply { if (id != null) put("id", id) }

    /** Action intent for [NotifyReceiver]; `data` makes each (action, key) a distinct PendingIntent. */
    fun receiverIntent(context: Context, action: String, key: String): Intent =
        Intent(context, NotifyReceiver::class.java)
            .setAction(action)
            .setData(Uri.parse("lifeos-notify://action/${Uri.encode(key)}"))

    /** RemoteInput fills the intent, so it must be mutable (Android 12+); everything else is immutable. */
    private fun broadcast(context: Context, intent: Intent, mutable: Boolean): PendingIntent {
        val mutability = when {
            !mutable -> PendingIntent.FLAG_IMMUTABLE
            Build.VERSION.SDK_INT >= 31 -> PendingIntent.FLAG_MUTABLE
            else -> 0
        }
        return PendingIntent.getBroadcast(context, 0, intent, mutability or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun action(context: Context, label: String, intent: Intent): NotificationCompat.Action =
        NotificationCompat.Action.Builder(0, label, broadcast(context, intent, false)).build()

    private fun replyAction(context: Context, label: String, hint: String, intent: Intent): NotificationCompat.Action {
        val input = RemoteInput.Builder(Actions.TEXT).setLabel(hint).build()
        return NotificationCompat.Action.Builder(0, label, broadcast(context, intent, true))
            .addRemoteInput(input)
            .setAllowGeneratedReplies(false)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
            .setShowsUserInterface(false)
            .build()
    }

    // ---------- timer ----------

    fun showTimer(context: Context, s: JSONObject) {
        val t = s.optJSONObject("timer")
        if (t == null) cancel(context, ID_TIMER) else post(context, ID_TIMER, timerNote(context, s, t))
    }

    private fun timerNote(context: Context, s: JSONObject, t: JSONObject): Notification {
        val now = System.currentTimeMillis()
        val clock = Clock.of(t, now)
        val entryId = t.optString("entryId")
        val title = t.optString("title").ifEmpty { Labels.get(s, "timerNone") }
        val planned = if (t.isNull("plannedMs")) null else t.optLong("plannedMs")
        val text = when {
            clock.paused -> Labels.format(Labels.get(s, "timerPaused"), "time" to Clock.format(clock.elapsedMs))
            planned == null -> Labels.get(s, "timerStopwatch")
            clock.countDown -> Labels.format(Labels.get(s, "timerPomodoro"), "n" to planned / 60_000)
            else -> Labels.get(s, "timerOverrun")
        }
        val b = builder(context, s, CH_TIMER, "privateTimer")
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openIntent(context, target("timer"), ID_TIMER))
        if (clock.paused) {
            b.setShowWhen(false).setUsesChronometer(false)
            b.addAction(action(context, Labels.get(s, "resume"), receiverIntent(context, Actions.TIMER_RESUME, entryId)))
        } else {
            b.setShowWhen(true)
                .setWhen(clock.whenMs)
                .setUsesChronometer(true)
                .setChronometerCountDown(clock.countDown)
            b.addAction(action(context, Labels.get(s, "pause"), receiverIntent(context, Actions.TIMER_PAUSE, entryId)))
        }
        b.addAction(action(context, Labels.get(s, "stop"), receiverIntent(context, Actions.TIMER_STOP, entryId)))
        return b.build()
    }

    /** One alarm for the end of a running pomodoro; cancelled when paused, stopped or replaced. */
    fun scheduleTimerEnd(context: Context, s: JSONObject) {
        Alarms.cancel(context, Actions.TIMER_END, "timer")
        val t = s.optJSONObject("timer") ?: return
        val end = Clock.of(t, System.currentTimeMillis()).endAtMs ?: return
        Alarms.set(context, receiverIntent(context, Actions.TIMER_END, "timer"), end)
    }

    fun showTimerEnd(context: Context, s: JSONObject) {
        val t = s.optJSONObject("timer") ?: return
        if (t.isNull("plannedMs") || t.optBoolean("paused")) return
        // A stale alarm (the timer was resumed or replaced meanwhile) must not ring.
        val clock = Clock.of(t, System.currentTimeMillis() + 5_000)
        if (clock.countDown) return
        val title = t.optString("title").ifEmpty { Labels.get(s, "timerNone") }
        val minutes = t.optLong("plannedMs") / 60_000
        val b = builder(context, s, CH_TIMER_END, "privateTimer")
            .setContentTitle(Labels.get(s, "timerEndTitle"))
            .setContentText(Labels.format(Labels.get(s, "timerEndText"), "title" to title, "n" to minutes))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setContentIntent(openIntent(context, target("timer"), ID_TIMER_END))
        post(context, ID_TIMER_END, b.build())
    }

    // ---------- the current task (one notification) and the morning plan ----------

    /**
     * Shows what [DayShade] picks for now and sets the single alarm for the next change. Called by
     * that alarm, by actions in the shade, by JS with a new schedule and after a reboot.
     */
    fun refreshDay(context: Context, silent: Boolean) {
        val now = System.currentTimeMillis()
        var tick = DayShade.Tick(null, null, null, null)
        val s = NotifyStore.update(context) { s -> tick = DayShade.tick(s, now, silent) }
        // The «today» summary of the first version may still hang in the shade after an update.
        cancel(context, ID_TODAY)
        showTask(context, s, tick.task)
        tick.morning?.let { showMorning(context, s, it) }
        tick.evening?.let { showEvening(context, s, it) }
        showCheckin(context, s)
        val at = tick.nextAt
        if (at == null) {
            Alarms.cancel(context, Actions.DAY_TICK, DAY_KEY)
        } else {
            Alarms.set(context, receiverIntent(context, Actions.DAY_TICK, DAY_KEY), at)
        }
    }

    private fun showTask(context: Context, s: JSONObject, t: DayShade.Task?) {
        if (t == null) {
            cancel(context, ID_TASK)
            return
        }
        // One task — one notification: an earlier reminder of the same task gives way.
        if (t.alert) cancelReminder(context, t.taskId)
        post(context, ID_TASK, taskNote(context, s, t))
    }

    private fun taskNote(context: Context, s: JSONObject, t: DayShade.Task): Notification {
        val b = builder(context, s, if (t.next) CH_TODAY else CH_TASK, "privateTask")
            .setContentTitle(t.title)
            .setContentText(t.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(t.text))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(if (t.next) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
            // The same notification is redrawn many times: it rings only when the task starts.
            .setOnlyAlertOnce(false)
            .setSilent(!t.alert)
            .setShowWhen(false)
            .setContentIntent(openIntent(context, target("task", t.taskId), ID_TASK))
            .addAction(action(context, Labels.get(s, "done"), receiverIntent(context, Actions.TASK_DONE, t.taskId)))
        if (t.start) {
            b.addAction(action(context, Labels.get(s, "start"), receiverIntent(context, Actions.TASK_START, t.taskId)))
        }
        if (t.later) {
            b.addAction(action(context, Labels.get(s, "later"), receiverIntent(context, Actions.TASK_LATER, t.taskId)))
        }
        return b.build()
    }

    /** What the shade shows now, without marking anything as seen: [s] is a copy, never saved. */
    private fun peekTask(s: JSONObject): DayShade.Task? =
        if (s.has("day")) DayShade.tick(s, System.currentTimeMillis(), silent = true).task else null

    /** See [ShadeState.card]. */
    fun card(context: Context): ShadeState.Card? {
        val s = NotifyStore.state(context)
        val task = peekTask(s)
        if (task != null) return ShadeState.Card(ID_TASK, taskNote(context, s, task))
        val timer = s.optJSONObject("timer") ?: return null
        return ShadeState.Card(ID_TIMER, timerNote(context, s, timer))
    }

    /** See [ShadeState.redraw]. */
    fun restoreCards(context: Context) {
        val s = NotifyStore.state(context)
        showTimer(context, s)
        showTask(context, s, peekTask(s))
    }

    private fun showMorning(context: Context, s: JSONObject, m: JSONObject) {
        val b = builder(context, s, CH_PLAN, "privatePlan")
            .setContentTitle(m.optString("title"))
            .setContentText(m.optString("text"))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setWhen(m.optLong("at"))
            .setShowWhen(true)
            .addAction(action(context, Labels.get(s, "planOk"), receiverIntent(context, Actions.PLAN_OK, m.optString("date"))))
        openIntent(context, target("plan"), ID_PLAN)?.let { open ->
            b.setContentIntent(open)
            b.addAction(NotificationCompat.Action.Builder(0, Labels.get(s, "planOpen"), open).build())
        }
        post(context, ID_PLAN, b.build())
    }

    fun cancelMorning(context: Context) = cancel(context, ID_PLAN)

    /** «Time to plan tomorrow»: a tap opens the agent's conversation with this evening's message. */
    private fun showEvening(context: Context, s: JSONObject, e: JSONObject) {
        val (text, lines) = DayShade.eveningText(e)
        val b = builder(context, s, CH_PLAN, "privateEvening")
            .setContentTitle(e.optString("title"))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(lines.joinToString("\n")))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setWhen(e.optLong("at"))
            .setShowWhen(true)
            // Tomorrow's plan is of no use in the morning.
            .setTimeoutAfter(EVENING_TTL_MS)
            .setContentIntent(openIntent(context, target("evening", e.optString("date")), ID_EVENING))
        post(context, ID_EVENING, b.build())
    }

    /** The evening plan was opened in the app itself. */
    fun cancelEvening(context: Context) = cancel(context, ID_EVENING)

    // ---------- «What I'm doing» ----------

    /** The state while it lasts (with «End»); otherwise the buttons, if turned on in settings. */
    private fun showCheckin(context: Context, s: JSONObject) {
        val c = DayShade.checkin(s, System.currentTimeMillis())
        if (c == null && !s.optBoolean("checkinButtons")) {
            cancel(context, ID_CHECKIN)
            return
        }
        val b = builder(context, s, CH_CHECKIN, "privateCheckin")
            .setOngoing(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openIntent(context, target("plan"), ID_CHECKIN))
        if (c != null) {
            val key = when (c.optString("kind")) {
                "rest" -> "checkinOnRest"
                "dnd" -> "checkinOnDnd"
                else -> "checkinOnWorking"
            }
            val until = SimpleDateFormat("HH:mm", Locale.ROOT).format(Date(c.optLong("until")))
            b.setContentTitle(Labels.format(Labels.get(s, key), "time" to until))
            if (!c.isNull("text")) b.setContentText(c.optString("text"))
            b.addAction(action(context, Labels.get(s, "checkinEnd"), receiverIntent(context, Actions.CHECKIN_END, "checkin")))
        } else {
            b.setContentTitle(Labels.get(s, "checkinTitle"))
                .setContentText(Labels.get(s, "checkinText"))
                .addAction(
                    replyAction(
                        context,
                        Labels.get(s, "checkinWorking"),
                        Labels.get(s, "checkinWorkingHint"),
                        receiverIntent(context, Actions.CHECKIN_WORKING, "checkin"),
                    ),
                )
                .addAction(action(context, Labels.get(s, "checkinRest"), receiverIntent(context, Actions.CHECKIN_REST, "checkin")))
                .addAction(action(context, Labels.get(s, "checkinDnd"), receiverIntent(context, Actions.CHECKIN_DND, "checkin")))
        }
        post(context, ID_CHECKIN, b.build())
    }

    // ---------- agent ----------

    fun showAgent(context: Context, s: JSONObject, threadId: String) {
        val th = s.optJSONObject("agent")?.optJSONObject(threadId) ?: return
        val messages = th.optJSONArray("messages")?.objects().orEmpty()
        if (messages.isEmpty()) return
        val me = Person.Builder().setName(Labels.get(s, "me")).build()
        val bot = Person.Builder().setName(Labels.get(s, "agentName")).setBot(true).build()
        val style = NotificationCompat.MessagingStyle(me).setConversationTitle(th.optString("title").ifEmpty { null })
        for (m in messages.takeLast(AGENT_MESSAGES)) {
            val sender = if (m.optBoolean("user")) null else bot
            style.addMessage(NotificationCompat.MessagingStyle.Message(m.optString("text"), m.optLong("at"), sender))
        }
        val id = agentId(threadId)
        val b = builder(context, s, CH_AGENT, "privateAgent")
            .setStyle(style)
            .setContentTitle(th.optString("title").ifEmpty { Labels.get(s, "agentName") })
            .setContentText(messages.last().optString("text"))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            // A reply typed in the shade must not ring again.
            .setOnlyAlertOnce(messages.last().optBoolean("user"))
            .setContentIntent(openIntent(context, target("agent", threadId), id))
        val now = System.currentTimeMillis()
        val question = th.optJSONObject("question")?.takeIf { it.isNull("expiresAt") || it.optLong("expiresAt") > now }
        val options = question?.optJSONArray("options")?.objects().orEmpty()
        if (question == null || options.isEmpty()) {
            b.addAction(
                replyAction(
                    context,
                    Labels.get(s, "reply"),
                    Labels.get(s, "replyHint"),
                    receiverIntent(context, Actions.AGENT_REPLY, threadId),
                ),
            )
        } else {
            val questionId = question.optString("id")
            // The path of the intent keeps the buttons apart, the extras carry the answer.
            fun answer(key: String) = receiverIntent(context, Actions.ASK_ANSWER, questionId)
                .setData(Uri.parse("lifeos-notify://answer/${Uri.encode(key)}/${Uri.encode(questionId)}"))
                .putExtra(Actions.EXTRA_THREAD, threadId)
            options.forEachIndexed { i, o ->
                val label = o.optString("label")
                val intent = answer("option$i")
                    .putExtra(Actions.EXTRA_OPTION, o.optString("id"))
                    .putExtra(Actions.EXTRA_LABEL, label)
                b.addAction(action(context, label, intent))
            }
            if (question.optBoolean("other")) {
                val other = Labels.get(s, "askOther")
                b.addAction(replyAction(context, other, other, answer("other")))
            }
        }
        // An unanswered question leaves the shade when it closes.
        if (question != null && !question.isNull("expiresAt")) b.setTimeoutAfter(question.optLong("expiresAt") - now)
        post(context, id, b.build())
    }

    /** Appends one message to the saved conversation (keeps the last [AGENT_MESSAGES]). */
    fun appendAgent(s: JSONObject, threadId: String, text: String, user: Boolean) {
        val agent = s.optJSONObject("agent") ?: JSONObject().also { s.put("agent", it) }
        val th = agent.optJSONObject(threadId) ?: JSONObject().also { agent.put(threadId, it) }
        val list = th.optJSONArray("messages")?.objects().orEmpty() +
            JSONObject().put("text", text).put("user", user).put("at", System.currentTimeMillis())
        th.put("messages", JSONArray(list.takeLast(AGENT_MESSAGES)))
    }

    // ---------- quick capture ----------

    fun showQuick(context: Context, s: JSONObject) {
        if (!s.optBoolean("quick")) {
            cancel(context, ID_QUICK)
            return
        }
        val status = s.optString("quickStatus", "")
        val b = builder(context, s, CH_QUICK, "quickTitle")
            .setContentTitle(Labels.get(s, "quickTitle"))
            .setContentText(status.ifEmpty { Labels.get(s, "quickText") })
            .setOngoing(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(openIntent(context, target("app"), ID_QUICK))
            .addAction(replyAction(context, Labels.get(s, "quickNote"), Labels.get(s, "quickNoteHint"), receiverIntent(context, Actions.QUICK_NOTE, "note")))
            .addAction(replyAction(context, Labels.get(s, "quickTask"), Labels.get(s, "quickTaskHint"), receiverIntent(context, Actions.QUICK_TASK, "task")))
            .addAction(replyAction(context, Labels.get(s, "quickAgent"), Labels.get(s, "quickAgentHint"), receiverIntent(context, Actions.QUICK_AGENT, "agent")))
        post(context, ID_QUICK, b.build())
    }

    // ---------- reminders ----------

    fun showReminder(context: Context, s: JSONObject, item: JSONObject) {
        val taskId = item.optString("taskId")
        if (taskId.isEmpty()) return
        val id = reminderId(taskId)
        val b = builder(context, s, CH_REMINDERS, "privateReminder")
            .setContentTitle(item.optString("title"))
            .setContentText(item.optString("text"))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true)
            .setWhen(item.optLong("at"))
            .setShowWhen(true)
            .setContentIntent(openIntent(context, target("task", taskId), id))
            .addAction(action(context, Labels.get(s, "done"), receiverIntent(context, Actions.REMINDER_DONE, taskId)))
            .addAction(action(context, Labels.get(s, "snooze"), receiverIntent(context, Actions.REMINDER_SNOOZE, taskId)))
        post(context, id, b.build())
    }

    fun cancelReminder(context: Context, taskId: String) = cancel(context, reminderId(taskId))

    private fun reminderIntent(context: Context, id: String) = receiverIntent(context, Actions.REMINDER_FIRE, id)

    /**
     * Replaces the schedule with [items] (`{id, taskId, at, title, text}`); snoozed entries still
     * in the future are kept (JS does not know about them).
     */
    fun setReminders(context: Context, items: List<JSONObject>) {
        val now = System.currentTimeMillis()
        val s = NotifyStore.update(context) { s ->
            val old = s.optJSONArray("reminders")?.objects().orEmpty()
            for (o in old) Alarms.cancel(context, Actions.REMINDER_FIRE, o.optString("id"))
            val snoozed = old.filter { it.optBoolean("snoozed") && it.optLong("at") > now }
            val fresh = items.filter { it.optLong("at") > now && it.optString("id").isNotEmpty() }
            val byId = LinkedHashMap<String, JSONObject>()
            for (o in fresh + snoozed) byId[o.optString("id")] = o
            s.put("reminders", JSONArray(byId.values.sortedBy { it.optLong("at") }.take(MAX_REMINDERS)))
        }
        scheduleReminders(context, s)
    }

    private const val MAX_REMINDERS = 200

    private fun scheduleReminders(context: Context, s: JSONObject) {
        for (o in s.optJSONArray("reminders")?.objects().orEmpty()) {
            Alarms.set(context, reminderIntent(context, o.optString("id")), o.optLong("at"))
        }
    }

    /** Alarm fired: show it and drop it from the schedule (so a reboot does not repeat it). */
    fun fireReminder(context: Context, id: String) {
        var fired: JSONObject? = null
        val s = NotifyStore.update(context) { s ->
            val list = s.optJSONArray("reminders")?.objects().orEmpty()
            val item = list.firstOrNull { it.optString("id") == id }
            fired = item
            s.put("reminders", JSONArray(list.filter { it.optString("id") != id }))
            // Snooze needs the title and text after the entry left the schedule.
            if (item != null) {
                val last = s.optJSONObject("lastReminders") ?: JSONObject().also { s.put("lastReminders", it) }
                last.put(item.optString("taskId"), item)
                val keys = last.keys().asSequence().toList()
                if (keys.size > 20) {
                    keys.sortedBy { last.optJSONObject(it)?.optLong("at") ?: 0L }
                        .take(keys.size - 20)
                        .forEach { last.remove(it) }
                }
            }
        }
        fired?.let { showReminder(context, s, it) }
    }

    /** Removes every scheduled reminder of the task (done from the shade). */
    fun dropReminders(context: Context, s: JSONObject, taskId: String) {
        val list = s.optJSONArray("reminders")?.objects().orEmpty()
        val (gone, keep) = list.partition { it.optString("taskId") == taskId }
        for (o in gone) Alarms.cancel(context, Actions.REMINDER_FIRE, o.optString("id"))
        s.put("reminders", JSONArray(keep))
    }

    /** +10 min: a snoozed entry survives the next schedule from JS and a reboot. */
    fun snooze(context: Context, taskId: String) {
        val at = System.currentTimeMillis() + SNOOZE_MS
        val id = "snooze:$taskId"
        NotifyStore.update(context) { s ->
            val list = s.optJSONArray("reminders")?.objects().orEmpty()
            val source = list.firstOrNull { it.optString("taskId") == taskId } ?: s.optJSONObject("lastReminders")?.optJSONObject(taskId)
            val item = JSONObject()
                .put("id", id)
                .put("taskId", taskId)
                .put("at", at)
                .put("title", source?.optString("title") ?: "")
                .put("text", source?.optString("text") ?: "")
                .put("snoozed", true)
            s.put("reminders", JSONArray(list.filter { it.optString("id") != id } + item))
        }
        cancelReminder(context, taskId)
        Alarms.set(context, reminderIntent(context, id), at)
    }

    // ---------- restore ----------

    /** After a reboot or an update: notifications and alarms are gone — redraw and reschedule. */
    fun restoreAll(context: Context) {
        val now = System.currentTimeMillis()
        val missed = mutableListOf<JSONObject>()
        val s = NotifyStore.update(context) { s ->
            val list = s.optJSONArray("reminders")?.objects().orEmpty()
            val (past, future) = list.partition { it.optLong("at") <= now }
            missed += past.filter { now - it.optLong("at") <= MISSED_MS }
            s.put("reminders", JSONArray(future))
        }
        showTimer(context, s)
        scheduleTimerEnd(context, s)
        cancel(context, ID_TODAY)
        showQuick(context, s)
        scheduleReminders(context, s)
        for (m in missed) showReminder(context, s, m)
        // After the missed reminders: the current task replaces a reminder of the same task.
        if (hasSchedule(s)) refreshDay(context, silent = false)
    }

    /** Workspace only: Sport and Finance have neither. */
    private fun hasSchedule(s: JSONObject) = s.has("day") || s.has("checkin") || s.optBoolean("checkinButtons")

    /** Redraws what `configure` may change (language, lock-screen privacy). */
    fun redraw(context: Context, s: JSONObject) {
        ensureChannels(context, s)
        showTimer(context, s)
        cancel(context, ID_TODAY)
        if (hasSchedule(s)) refreshDay(context, silent = true)
        showQuick(context, s)
    }
}

/** AlarmManager: exact while idle when allowed, otherwise a 10-minute window. */
internal object Alarms {
    private fun manager(context: Context): AlarmManager? = context.getSystemService(AlarmManager::class.java)

    fun set(context: Context, intent: Intent, at: Long) {
        val am = manager(context) ?: return
        val pi = PendingIntent.getBroadcast(
            context,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        if (Notifier.exactAlarms(context)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                return
            } catch (e: SecurityException) {
                Log.w(TAG, "exact alarm refused, using a window")
            }
        }
        am.setWindow(AlarmManager.RTC_WAKEUP, at, Notifier.WINDOW_MS, pi)
    }

    fun cancel(context: Context, action: String, key: String) {
        val am = manager(context) ?: return
        val pi = PendingIntent.getBroadcast(
            context,
            0,
            Notifier.receiverIntent(context, action, key),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE,
        ) ?: return
        am.cancel(pi)
        pi.cancel()
    }
}

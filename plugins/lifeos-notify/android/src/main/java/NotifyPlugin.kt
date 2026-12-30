package app.lifeos.notify

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference

private const val EVENT = "action"

/**
 * Notification shade for Workspace (docs/workspace/PLAN.md, decision 11). JS pushes what to show
 * (`configure`, `timer`, `schedule`, `agent_reply`, `quick`, `checkin`,
 * `reminders`); everything is saved in
 * [NotifyStore] so [NotifyReceiver] can redraw it and reschedule alarms without the WebView.
 * Actions from the shade come back through the queue (`drain` / `ack`) and the `action` event.
 *
 * `@Command`s run on the IPC thread; state is touched only through [NotifyStore] (locked),
 * activity calls go through `runOnUiThread`.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class NotifyPlugin(private val activity: Activity) : Plugin(activity) {
    private val context get() = activity.applicationContext

    companion object {
        @Volatile
        private var live: WeakReference<NotifyPlugin>? = null

        /** A line was queued: wake JS if it listens (the app process and WebView are alive). */
        fun queued() {
            val plugin = live?.get() ?: return
            if (plugin.hasListener(EVENT)) plugin.trigger(EVENT, JSObject())
        }
    }

    override fun load(webView: WebView) {
        live = WeakReference(this)
        takeOpen(activity.intent)
    }

    /** Tap on a notification while the activity runs (launchMode singleTask). */
    override fun onNewIntent(intent: Intent) {
        if (takeOpen(intent)) queued()
    }

    /** An activity recreated in the same process never gets `load` again (Tauri loads a plugin once). */
    override fun onResume(activity: AppCompatActivity) {
        live = WeakReference(this)
        if (takeOpen(activity.intent)) queued()
    }

    /** A tap's target becomes an `open` line; the extra is removed so it is not replayed. */
    private fun takeOpen(intent: Intent?): Boolean {
        if (intent == null) return false
        val raw = intent.getStringExtra(Actions.EXTRA_OPEN) ?: return false
        intent.removeExtra(Actions.EXTRA_OPEN)
        val target = runCatching { JSONObject(raw) }.getOrNull() ?: return false
        NotifyStore.enqueue(context, "open", target)
        return true
    }

    private fun permission(): String = when {
        Build.VERSION.SDK_INT >= 33 && !Notifier.permissionGranted(context) ->
            (getPermissionState("notifications") ?: PermissionState.PROMPT).toString()
        // Below 13 there is no runtime permission, only the app's switch in system settings.
        !Notifier.canPost(context) -> PermissionState.DENIED.toString()
        else -> PermissionState.GRANTED.toString()
    }

    private fun statusJs(): JSObject {
        val o = JSObject()
        o.put("supported", true)
        o.put("permission", permission())
        o.put("exactAlarms", Notifier.exactAlarms(context))
        return o
    }

    @Command
    fun status(invoke: Invoke) {
        invoke.resolve(statusJs())
    }

    /** POST_NOTIFICATIONS dialog on Android 13+; resolves the status either way. */
    @Command
    fun requestPermission(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 33 || Notifier.permissionGranted(context)) {
            invoke.resolve(statusJs())
            return
        }
        requestPermissionForAlias("notifications", invoke, "permissionDone")
    }

    @PermissionCallback
    private fun permissionDone(invoke: Invoke) {
        val s = NotifyStore.state(context)
        // Granted now: draw what was saved while it was not allowed.
        Notifier.redraw(context, s)
        invoke.resolve(statusJs())
    }

    /** `{kind: "notifications" | "exactAlarms"}` — the system settings page of this app. */
    @Command
    fun openSettings(invoke: Invoke) {
        val pkg = context.packageName
        val kind = invoke.getArgs().optString("kind", "notifications")
        val intent = when {
            kind == "exactAlarms" && Build.VERSION.SDK_INT >= 31 ->
                Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$pkg"))
            kind == "notifications" && Build.VERSION.SDK_INT >= 26 ->
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
            else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        }
        activity.runOnUiThread {
            try {
                activity.startActivity(intent)
                invoke.resolve()
            } catch (e: Exception) {
                Log.w(TAG, "settings not opened: ${e.javaClass.simpleName}")
                invoke.reject("Settings could not be opened")
            }
        }
    }

    /** `{hidePrivate, labels}` — lock-screen privacy and strings in the app language. */
    @Command
    fun configure(invoke: Invoke) {
        val args = invoke.getArgs()
        val s = NotifyStore.update(context) { s ->
            s.put(
                "config",
                JSONObject()
                    .put("hidePrivate", args.optBoolean("hidePrivate"))
                    .put("labels", args.optJSONObject("labels") ?: JSONObject()),
            )
        }
        Notifier.redraw(context, s)
        invoke.resolve()
    }

    /** `{timer: {entryId, title, plannedMs|null, elapsedMs, at, paused, taskId|null, taskDone} | null}`. */
    @Command
    fun timer(invoke: Invoke) {
        val t = invoke.getArgs().optJSONObject("timer")
        val s = NotifyStore.update(context) { s -> if (t == null) s.remove("timer") else s.put("timer", t) }
        Notifier.showTimer(context, s)
        Notifier.scheduleTimerEnd(context, s)
        // «Start» of the task notification depends on the timer.
        if (s.has("day")) Notifier.refreshDay(context, silent = true)
        invoke.resolve()
    }

    /**
     * `{day: {timeZone, until, tasks, nudgeGapMs, quiet, slots, mornings, evenings, eveningSeen} | null, visible}` — replaces
     * the task schedule of the next days (see [DayShade]); `visible` — the app is on screen, so
     * nothing rings.
     */
    @Command
    fun schedule(invoke: Invoke) {
        val args = invoke.getArgs()
        val day = args.optJSONObject("day")
        val s = NotifyStore.update(context) { s ->
            if (day == null) {
                s.remove("day")
            } else {
                s.put("day", day)
                // JS may have read the database before it applied what was done in the shade.
                for (id in NotifyStore.pendingDone(context)) DayShade.dropTask(s, id)
            }
        }
        val shown = s.optJSONObject("log")?.optString("evening").orEmpty()
        if (shown.isNotEmpty() && day?.optString("eveningSeen").orEmpty() >= shown) Notifier.cancelEvening(context)
        Notifier.refreshDay(context, silent = args.optBoolean("visible"))
        invoke.resolve()
    }

    /** `{threadId, title, messages: [{text, user, at}], question: {id, options: [{id, label}], other,
     * expiresAt|null} | null}` — the latest messages of the conversation and its open question. */
    @Command
    fun agentReply(invoke: Invoke) {
        val args = invoke.getArgs()
        val threadId = args.optString("threadId", "")
        if (threadId.isEmpty()) {
            invoke.reject("threadId is required")
            return
        }
        val messages = args.optJSONArray("messages")?.objects().orEmpty().takeLast(Notifier.AGENT_MESSAGES)
        val s = NotifyStore.update(context) { s ->
            val agent = s.optJSONObject("agent") ?: JSONObject()
            // Keep only a few conversations in the file.
            val keys = agent.keys().asSequence().toList()
            if (keys.size >= 5 && !agent.has(threadId)) agent.remove(keys.first())
            agent.put(threadId, JSONObject().put("title", args.optString("title", "")).put("messages", JSONArray(messages)).put("question", args.optJSONObject("question") ?: JSONObject.NULL))
            s.put("agent", agent)
        }
        Notifier.showAgent(context, s, threadId)
        invoke.resolve()
    }

    /** `{enabled}` — the persistent quick-capture notification. */
    @Command
    fun quick(invoke: Invoke) {
        val enabled = invoke.getArgs().optBoolean("enabled")
        val s = NotifyStore.update(context) { s ->
            s.put("quick", enabled)
            s.remove("quickStatus")
        }
        Notifier.showQuick(context, s)
        invoke.resolve()
    }

    /**
     * `{checkin: {kind, text|null, at, until} | null, buttons}` — «What I'm doing» (also a past
     * state, see [DayShade]) and whether to keep its buttons in the shade.
     */
    @Command
    fun checkin(invoke: Invoke) {
        val args = invoke.getArgs()
        val c = args.optJSONObject("checkin")
        NotifyStore.update(context) { s ->
            if (c == null) s.remove("checkin") else s.put("checkin", c)
            s.put("checkinButtons", args.optBoolean("buttons"))
        }
        Notifier.refreshDay(context, silent = true)
        invoke.resolve()
    }

    /** `{data}` — what the home screen widget shows (see [HomeWidget]). */
    @Command
    fun widget(invoke: Invoke) {
        val data = invoke.getArgs().optJSONObject("data")
        if (data != null) HomeWidget.save(context, data)
        invoke.resolve()
    }

    /** Asks the launcher to add the widget to the home screen (Android 8+). `{asked}`. */
    @Command
    fun widgetPin(invoke: Invoke) {
        var asked = false
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = android.appwidget.AppWidgetManager.getInstance(context)
            if (manager.isRequestPinAppWidgetSupported) {
                asked = manager.requestPinAppWidget(HomeWidget.component(context), null, null)
            }
        }
        val o = JSObject()
        o.put("asked", asked)
        invoke.resolve(o)
    }

    /** `{items: [{id, taskId, at, title, text}]}` — replaces the reminder schedule. */
    @Command
    fun reminders(invoke: Invoke) {
        val items = invoke.getArgs().optJSONArray("items")?.objects().orEmpty()
        Notifier.setReminders(context, items)
        invoke.resolve()
    }

    /** `{lines: string[]}` — every queued action (JSON lines), oldest first. */
    @Command
    fun drain(invoke: Invoke) {
        val lines = JSArray()
        for (line in NotifyStore.queued(context)) lines.put(line)
        val o = JSObject()
        o.put("lines", lines)
        invoke.resolve(o)
    }

    /** `{ids: string[]}` — applied actions leave the queue. */
    @Command
    fun ack(invoke: Invoke) {
        val arr = invoke.getArgs().optJSONArray("ids") ?: JSONArray()
        val ids = (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotEmpty() } }.toSet()
        if (ids.isNotEmpty()) NotifyStore.ack(context, ids)
        invoke.resolve()
    }
}

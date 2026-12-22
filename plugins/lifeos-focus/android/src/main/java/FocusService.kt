package app.lifeos.focus

import android.app.KeyguardManager
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import app.lifeos.notify.ShadeState
import org.json.JSONObject
import java.util.TimeZone

/**
 * Lives only while [FocusRule] says there is a task. Once a second, with the screen on, it asks
 * which app is in front; over an app the owner chose it shows [PlanWindow] (mode «plan») or posts
 * a notification («remind»).
 *
 * The package name in front is kept in memory only; what is stored is how many times the window
 * came up and when «Close» was pressed ([FocusStore]). Everything but the usage query runs on the
 * main thread. Fail-safe: any error or unclear state means "no window", and the window dies with
 * the process.
 */
class FocusService : Service() {
    internal companion object {
        /** The started service; null — there is no task now, or the system refused to start it. */
        @Volatile
        private var live: FocusService? = null

        val running: Boolean get() = live != null

        /** The plan, the settings or permissions changed: decide again now. */
        fun recheck() {
            live?.let { it.handler.post(it.changed) }
        }

        private const val POLL_MS = 1_000L

        /** While the window is up: it should go away soon after the app under it does. */
        private const val POLL_SHOWN_MS = 500L

        /** The rule is asked again at least this often (the clock may have been changed). */
        private const val RULE_MS = 60_000L

        /** A gap this short («5 more min», the next task) is waited out instead of a restart. */
        private const val LINGER_MS = 10 * 60_000L

        /** The system lets go of the notification a moment after `stopForeground` returns. */
        private const val RELEASE_MS = 500L

        /** The first query: which app was already open. Later ones overlap a little. */
        private const val LOOKBACK_MS = 12 * 60 * 60_000L
        private const val OVERLAP_MS = 5_000L

        /** Workspace needs a moment to come to the front, or the window would flash again. */
        private const val OPENING_MS = 3_000L

        private const val NEVER_TTL_MS = 60_000L
    }

    private val handler = Handler(Looper.getMainLooper())
    private val worker = HandlerThread("lifeos-focus")
    private lateinit var background: Handler
    private lateinit var window: PlanWindow

    private val changed = Runnable {
        ruleAt = 0L
        poll()
    }
    private val pollLater = Runnable { poll() }

    private var front: String? = null

    /** A query is on its way: its answer will schedule the next one. */
    private var asking = false
    private var since = 0L
    private var task: FocusRule.Task? = null
    private var ruleAt = 0L
    private var ruleUntil = 0L

    private var never: Set<String> = FocusGate.NEVER
    private var neverAt = 0L

    /**
     * No window until then (uptime): a button has just been pressed, and what it changed asks for
     * a new check at once, while the old app is still in front.
     */
    private var holdUntil = 0L

    private var cardId = 0
    private var startId = 0
    private var stopping = false

    /** The app and task «Remind» has already been decided for. */
    private var reminded: String? = null

    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) window.hide() else handler.post(changed)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        live = this
        window = PlanWindow(this)
        worker.start()
        background = Handler(worker.looper)
        ContextCompat.registerReceiver(
            this,
            events,
            IntentFilter(Intent.ACTION_SCREEN_ON).apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_USER_PRESENT)
                addAction(Intent.ACTION_TIME_CHANGED)
                addAction(Intent.ACTION_TIMEZONE_CHANGED)
            },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }

    /** Sticky: after the process was killed the system starts it again, with a null intent. */
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        this.startId = startId
        live = this
        stopping = false
        if (!attach()) {
            stopSelf()
            return START_NOT_STICKY
        }
        handler.post(changed)
        return START_STICKY
    }

    override fun onDestroy() {
        if (live === this) live = null
        handler.removeCallbacksAndMessages(null)
        runCatching { unregisterReceiver(events) }
        window.hide()
        worker.quitSafely()
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        window.rebuild()
    }

    // ---------- the notification ----------

    /** Hangs on the card of the current task, so that the shade has no second notification. */
    private fun attach(): Boolean = try {
        val card = ShadeState.card(this)
        val id = card?.id ?: FocusReminder.WATCH_ID
        ServiceCompat.startForeground(
            this,
            id,
            card?.notification ?: FocusReminder.watching(this),
            if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0,
        )
        val moved = cardId != 0 && cardId != id
        cardId = id
        // The system has removed the notification it was on: the shade may still need it.
        if (moved) handler.postDelayed({ if (!stopping) ShadeState.redraw(this) }, RELEASE_MS)
        true
    } catch (e: Exception) {
        Log.w(TAG, "the service could not come to the foreground: ${e.javaClass.simpleName}")
        false
    }

    private fun finish() {
        if (stopping) return
        stopping = true
        window.hide()
        FocusReminder.cancel(this)
        // Detach, not remove: the card belongs to the shade, which puts it right a moment later.
        ServiceCompat.stopForeground(
            this,
            if (cardId == FocusReminder.WATCH_ID) ServiceCompat.STOP_FOREGROUND_REMOVE else ServiceCompat.STOP_FOREGROUND_DETACH,
        )
        cardId = 0
        handler.postDelayed({
            if (stopping) {
                ShadeState.redraw(this)
                live = null
                // Does nothing if a new start is already on its way.
                stopSelf(startId)
                // A task may have begun meanwhile.
                FocusControl.sync(applicationContext)
            }
        }, RELEASE_MS)
    }

    // ---------- which app is in front ----------

    private fun poll() {
        handler.removeCallbacks(pollLater)
        if (stopping || asking) return
        try {
            if (!refreshRule()) return
        } catch (e: Exception) {
            failed(e)
        }
        // Screen off: ACTION_SCREEN_ON continues.
        if (getSystemService(PowerManager::class.java)?.isInteractive != true) {
            window.hide()
            return
        }
        val now = System.currentTimeMillis()
        if (task == null) {
            window.hide()
            handler.postDelayed(pollLater, (ruleUntil - now).coerceIn(POLL_MS, RULE_MS))
            return
        }
        asking = true
        background.post {
            val resumed = runCatching { resumed(now) }
            handler.post {
                asking = false
                if (!stopping && live === this) {
                    resumed.fold({ answered(it) }, { failed(it) })
                    handler.postDelayed(pollLater, if (window.pkg == null) POLL_MS else POLL_SHOWN_MS)
                }
            }
        }
    }

    /** Packages whose activities came to the front since the last query, oldest first. */
    private fun resumed(now: Long): List<String> {
        val manager = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return emptyList()
        val from = if (since == 0L || since > now) now - LOOKBACK_MS else since - OVERLAP_MS
        // Null while the user is locked (Android 11+).
        val events = manager.queryEvents(from, now) ?: return emptyList()
        since = now
        val out = ArrayList<String>()
        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            if (e.eventType == UsageEvents.Event.ACTIVITY_RESUMED) e.packageName?.let { out.add(it) }
        }
        return out
    }

    // ---------- the decision ----------

    /** false — there is nothing to watch for, the service is stopping. */
    private fun refreshRule(): Boolean {
        val now = System.currentTimeMillis()
        if (ruleAt != 0L && now in ruleAt until ruleUntil) return true
        val config = FocusStore.config(this)
        val tick = FocusRule.at(ShadeState.read(this), FocusStore.local(this), now)
        val next = tick.nextAt
        task = tick.task
        if (!config.on || !Access.enough(this, config.mode) || (task == null && (next == null || next - now > LINGER_MS))) {
            finish()
            return false
        }
        ruleAt = now
        ruleUntil = minOf(now + RULE_MS, next ?: Long.MAX_VALUE)
        if (task == null) FocusReminder.cancel(this)
        val id = ShadeState.card(this)?.id ?: FocusReminder.WATCH_ID
        if (id != cardId) attach()
        return true
    }

    private fun answered(resumed: List<String>) {
        try {
            front = FocusGate.front(front, resumed)
            decide()
        } catch (e: Exception) {
            failed(e)
        }
    }

    private fun decide() {
        val config = FocusStore.config(this)
        val now = System.currentTimeMillis()
        val t = task
        val pkg = front?.takeIf { it in config.apps }
        if (t == null || pkg == null || SystemClock.uptimeMillis() < holdUntil || !calm() || pkg in never()) {
            window.hide()
            if (pkg == null) reminded = null
            return
        }
        if (config.mode == Mode.REMIND) {
            window.hide()
            remind(t, pkg, now)
            return
        }
        if (FocusGate.closed(FocusStore.recentCloses(this), pkg, t.taskId, now)) {
            window.hide()
            return
        }
        val state = ShadeState.read(this)
        val shown = window.pkg
        val content = PlanWindow.Content(pkg, t, FocusRule.plan(state, t.taskId, now), timerOn(state, t.taskId))
        if (window.show(content) && shown != pkg) FocusStore.countShow(this, pkg, today(now))
    }

    private fun timerOn(state: JSONObject, taskId: String): Boolean =
        state.optJSONObject("timer")?.opt("taskId") == taskId

    private fun never(): Set<String> {
        val now = System.currentTimeMillis()
        if (now - neverAt !in 0 until NEVER_TTL_MS) {
            never = NeverBlock.packages(this)
            neverAt = now
        }
        return never
    }

    private fun today(now: Long) = FocusRule.dateOf(now, TimeZone.getDefault())

    /** Unlocked and no call: otherwise nothing may cover the screen. */
    private fun calm(): Boolean {
        val keyguard = getSystemService(KeyguardManager::class.java)
        val audio = getSystemService(AudioManager::class.java)
        if (keyguard == null || audio == null) return false
        // Internet calls (a messenger the owner chose) use MODE_IN_COMMUNICATION.
        return !keyguard.isKeyguardLocked && audio.mode == AudioManager.MODE_NORMAL
    }

    /** Something unexpected: get out of the way; the next poll starts from scratch. */
    private fun failed(e: Throwable) {
        Log.e(TAG, "no window: ${e.javaClass.simpleName}")
        window.hide()
    }

    /** When a chosen app is opened (or a task starts over it), at most once per 20 min. */
    private fun remind(task: FocusRule.Task, pkg: String, now: Long) {
        val key = "$pkg ${task.taskId}"
        if (reminded == key) return
        reminded = key
        if (now - FocusStore.remindedAt(this) in 0 until FocusReminder.GAP_MS) return
        if (FocusReminder.show(this, task, pkg)) FocusStore.reminded(this, now)
    }

    // ---------- buttons of the window ----------

    /** «Close»: into the app; the press goes to the day report and holds for 10 min. */
    internal fun onClose(pkg: String, task: FocusRule.Task) {
        val now = System.currentTimeMillis()
        act { FocusStore.countClose(this, Press(now, pkg, task.taskId, task.name), today(now)) }
    }

    /** «5 more min»: no window over any app for this task. */
    internal fun onExtra(task: FocusRule.Task) = act {
        val now = System.currentTimeMillis()
        // The day of the plan's time zone, as [FocusRule] compares it.
        val zone = ShadeState.read(this).optJSONObject("day")?.optString("timeZone")?.let { ShadeState.zone(it) }
        FocusStore.extra(this, task.taskId, FocusRule.dateOf(now, zone ?: TimeZone.getDefault()), now)
        FocusControl.sync(this)
    }

    internal fun onComplete(task: FocusRule.Task) = act { ShadeState.completeTask(this, task.taskId) }

    internal fun onOpen(task: FocusRule.Task, start: Boolean) = act(OPENING_MS) {
        ShadeState.openTask(this, task.taskId)?.let { startActivity(it) }
        if (start) ShadeState.startTask(this, task.taskId)
    }

    private fun act(delayMs: Long = POLL_MS, block: () -> Unit) {
        holdUntil = SystemClock.uptimeMillis() + delayMs
        try {
            block()
        } catch (e: Exception) {
            // Not saved or not opened: the owner still gets into the app, the window comes back later.
            Log.e(TAG, "the button failed: ${e.javaClass.simpleName}")
        }
        window.hide()
        handler.removeCallbacks(pollLater)
        ruleAt = 0L
        handler.postDelayed(pollLater, delayMs)
    }
}

package app.lifeos.focus

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import app.lifeos.notify.ShadeState
import java.util.TimeZone

internal const val TAG = "LifeosFocus"

/**
 * Sees which app came to the front and, while [FocusRule] says there is a task, covers the apps
 * the owner chose with [FocusStubActivity] (mode «block») or posts a notification («remind»).
 *
 * The package name in front is kept in memory only: never logged, stored or sent. Everything runs
 * on the main thread. Fail-safe: any error or unclear state means "do not block", and if the
 * process dies the screen dies with it.
 */
class FocusService : AccessibilityService() {
    companion object {
        /** The connected service; null — turned off or not started by the system yet. */
        @Volatile
        private var live: FocusService? = null

        val running: Boolean get() = live != null

        /** Settings or exceptions changed: decide again now. */
        fun recheck() {
            live?.let { it.handler.post(it.tick) }
        }

        /** The owner left the blocked app from the screen over it. */
        internal fun left() {
            live?.front = null
        }

        /** Checked again at least this often while a chosen app is in front. */
        private const val RECHECK_MS = 60_000L
        private const val NEVER_TTL_MS = 60_000L
    }

    private val handler = Handler(Looper.getMainLooper())
    private val tick = Runnable { evaluate(opened = false) }
    private val shadeListener = Runnable { handler.post(tick) }
    private val gate = StubGate()

    /** App in front; null — unknown (nothing is blocked until the next window event). */
    private var front: String? = null

    /** The opening of [front] has been counted / reminded of. */
    private var handled = false
    private var remindedTask: String? = null
    private var overApps: Set<String> = FocusGate.OVER_APPS
    private var never: Set<String> = FocusGate.NEVER
    private var neverAt = 0L
    private var registered = false

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            handler.post(tick)
        }
    }

    override fun onServiceConnected() {
        live = this
        if (registered) return
        registered = true
        ShadeState.addListener(shadeListener)
        try {
            // Handler time stops while the phone sleeps: decide again when it wakes.
            registerReceiver(
                screen,
                IntentFilter(Intent.ACTION_SCREEN_ON).apply {
                    addAction(Intent.ACTION_USER_PRESENT)
                    addAction(Intent.ACTION_TIME_CHANGED)
                    addAction(Intent.ACTION_TIMEZONE_CHANGED)
                },
            )
        } catch (e: Exception) {
            Log.w(TAG, "screen events unavailable: ${e.javaClass.simpleName}")
        }
    }

    override fun onUnbind(intent: Intent?): Boolean {
        stop()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        stop()
        super.onDestroy()
    }

    override fun onInterrupt() = Unit

    private fun stop() {
        if (live === this) live = null
        handler.removeCallbacksAndMessages(null)
        front = null
        if (registered) {
            registered = false
            ShadeState.removeListener(shadeListener)
            runCatching { unregisterReceiver(screen) }
        }
        FocusStubActivity.close()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        try {
            val config = FocusStore.config(this)
            if (!config.on) {
                front = null
                return
            }
            val pkg = event.packageName?.toString() ?: return
            val window = event.className?.toString() ?: ""
            if (window == FocusStubActivity::class.java.name) return
            val activity = isActivity(pkg, window)
            // Our own screen covers the blocked app: that app is still the one "in front".
            if (pkg == packageName && !activity && FocusStubActivity.covers(front)) return
            refreshSystemApps()
            val next = FocusGate.foreground(front, pkg, activity, config.apps, overApps)
            if (next != front) handled = false
            front = next
            if (next != null && next == pkg && next in config.apps) evaluate(opened = true)
        } catch (e: Exception) {
            failed(e)
        }
    }

    private fun isActivity(pkg: String, name: String): Boolean = name.isNotEmpty() && try {
        packageManager.getActivityInfo(ComponentName(pkg, name), 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    private fun refreshSystemApps() {
        val now = System.currentTimeMillis()
        if (now - neverAt in 0 until NEVER_TTL_MS) return
        neverAt = now
        never = NeverBlock.packages(this)
        overApps = FocusGate.OVER_APPS + runCatching { NeverBlock.keyboards(this) }.getOrDefault(emptySet())
    }

    private fun evaluate(opened: Boolean) {
        try {
            handler.removeCallbacks(tick)
            decide(opened)
        } catch (e: Exception) {
            failed(e)
        }
    }

    /** Something unexpected: get out of the way. The next window event starts from scratch. */
    private fun failed(e: Exception) {
        Log.e(TAG, "not blocking: ${e.javaClass.simpleName}")
        front = null
        handler.removeCallbacks(tick)
        FocusStubActivity.close()
    }

    private fun decide(opened: Boolean) {
        val config = FocusStore.config(this)
        val now = System.currentTimeMillis()
        val covered = FocusStubActivity.pkg
        val pkg = front?.takeIf { config.on && it in config.apps && it !in never }
        if (pkg == null && covered == null) {
            if (!config.on) FocusReminder.cancel(this)
            return
        }

        val r = FocusRule.at(ShadeState.read(this), FocusStore.local(this), now)
        var wait = minOf(RECHECK_MS, (r.nextAt ?: Long.MAX_VALUE) - now)
        val task = r.task
        if (task == null) FocusReminder.cancel(this)
        if (task == null || config.mode != Mode.BLOCK || (covered != null && covered !in config.apps)) {
            FocusStubActivity.close()
        }
        if (task != null && pkg != null && calm()) {
            when (config.mode) {
                Mode.BLOCK -> if (block(task, pkg, now, opened)) wait = minOf(wait, StubGate.SETTLE_MS + 100)
                Mode.REMIND -> remind(task, pkg, now)
                Mode.OFF -> Unit
            }
        }
        handler.postDelayed(tick, maxOf(wait, 200L))
    }

    /** Unlocked, screen on, no call: otherwise nothing may cover the screen. */
    private fun calm(): Boolean {
        val power = getSystemService(PowerManager::class.java)
        val keyguard = getSystemService(KeyguardManager::class.java)
        val audio = getSystemService(AudioManager::class.java)
        if (power == null || keyguard == null || audio == null) return false
        // Internet calls (a messenger the owner chose to block) use MODE_IN_COMMUNICATION.
        return power.isInteractive && !keyguard.isKeyguardLocked && audio.mode == AudioManager.MODE_NORMAL
    }

    /** true — the screen was launched, look again soon whether it really appeared. */
    private fun block(task: FocusRule.Task, pkg: String, now: Long, opened: Boolean): Boolean {
        val visible = FocusStubActivity.covers(pkg)
        if (visible) gate.seen()
        return when (gate.decide(now, visible, FocusStubActivity.split, opened)) {
            StubAct.NONE -> {
                if (visible) FocusStubActivity.refresh()
                !visible
            }
            StubAct.SHOW -> {
                count(pkg, now)
                try {
                    startActivity(FocusStubActivity.intent(this, pkg))
                } catch (e: Exception) {
                    // The gate sees that nothing appeared and goes to the home screen instead.
                    Log.w(TAG, "screen not shown: ${e.javaClass.simpleName}")
                }
                true
            }
            StubAct.HOME -> {
                front = null
                performGlobalAction(GLOBAL_ACTION_HOME)
                FocusStubActivity.close()
                // Without the screen the owner should still learn why the app went away.
                FocusReminder.show(this, task, pkg)
                false
            }
        }
    }

    /** One opening — one attempt, however many times the screen had to be shown for it. */
    private fun count(pkg: String, now: Long) {
        if (handled) return
        handled = true
        FocusStore.countAttempt(this, pkg, FocusRule.dateOf(now, TimeZone.getDefault()))
    }

    /** When a chosen app is opened (or a task starts over it), at most once per 20 min. */
    private fun remind(task: FocusRule.Task, pkg: String, now: Long) {
        if (handled && remindedTask == task.taskId) return
        handled = true
        remindedTask = task.taskId
        if (now - FocusStore.remindedAt(this) in 0 until FocusReminder.GAP_MS) return
        if (FocusReminder.show(this, task, pkg)) FocusStore.reminded(this, now)
    }
}

package app.lifeos.focus

import android.Manifest
import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Log
import androidx.core.content.ContextCompat
import app.lifeos.notify.ShadeState

internal const val TAG = "LifeosFocus"

/** What the owner has to allow in system settings. */
internal object Access {
    fun usage(context: Context): Boolean {
        val ops = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        // Deprecated in 29 in favour of unsafeCheckOpNoThrow, which is deprecated in 36: same result.
        @Suppress("DEPRECATION")
        return when (ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)) {
            AppOpsManager.MODE_ALLOWED -> true
            // Never changed by the owner: decided by the (system-only) permission itself.
            AppOpsManager.MODE_DEFAULT ->
                context.checkCallingOrSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED
            else -> false
        }
    }

    fun overlay(context: Context): Boolean = Settings.canDrawOverlays(context)

    fun exactAlarms(context: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager::class.java)?.canScheduleExactAlarms() == true

    /** «Remind» only posts notifications, so it does not need the window. */
    fun enough(context: Context, mode: Mode): Boolean = usage(context) && (mode == Mode.REMIND || overlay(context))
}

/**
 * Starts [FocusService] when a task begins and sets one alarm for the next moment when that may
 * change. Called on every change of the shade state (a new plan from JS, «Done», «Later», the
 * timer), by its own alarm, after a reboot and after a change of the settings.
 */
internal object FocusControl {
    private const val WINDOW_MS = 10 * 60_000L

    fun sync(context: Context) {
        try {
            val config = FocusStore.config(context)
            if (!config.on || !Access.enough(context, config.mode)) {
                alarm(context, null)
                FocusService.recheck()
                return
            }
            val tick = FocusRule.at(ShadeState.read(context), FocusStore.local(context), System.currentTimeMillis())
            // Also set while the service runs: it brings the service back if the system killed it.
            alarm(context, tick.nextAt)
            if (FocusService.running) FocusService.recheck() else if (tick.task != null) start(context)
        } catch (e: Exception) {
            Log.w(TAG, "not watching: ${e.javaClass.simpleName}")
        }
    }

    /**
     * Android 12+ refuses to start it from the background, except (among others) from an exact
     * alarm, a notification button and a reboot — the ways [sync] is called with the app closed.
     */
    private fun start(context: Context) {
        try {
            ContextCompat.startForegroundService(context, Intent(context, FocusService::class.java))
        } catch (e: IllegalStateException) {
            // ForegroundServiceStartNotAllowedException: opening Workspace starts it; `status` tells JS.
            Log.w(TAG, "the service was not allowed to start")
        }
    }

    private fun alarm(context: Context, at: Long?) {
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        val pi = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, FocusReceiver::class.java).setAction(FocusReceiver.TICK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        if (at == null) {
            am.cancel(pi)
            return
        }
        if (Access.exactAlarms(context)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                return
            } catch (e: SecurityException) {
                Log.w(TAG, "exact alarm refused, using a window")
            }
        }
        am.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, pi)
    }
}

/** The alarm of [FocusControl] and system events (reboot, update of the app, exact alarms allowed). */
class FocusReceiver : BroadcastReceiver() {
    internal companion object {
        const val TICK = "app.lifeos.focus.TICK"
    }

    override fun onReceive(context: Context, intent: Intent) = FocusControl.sync(context.applicationContext)
}

/** Not a provider of anything: listens to the shade from the very start of the process. */
class FocusInit : ContentProvider() {
    override fun onCreate(): Boolean {
        val app = context?.applicationContext ?: return false
        ShadeState.addListener(Runnable { FocusControl.sync(app) })
        return true
    }

    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null

    override fun getType(uri: Uri): String? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, s: String?, a: Array<out String>?): Int = 0

    override fun update(uri: Uri, values: ContentValues?, s: String?, a: Array<out String>?): Int = 0
}

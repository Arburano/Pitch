package app.lifeos.usage

import android.Manifest
import android.app.Activity
import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Process
import android.provider.Settings
import android.util.Base64
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

private const val TAG = "LifeosUsage"
/** Events are read from this long before the range, to see the app already open at its start. */
private const val LOOKBACK_MS = 12L * 60 * 60 * 1000
private const val ICON_PX = 96
private const val MAX_ICONS = 100

/** Screens over other apps (lock screen, dialogs, permission prompts), not apps the owner uses. */
private val SYSTEM_UI = setOf(
    "android",
    "com.android.systemui",
    "com.android.permissioncontroller",
    "com.google.android.permissioncontroller",
)

/**
 * App usage for the day report (docs/workspace/PLAN.md, decision 17). Reads events only when the
 * app asks; package names and times never go to the log.
 */
@TauriPlugin
class UsagePlugin(private val activity: Activity) : Plugin(activity) {
    private fun granted(): Boolean {
        val ops = activity.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        // Deprecated in 29 in favour of unsafeCheckOpNoThrow, which is deprecated in 36: same result.
        @Suppress("DEPRECATION")
        val mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), activity.packageName)
        return when (mode) {
            AppOpsManager.MODE_ALLOWED -> true
            // Never changed by the owner: decided by the (system-only) permission itself.
            AppOpsManager.MODE_DEFAULT ->
                activity.checkSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED
            else -> false
        }
    }

    /** `{supported, granted}`. */
    @Command
    fun status(invoke: Invoke) {
        val o = JSObject()
        o.put("supported", true)
        o.put("granted", granted())
        invoke.resolve(o)
    }

    /** Opens "Usage access" — for this app when the system has such a page, otherwise the list. `{opened}`. */
    @Command
    fun openSettings(invoke: Invoke) {
        val own = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
        val opened = open(own) || open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        val o = JSObject()
        o.put("opened", opened)
        invoke.resolve(o)
    }

    private fun open(intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (e: ActivityNotFoundException) {
        false
    } catch (e: SecurityException) {
        false
    }

    /** Commands arrive on the UI thread; a week of events or many icons take too long for it. */
    private fun background(invoke: Invoke, op: String, block: () -> JSObject) {
        thread(name = "lifeos-usage") {
            try {
                invoke.resolve(block())
            } catch (e: Exception) {
                Log.w(TAG, "$op failed: ${e.javaClass.simpleName}")
                invoke.reject("$op failed: ${e.javaClass.simpleName}")
            }
        }
    }

    /**
     * `{fromMs, toMs}` → `{fromMs, toMs, sessions: [{pkg, label, startMs, endMs}]}`. The returned
     * range is what the system still remembers of the asked one, up to now; `fromMs == toMs` —
     * nothing is known. Rejects with code `not_granted` without "Usage access".
     */
    @Command
    fun sessions(invoke: Invoke) {
        val args = invoke.getArgs()
        val from = args.optLong("fromMs", -1L)
        val to = minOf(args.optLong("toMs", -1L), System.currentTimeMillis())
        if (from < 0 || !args.has("toMs")) {
            invoke.reject("fromMs and toMs are required")
            return
        }
        if (!granted()) {
            invoke.reject("Usage access is not granted", "not_granted")
            return
        }
        background(invoke, "sessions") { sessionsIn(from, to) }
    }

    private fun sessionsIn(from: Long, to: Long): JSObject {
        val list = JSArray()
        val o = JSObject()
        o.put("sessions", list)
        o.put("fromMs", from)
        o.put("toMs", from)
        if (to <= from) return o
        val events = readEvents(maxOf(0L, from - LOOKBACK_MS), to)
        val first = events.firstOrNull()?.timeMs ?: return o
        o.put("fromMs", minOf(maxOf(from, first), to))
        o.put("toMs", to)
        val hidden = hiddenPackages()
        val labels = HashMap<String, String>()
        for (s in buildSessions(events, from, to) { it in hidden }) {
            val item = JSObject()
            item.put("pkg", s.pkg)
            item.put("label", labels.getOrPut(s.pkg) { labelOf(s.pkg) })
            item.put("startMs", s.startMs)
            item.put("endMs", s.endMs)
            list.put(item)
        }
        return o
    }

    private fun readEvents(from: Long, to: Long): List<UsageEvent> {
        val manager = activity.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return emptyList()
        // Null while the user is locked (Android 11+).
        val events: UsageEvents = manager.queryEvents(from, to) ?: return emptyList()
        val out = ArrayList<UsageEvent>()
        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            val kind = kindOf(e.eventType) ?: continue
            out.add(UsageEvent(kind, e.timeStamp, e.packageName ?: "", e.className ?: ""))
        }
        return out
    }

    /**
     * ACTIVITY_RESUMED / PAUSED have the values of the old MOVE_TO_FOREGROUND / BACKGROUND, so they
     * also work before Android 10; screen and keyguard events come from 9, the rest from 10.
     */
    private fun kindOf(type: Int): Kind? = when (type) {
        UsageEvents.Event.ACTIVITY_RESUMED -> Kind.RESUMED
        UsageEvents.Event.ACTIVITY_PAUSED -> Kind.PAUSED
        UsageEvents.Event.ACTIVITY_STOPPED -> Kind.STOPPED
        UsageEvents.Event.SCREEN_NON_INTERACTIVE -> Kind.SCREEN_OFF
        UsageEvents.Event.KEYGUARD_SHOWN -> Kind.KEYGUARD_SHOWN
        UsageEvents.Event.DEVICE_SHUTDOWN -> Kind.SHUTDOWN
        UsageEvents.Event.DEVICE_STARTUP -> Kind.STARTUP
        else -> null
    }

    private fun hiddenPackages(): Set<String> {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val launchers = activity.packageManager.queryIntentActivities(home, 0).mapNotNull { it.activityInfo?.packageName }
        // Settings has a fallback home screen for the first boot, but it is an ordinary app.
        return SYSTEM_UI + (launchers - "com.android.settings")
    }

    /** The app's name; its package when it is uninstalled or has no launcher entry. */
    private fun labelOf(pkg: String): String = try {
        val pm = activity.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString().ifBlank { pkg }
    } catch (e: PackageManager.NameNotFoundException) {
        pkg
    }

    /** `{pkgs: string[]}` → `{icons: {pkg: "data:image/png;base64,…"}}`; unknown packages are left out. */
    @Command
    fun icons(invoke: Invoke) {
        val names = invoke.getArgs().optJSONArray("pkgs")
        val pkgs = (0 until minOf(names?.length() ?: 0, MAX_ICONS)).map { names!!.optString(it) }
        background(invoke, "icons") {
            val icons = JSObject()
            for (p in pkgs) iconOf(p)?.let { icons.put(p, it) }
            JSObject().apply { put("icons", icons) }
        }
    }

    private fun iconOf(pkg: String): String? {
        val icon = try {
            activity.packageManager.getApplicationIcon(pkg)
        } catch (e: PackageManager.NameNotFoundException) {
            return null
        }
        val bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888)
        icon.setBounds(0, 0, ICON_PX, ICON_PX)
        icon.draw(Canvas(bitmap))
        val png = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, png)
        bitmap.recycle()
        return "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
    }
}

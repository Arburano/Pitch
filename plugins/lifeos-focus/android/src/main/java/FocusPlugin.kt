package app.lifeos.focus

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import app.lifeos.notify.ShadeState
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * Settings of the window with the plan (docs/workspace/PROACTIVE.md, «W8k»). The window itself is
 * the work of [FocusService], which runs without the WebView.
 */
@TauriPlugin
class FocusPlugin(private val activity: Activity) : Plugin(activity) {
    private val context get() = activity.applicationContext

    /**
     * `{supported, usage, overlay, exact, running, active: {taskId, title, byTimer, until|null} | null}`:
     * what the owner has allowed (`exact` — alarms on time), whether the service runs, and the task.
     */
    @Command
    fun status(invoke: Invoke) {
        val task = try {
            FocusRule.at(ShadeState.read(context), FocusStore.local(context), System.currentTimeMillis()).task
        } catch (e: Exception) {
            Log.w(TAG, "status: ${e.javaClass.simpleName}")
            null
        }
        val o = JSObject()
        o.put("supported", true)
        o.put("usage", Access.usage(context))
        o.put("overlay", Access.overlay(context))
        o.put("exact", Access.exactAlarms(context))
        o.put("running", FocusService.running)
        o.put(
            "active",
            if (task == null) {
                JSONObject.NULL
            } else {
                JSONObject()
                    .put("taskId", task.taskId)
                    .put("title", task.name)
                    .put("byTimer", task.byTimer)
                    .put("until", task.until ?: JSONObject.NULL)
            },
        )
        invoke.resolve(o)
    }

    /** `{mode: "off"|"remind"|"plan", apps: string[], labels}` — replaces the settings. */
    @Command
    fun configure(invoke: Invoke) {
        val args = invoke.getArgs()
        try {
            FocusStore.configure(
                context,
                args.optString("mode", "off"),
                args.optJSONArray("apps") ?: JSONArray(),
                args.optJSONObject("labels") ?: JSONObject(),
            )
        } catch (e: Exception) {
            invoke.reject("The settings were not saved: ${e.javaClass.simpleName}")
            return
        }
        FocusControl.sync(context)
        invoke.resolve()
    }

    /** `{apps: [{pkg, label, locked, browser}]}` — apps with a launcher icon; `locked` — never covered. */
    @Command
    fun apps(invoke: Invoke) {
        thread(name = "lifeos-focus") {
            try {
                val pm = context.packageManager
                val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                val never = NeverBlock.packages(context)
                val browsers = NeverBlock.browsers(pm)
                val list = JSArray()
                for (pkg in pm.queryIntentActivities(launcher, 0).mapNotNull { it.activityInfo?.packageName }.distinct()) {
                    val item = JSObject()
                    item.put("pkg", pkg)
                    item.put("label", appLabel(context, pkg))
                    item.put("locked", pkg in never)
                    item.put("browser", pkg in browsers)
                    list.put(item)
                }
                val o = JSObject()
                o.put("apps", list)
                invoke.resolve(o)
            } catch (e: Exception) {
                Log.w(TAG, "apps failed: ${e.javaClass.simpleName}")
                invoke.reject("apps failed: ${e.javaClass.simpleName}")
            }
        }
    }

    /** `{kind: "usage" | "overlay" | "alarms" | "app"}` → `{opened}`: a page of system settings. */
    @Command
    fun openSettings(invoke: Invoke) {
        val own = Uri.fromParts("package", context.packageName, null)
        val pages = when (invoke.getArgs().optString("kind")) {
            // For this app where the system has such a page, otherwise the list.
            "usage" -> listOf(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, own), Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
            "overlay" -> listOf(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, own), Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
            "alarms" -> if (Build.VERSION.SDK_INT < 31) emptyList() else listOf(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, own))
            else -> listOf(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, own))
        }
        val o = JSObject()
        o.put("opened", pages.any { open(it) })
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

    /**
     * `{date: "YYYY-MM-DD"}` → `{shows: [{pkg, label, count}], closes: [{at, pkg, label, title}]}`:
     * how often the window came up (most often first) and every press of «Close» (oldest first).
     */
    @Command
    fun stats(invoke: Invoke) {
        val date = invoke.getArgs().optString("date")
        val shows = JSArray()
        for ((pkg, n) in FocusStore.shows(context, date).entries.sortedByDescending { it.value }) {
            shows.put(JSObject().apply { put("pkg", pkg); put("label", appLabel(context, pkg)); put("count", n) })
        }
        val closes = JSArray()
        for (c in FocusStore.closes(context, date)) {
            closes.put(
                JSObject().apply {
                    put("at", c.at)
                    put("pkg", c.pkg)
                    put("label", appLabel(context, c.pkg))
                    put("title", c.title)
                },
            )
        }
        val o = JSObject()
        o.put("shows", shows)
        o.put("closes", closes)
        invoke.resolve(o)
    }
}

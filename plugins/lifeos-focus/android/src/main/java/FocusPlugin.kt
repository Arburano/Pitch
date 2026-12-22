package app.lifeos.focus

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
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
 * Settings of app blocking (docs/workspace/PROACTIVE.md, «W8k»). Works through [FocusService],
 * which the owner turns on in system settings; the plugin itself blocks nothing.
 */
@TauriPlugin
class FocusPlugin(private val activity: Activity) : Plugin(activity) {
    private val context get() = activity.applicationContext

    private fun enabled(): Boolean {
        val own = ComponentName(context, FocusService::class.java)
        val list = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return list.split(':').any { ComponentName.unflattenFromString(it) == own }
    }

    /** `{supported, enabled, running, active: {taskId, title, byTimer, until|null} | null}`. */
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
        o.put("enabled", enabled())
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

    /** `{mode: "off"|"remind"|"block", apps: string[], labels}` — replaces the settings. */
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
        FocusService.recheck()
        invoke.resolve()
    }

    /** `{apps: [{pkg, label, locked, browser}]}` — apps with a launcher icon; `locked` — never blocked. */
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

    /** `{kind: "accessibility" | "app"}` → `{opened}`: the list of services or «App info» of Workspace. */
    @Command
    fun openSettings(invoke: Invoke) {
        val intent = if (invoke.getArgs().optString("kind") == "app") {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
        } else {
            Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        }
        val opened = try {
            activity.startActivity(intent)
            true
        } catch (e: ActivityNotFoundException) {
            false
        } catch (e: SecurityException) {
            false
        }
        val o = JSObject()
        o.put("opened", opened)
        invoke.resolve(o)
    }

    /** `{date: "YYYY-MM-DD"}` → `{items: [{pkg, label, count}]}`, most often first. */
    @Command
    fun stats(invoke: Invoke) {
        val list = JSArray()
        for ((pkg, n) in FocusStore.attempts(context, invoke.getArgs().optString("date")).entries.sortedByDescending { it.value }) {
            val item = JSObject()
            item.put("pkg", pkg)
            item.put("label", appLabel(context, pkg))
            item.put("count", n)
            list.put(item)
        }
        val o = JSObject()
        o.put("items", list)
        invoke.resolve(o)
    }
}

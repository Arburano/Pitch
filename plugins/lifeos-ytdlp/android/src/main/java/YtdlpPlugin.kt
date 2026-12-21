package app.lifeos.ytdlp

import android.Manifest
import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import android.os.Build
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
internal class RunArgs {
    lateinit var id: String
    var url: String? = null
    var file: String? = null
    lateinit var dir: String
    var args: List<String> = emptyList()
    lateinit var onProgress: Channel
}

@InvokeArg
internal class ConfigureArgs {
    var channel: String = "Downloads"
    var title: String = "Downloading"
    var cancel: String = "Cancel"
}

/**
 * JS side of [Downloads]. Which options to pass is decided in TS
 * (`modules/inbox/src/pipeline/ytdlp.ts`), [Request] accepts only those. `@Command`s come on the
 * IPC thread, so everything slow gets its own thread. Errors: `{message, code}`.
 */
@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")],
)
class YtdlpPlugin(private val activity: Activity) : Plugin(activity) {
    private val context: Context get() = activity.applicationContext

    private fun background(invoke: Invoke, body: () -> JSObject) {
        Thread {
            try {
                invoke.resolve(body())
            } catch (e: DownloadError) {
                invoke.reject(e.message, e.code)
            } catch (e: InvalidRequest) {
                invoke.reject(e.message, "invalid")
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName, "init")
            }
        }.start()
    }

    private fun one(key: String, value: Any): JSObject = JSObject().apply { put(key, value) }

    /** The same shape as `Status` in Rust; everything is bundled with the app. */
    @Command
    fun status(invoke: Invoke) {
        val o = JSObject()
        o.put("os", "android")
        o.put("ytDlp", "bundled")
        o.put("ffmpeg", "bundled")
        o.put("customYtDlp", false)
        o.put("customFfmpeg", false)
        invoke.resolve(o)
    }

    @Command
    fun version(invoke: Invoke) = background(invoke) { one("version", Downloads.version(context)) }

    @Command
    fun update(invoke: Invoke) = background(invoke) { one("version", Downloads.update(context)) }

    /** `{id, url | file, dir, args, onProgress}` → `{out}`. */
    @Command
    fun run(invoke: Invoke) {
        val a = invoke.parseArgs(RunArgs::class.java)
        background(invoke) {
            Request.checkArgs(a.args)
            val (dir, root) = Request.staging(a.dir)
            val url = a.url
            val file = a.file
            val source = when {
                url != null && file == null -> Request.checkUrl(url)
                url == null && file != null -> Request.localFile(root, file)
                else -> throw InvalidRequest("One link or one file is expected")
            }
            val out = Downloads.run(context, a.id, source, dir.path, a.args, file != null) { percent ->
                a.onProgress.send(one("percent", percent))
            }
            one("out", out)
        }
    }

    /** Stops every running download. */
    @Command
    fun cancel(invoke: Invoke) {
        Downloads.cancelAll()
        invoke.resolve()
    }

    /** True on mobile data or a metered Wi-Fi. */
    @Command
    fun isMetered(invoke: Invoke) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        invoke.resolve(one("metered", cm.isActiveNetworkMetered))
    }

    /** `{channel, title, cancel}` — notification texts in the app's language. */
    @Command
    fun configure(invoke: Invoke) {
        val a = invoke.parseArgs(ConfigureArgs::class.java)
        DownloadService.setLabels(context, a.channel, a.title, a.cancel)
        invoke.resolve()
    }

    private fun granted(): Boolean =
        Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED

    /** POST_NOTIFICATIONS dialog on Android 13+; resolves `{granted}` either way. */
    @Command
    fun requestPermission(invoke: Invoke) {
        if (granted()) invoke.resolve(one("granted", true))
        else requestPermissionForAlias("notifications", invoke, "permissionDone")
    }

    @PermissionCallback
    private fun permissionDone(invoke: Invoke) {
        invoke.resolve(one("granted", granted()))
    }

    @Command
    fun pick(invoke: Invoke) = invoke.reject("yt-dlp is part of the app on Android", "invalid")

    @Command
    fun resetPath(invoke: Invoke) = invoke.reject("yt-dlp is part of the app on Android", "invalid")
}

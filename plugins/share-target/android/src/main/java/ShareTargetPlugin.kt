package app.tauri.sharetarget

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference

private const val TAG = "ShareTarget"
private const val EVENT = "share-received"

/** One file copied out of a shared `content://` URI. */
internal class SharedFile(val path: String, val name: String, val mime: String?, val size: Long?)

/** What one share delivers (port of the Pigeon `SharePayload` of the Flutter version). */
internal class SharePayload(val text: String?, val subject: String?, val files: List<SharedFile>) {
    /** `{text, subject, files: [{path, name, mime, size}]}`; nullable fields are present as `null`. */
    fun toJs(): JSObject {
        val list = JSArray()
        for (f in files) {
            val o = JSObject()
            o.put("path", f.path)
            o.put("name", f.name)
            // JSONObject.put(key, null) removes the key, so nulls go in as JSONObject.NULL.
            o.put("mime", f.mime ?: JSONObject.NULL)
            o.put("size", f.size ?: JSONObject.NULL)
            list.put(o)
        }
        val payload = JSObject()
        payload.put("text", text ?: JSONObject.NULL)
        payload.put("subject", subject ?: JSONObject.NULL)
        payload.put("files", list)
        return payload
    }
}

/** Reads ACTION_SEND / ACTION_SEND_MULTIPLE intents (port of ShareIntents.kt). */
internal object ShareIntents {
    fun isShare(intent: Intent?): Boolean =
        intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    /** Folders under `cache/shared` older than this are removed when a new share is read. */
    private const val KEEP_MS = 24L * 60 * 60 * 1000

    /** Copies every shared content URI into `cache/shared/<time>/`. Blocking: call off the main thread. */
    fun read(context: Context, intent: Intent): SharePayload {
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
        val uris = streamUris(intent)
        val dir = newShareDir(File(context.cacheDir, "shared"))
        val files = uris.mapIndexedNotNull { index, uri -> copy(context, uri, dir, index) }
        if (files.size < uris.size) Log.w(TAG, "skipped ${uris.size - files.size} of ${uris.size} files")
        return SharePayload(text = text, subject = subject, files = files)
    }

    /**
     * Creates `shared/<epoch-ms>/` (unique even for two takes in the same millisecond) and, new in
     * the port, removes `<epoch-ms>` folders older than 24 h. Fresh folders — an unsaved earlier
     * share or one still being copied by another take — and non-numeric names are never touched.
     */
    @Synchronized
    private fun newShareDir(root: File): File {
        val now = System.currentTimeMillis()
        root.listFiles()?.forEach {
            val time = it.name.toLongOrNull() ?: return@forEach
            if (now - time > KEEP_MS) it.deleteRecursively()
        }
        var time = now
        while (File(root, time.toString()).exists()) time++
        return File(root, time.toString()).apply { mkdirs() }
    }

    @Suppress("DEPRECATION")
    private fun streamUris(intent: Intent): List<Uri> {
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            }
            return list.orEmpty()
        }
        val single = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        }
        if (single != null) return listOf(single)
        // Some apps only put the URI into ClipData.
        val clip = intent.clipData ?: return emptyList()
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }

    private fun copy(context: Context, uri: Uri, dir: File, index: Int): SharedFile? = runCatching {
        val resolver = context.contentResolver
        var name: String? = null
        var size: Long? = null
        resolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val s = c.getColumnIndex(OpenableColumns.SIZE)
                if (n >= 0) name = c.getString(n)
                if (s >= 0 && !c.isNull(s)) size = c.getLong(s)
            }
        }
        val mime = resolver.getType(uri)
        val safeName = (name ?: uri.lastPathSegment ?: "file-$index")
            .substringAfterLast('/')
            .replace(Regex("[\\\\/:*?\"<>|]"), "_")
        val target = File(dir, "$index-$safeName")
        resolver.openInputStream(uri)?.use { input ->
            target.outputStream().use { output -> input.copyTo(output) }
        } ?: return@runCatching null
        SharedFile(path = target.absolutePath, name = safeName, mime = mime, size = size ?: target.length())
    }.onFailure { Log.w(TAG, "file $index not copied: ${it.javaClass.simpleName}") }.getOrNull()
}

/**
 * Port of the share part of the Flutter MainActivity. The app's `.MainActivity` declares the
 * SEND / SEND_MULTIPLE filters; Tauri forwards its intents here (`load`, `onNewIntent`).
 * State lives only in memory, like in the Flutter version. Lifecycle callbacks run on the main
 * thread, but `@Command`s run on the IPC (JNI) thread, so the share state is only touched under
 * [lock], activity calls go through `runOnUiThread`, and the copy in [take] has its own thread.
 */
@TauriPlugin
class ShareTargetPlugin(private val activity: Activity) : Plugin(activity) {
    private val lock = Any()
    private var pendingIntent: Intent? = null
    private var createdForShare = false

    /** The last share intent already queued, so `load` and `onResume` never queue it twice. */
    private var seenIntent: Intent? = null

    /** The activity currently on screen; the constructor's one may have been recreated. */
    @Volatile
    private var current: WeakReference<Activity> = WeakReference(activity)

    /** Cold start: the activity was started by the share. No event — JS calls `take` itself. */
    override fun load(webView: WebView) {
        queueLaunchIntent(activity)
    }

    /** Warm start: a share arrives at the running activity (launchMode singleTask). */
    override fun onNewIntent(intent: Intent) {
        current.get()?.setIntent(intent)
        if (!ShareIntents.isShare(intent)) return
        synchronized(lock) {
            pendingIntent = intent
            seenIntent = intent
        }
        if (hasListener(EVENT)) trigger(EVENT, JSObject())
    }

    /**
     * An activity started for a share after the previous one finished (same process) never gets
     * `load` again, because Tauri loads a plugin once. Its launch intent is picked up here.
     */
    override fun onResume(activity: AppCompatActivity) {
        current = WeakReference(activity)
        if (queueLaunchIntent(activity) && hasListener(EVENT)) trigger(EVENT, JSObject())
    }

    private fun queueLaunchIntent(activity: Activity): Boolean {
        val intent = activity.intent
        if (!ShareIntents.isShare(intent)) return false
        synchronized(lock) {
            if (intent === seenIntent) return false
            pendingIntent = intent
            seenIntent = intent
            createdForShare = true
        }
        return true
    }

    /** Resolves `SharePayload | null`; the pending share is taken and cleared atomically before it is read. */
    @Command
    fun take(invoke: Invoke) {
        val intent = synchronized(lock) {
            val taken = pendingIntent
            pendingIntent = null
            taken
        }
        if (intent == null) {
            invoke.resolve()
            return
        }
        val context = activity.applicationContext
        val host = current.get() ?: activity
        Thread {
            val result = runCatching { ShareIntents.read(context, intent) }
            val reply = Runnable {
                result.fold(
                    onSuccess = { invoke.resolve(it.toJs()) },
                    onFailure = {
                        Log.e(TAG, "share not read: ${it.javaClass.simpleName}")
                        invoke.reject(it.message ?: "Share could not be read")
                    },
                )
            }
            onUiThread(host, reply)
        }.start()
    }

    /** Closes an activity started for the share, otherwise sends the app to the back. */
    @Command
    fun finish(invoke: Invoke) {
        val host = current.get() ?: activity
        onUiThread(host) {
            if (!host.isFinishing && !host.isDestroyed) {
                val close = synchronized(lock) {
                    val created = createdForShare
                    createdForShare = false
                    created
                }
                if (close) host.finish() else host.moveTaskToBack(true)
            }
            invoke.resolve()
        }
    }

    /** Runs on the main thread; a finishing activity drops posted runnables, so then it runs here. */
    private fun onUiThread(host: Activity, block: Runnable) {
        if (host.isFinishing || host.isDestroyed) block.run() else host.runOnUiThread(block)
    }
}

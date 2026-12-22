package app.lifeos.archivereader

import android.app.Activity
import android.net.Uri
import android.util.Log
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlin.concurrent.thread

private const val TAG = "LifeosArchive"
/** `RecentItemsProvider` of apps/archive. */
private const val RECENT = "content://app.lifeos.archive.recent/items"

@InvokeArg
class RecentArgs {
    var sinceMs: Long = 0
}

/** Asks Archive what it has saved lately. Titles and texts never go to the log. */
@TauriPlugin
class ArchivePlugin(private val activity: Activity) : Plugin(activity) {
    /** `{available, times, last}`; without Archive, or with one signed by another key, `available` is false. */
    @Command
    fun recent(invoke: Invoke) {
        val since = invoke.parseArgs(RecentArgs::class.java).sinceMs
        // The first query may start Archive's process.
        thread {
            val answer = runCatching { query(since) }
                .onFailure { Log.w(TAG, "archive not read: ${it.javaClass.simpleName}") }
                .getOrNull()
            invoke.resolve(answer ?: none())
        }
    }

    private fun none(): JSObject {
        val o = JSObject()
        o.put("available", false)
        o.put("times", JSArray())
        return o
    }

    private fun query(since: Long): JSObject? {
        val uri = Uri.parse(RECENT).buildUpon().appendQueryParameter("since", since.toString()).build()
        return activity.contentResolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) JSObject(c.getString(0)) else null
        }
    }
}

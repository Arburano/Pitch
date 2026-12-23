package app.lifeos.archive

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** `item.json` larger than this is not sent (the counts still are); one cursor row holds 2 MB at most. */
private const val MAX_JSON = 256L * 1024
private const val MAX_TEXT_CHARS = 2000
private const val MAX_TIMES = 5000
/** How many newest folders are tried when `item.json` is missing or broken (a write in progress). */
private const val LAST_TRIES = 10

/**
 * When items were saved and the newest one, read from `items/YYYY/MM/<uuidv7>/`. Never writes.
 * Same rules as `plugins/lifeos-archive/src/desktop.rs`, where the tests are.
 */
internal object RecentItems {
    /** `{available, times: [ms], last?: {json, text}}`, newest first. */
    fun read(inbox: File, sinceMs: Long): JSONObject {
        val times = ArrayList<Long>()
        val newest = ArrayList<File>()
        search@ for (year in dirs(File(inbox, "items"), 4)) {
            for (month in dirs(year, 2)) {
                val found = month.listFiles().orEmpty()
                    .mapNotNull { dir -> createdMs(dir.name)?.let { it to dir } }
                    .sortedByDescending { it.first }
                found.mapTo(times) { it.first }
                newest += found.take(LAST_TRIES - newest.size).map { it.second }
                // Folders go by the UTC month of saving, so an older one holds nothing newer.
                val done = found.isNotEmpty() && found.last().first < sinceMs
                if (done && newest.size >= LAST_TRIES) break@search
            }
        }
        val out = JSONObject()
        out.put("available", true)
        out.put("times", JSONArray(times.filter { it >= sinceMs }.take(MAX_TIMES)))
        newest.firstNotNullOfOrNull { readLast(it) }?.let { out.put("last", it) }
        return out
    }

    private fun readLast(dir: File): JSONObject? = runCatching {
        val file = File(dir, "item.json")
        if (!file.isFile || file.length() > MAX_JSON) return null
        val json = file.readText()
        JSONObject(json)
        val raw = File(dir, "raw.txt")
        val text = if (raw.isFile) raw.bufferedReader().use { r ->
            val buffer = CharArray(MAX_TEXT_CHARS)
            val n = r.read(buffer)
            if (n > 0) String(buffer, 0, n) else ""
        } else ""
        JSONObject().put("json", json).put("text", text)
    }.getOrNull()

    /** Subfolders with a name of [length] digits (`2026`, `12`), newest first. */
    private fun dirs(parent: File, length: Int): List<File> =
        parent.listFiles().orEmpty()
            .filter { it.name.length == length && it.name.all { c -> c in '0'..'9' } }
            .sortedByDescending { it.name }

    /** The time of a UUIDv7 name: its first 48 bits are ms since 1970. */
    private fun createdMs(name: String): Long? {
        if (name.length != 36 || name[8] != '-' || name[13] != '-' || name[14] != '7') return null
        return (name.substring(0, 8) + name.substring(9, 13)).toLongOrNull(16)
    }
}

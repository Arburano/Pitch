package app.lifeos.focus

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

internal enum class Mode { OFF, REMIND, BLOCK }

/** What JS configured; the service checks it on every window event, so it is kept in memory. */
internal class Config(val mode: Mode, val apps: Set<String>) {
    val on: Boolean get() = mode != Mode.OFF && apps.isNotEmpty()
}

/**
 * App-private `noBackupFilesDir/lifeos-focus/state.json`, only on this device:
 *
 * - `config` — `{mode: "off"|"remind"|"block", apps: [pkg], labels}` from JS (`configure`);
 * - `local` — exceptions made on the screen over a blocked app (see [FocusRule]);
 * - `remindedAt` — when «Remind» last posted a notification;
 * - `attempts` — `{date: {pkg: n}}`, how many times each app was stopped, last [KEEP_DAYS] days.
 *
 * An unreadable file is an empty one: blocking is off until JS configures it again.
 */
internal object FocusStore {
    private const val KEEP_DAYS = 90

    @Volatile
    private var cached: Config? = null

    private fun file(context: Context): File =
        File(File(context.applicationContext.noBackupFilesDir, "lifeos-focus").apply { mkdirs() }, "state.json")

    fun state(context: Context): JSONObject = synchronized(this) {
        val f = file(context)
        if (!f.exists()) JSONObject() else runCatching { JSONObject(f.readText(Charsets.UTF_8)) }.getOrDefault(JSONObject())
    }

    private fun update(context: Context, block: (JSONObject) -> Unit) = synchronized(this) {
        val s = state(context)
        block(s)
        val target = file(context)
        val tmp = File(target.parentFile, ".state.json.tmp")
        FileOutputStream(tmp).use { out ->
            out.write(s.toString().toByteArray(Charsets.UTF_8))
            out.fd.sync()
        }
        if (!tmp.renameTo(target)) throw IOException("could not replace the focus state")
    }

    fun config(context: Context): Config = cached ?: synchronized(this) {
        val c = state(context).optJSONObject("config")
        val mode = when (c?.optString("mode")) {
            "remind" -> Mode.REMIND
            "block" -> Mode.BLOCK
            else -> Mode.OFF
        }
        val list = c?.optJSONArray("apps") ?: JSONArray()
        val apps = (0 until list.length()).mapNotNull { list.opt(it) as? String }.toSet() - FocusGate.NEVER
        Config(mode, apps).also { cached = it }
    }

    fun configure(context: Context, mode: String, apps: JSONArray, labels: JSONObject) = synchronized(this) {
        update(context) { s ->
            s.put("config", JSONObject().put("mode", mode).put("apps", apps).put("labels", labels))
        }
        cached = null
    }

    fun local(context: Context): JSONObject = state(context).optJSONObject("local") ?: JSONObject()

    fun extra(context: Context, taskId: String, date: String, now: Long) =
        update(context) { it.put("local", FocusRule.extra(it.optJSONObject("local") ?: JSONObject(), taskId, date, now)) }

    fun turnOff(context: Context, taskId: String, date: String) =
        update(context) { it.put("local", FocusRule.turnOff(it.optJSONObject("local") ?: JSONObject(), taskId, date)) }

    fun remindedAt(context: Context): Long = state(context).optLong("remindedAt")

    fun reminded(context: Context, now: Long) = update(context) { it.put("remindedAt", now) }

    fun countAttempt(context: Context, pkg: String, date: String) = update(context) { s ->
        val all = s.optJSONObject("attempts") ?: JSONObject()
        val day = all.optJSONObject(date) ?: JSONObject()
        all.put(date, day.put(pkg, day.optInt(pkg) + 1))
        // ISO dates sort as text.
        all.keys().asSequence().toList().sorted().dropLast(KEEP_DAYS).forEach { all.remove(it) }
        s.put("attempts", all)
    }

    fun attempts(context: Context, date: String): Map<String, Int> {
        val day = state(context).optJSONObject("attempts")?.optJSONObject(date) ?: return emptyMap()
        return day.keys().asSequence().associateWith { day.optInt(it) }
    }

    fun label(context: Context, key: String): String {
        val custom = state(context).optJSONObject("config")?.optJSONObject("labels")?.opt(key) as? String
        return if (!custom.isNullOrEmpty()) custom else DEFAULTS[key] ?: key
    }

    /** UI strings come from JS (`configure`, language of the app); these are the fallbacks. */
    private val DEFAULTS = mapOf(
        "blocked" to "{app} заблоковано на час задачі",
        "now" to "Зараз: {time}",
        "nowTimer" to "Зараз: іде таймер",
        "openTask" to "До задачі",
        "home" to "На головний екран",
        "extra" to "Ще 5 хв (лишилось: {n})",
        "off" to "Вимкнути на цю задачу",
        "offAsk" to "Не блокувати застосунки до кінця дня на час цієї задачі?",
        "offYes" to "Так, вимкнути",
        "offNo" to "Назад",
        "channel" to "Нагадування під час задачі",
        "remindTitle" to "Зараз задача: {title}",
        "remindOpened" to "Відкрито {app}",
        "privateText" to "Зараз є задача",
    )
}

/** `{name}` placeholders, like the JS i18n. */
internal fun String.fill(vararg params: Pair<String, Any>): String =
    params.fold(this) { s, (name, value) -> s.replace("{$name}", value.toString()) }

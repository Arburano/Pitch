package app.lifeos.focus

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

internal enum class Mode { OFF, REMIND, PLAN }

/** What JS configured; asked for on every poll, so it is kept in memory. */
internal class Config(val mode: Mode, val apps: Set<String>) {
    val on: Boolean get() = mode != Mode.OFF && apps.isNotEmpty()
}

/**
 * App-private `noBackupFilesDir/lifeos-focus/state.json`, only on this device:
 *
 * - `config` — `{mode: "off"|"remind"|"plan", apps: [pkg], labels}` from JS (`configure`);
 * - `local` — «5 more min» (see [FocusRule]);
 * - `remindedAt` — when «Remind» last posted a notification;
 * - `shows` — `{date: {pkg: n}}`, how many times the window came up over each app;
 * - `closes` — `{date: [{at, pkg, taskId, title}]}`, every press of «Close».
 *
 * The last two are kept for [KEEP_DAYS] days, for the day report. An unreadable file is an empty
 * one: nothing is watched until JS configures it again.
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
            "plan" -> Mode.PLAN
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

    fun remindedAt(context: Context): Long = state(context).optLong("remindedAt")

    fun reminded(context: Context, now: Long) = update(context) { it.put("remindedAt", now) }

    fun countShow(context: Context, pkg: String, date: String) = daily(context, "shows", date) { day ->
        val o = day as? JSONObject ?: JSONObject()
        o.put(pkg, o.optInt(pkg) + 1)
    }

    fun shows(context: Context, date: String): Map<String, Int> {
        val day = state(context).optJSONObject("shows")?.optJSONObject(date) ?: return emptyMap()
        return day.keys().asSequence().associateWith { day.optInt(it) }
    }

    fun countClose(context: Context, press: Press, date: String) = daily(context, "closes", date) { day ->
        (day as? JSONArray ?: JSONArray()).put(
            JSONObject().put("at", press.at).put("pkg", press.pkg).put("taskId", press.taskId).put("title", press.title),
        )
    }

    fun closes(context: Context, date: String): List<Press> = presses(state(context).optJSONObject("closes")?.optJSONArray(date))

    /** Of the last two days: «Close» pressed before midnight still holds after it. */
    fun recentCloses(context: Context): List<Press> {
        val all = state(context).optJSONObject("closes") ?: return emptyList()
        return all.keys().asSequence().toList().sorted().takeLast(2).flatMap { presses(all.optJSONArray(it)) }
    }

    private fun presses(a: JSONArray?): List<Press> =
        (0 until (a?.length() ?: 0)).mapNotNull { a?.optJSONObject(it) }
            .map { Press(it.optLong("at"), it.optString("pkg"), it.optString("taskId"), it.optString("title")) }

    /** Replaces the entry of [date] in the per-day object [key] and forgets days beyond [KEEP_DAYS]. */
    private fun daily(context: Context, key: String, date: String, change: (Any?) -> Any) = update(context) { s ->
        val all = s.optJSONObject(key) ?: JSONObject()
        all.put(date, change(all.opt(date)))
        // ISO dates sort as text.
        all.keys().asSequence().toList().sorted().dropLast(KEEP_DAYS).forEach { all.remove(it) }
        s.put(key, all)
    }

    fun label(context: Context, key: String): String {
        val custom = state(context).optJSONObject("config")?.optJSONObject("labels")?.opt(key) as? String
        return if (!custom.isNullOrEmpty()) custom else DEFAULTS[key] ?: key
    }

    /** UI strings come from JS (`configure`, language of the app); these are the fallbacks. */
    private val DEFAULTS = mapOf(
        "opened" to "Відкрито {app}",
        "now" to "Зараз: {time}",
        "nowTimer" to "Зараз: іде таймер",
        "plan" to "План на сьогодні",
        "done" to "виконано",
        "start" to "Почати задачу",
        "openTask" to "До задачі",
        "complete" to "Виконано",
        "extra" to "Ще 5 хв ({n})",
        "close" to "Закрити",
        "channel" to "Нагадування під час задачі",
        "remindTitle" to "Зараз задача: {title}",
        "privateText" to "Зараз є задача",
        "watchChannel" to "Показ плану під час задачі",
        "watch" to "Показую план поверх вибраних застосунків",
    )
}

/** `{name}` placeholders, like the JS i18n. */
internal fun String.fill(vararg params: Pair<String, Any>): String =
    params.fold(this) { s, (name, value) -> s.replace("{$name}", value.toString()) }

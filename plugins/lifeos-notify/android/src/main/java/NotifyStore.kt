package app.lifeos.notify

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.Locale
import java.util.UUID

/**
 * App-private files of the plugin (`noBackupFilesDir/lifeos-notify/`):
 *
 * - `queue.jsonl` — append-only queue of actions taken in the shade, one JSON object per line:
 *   `{id, kind, payload, at}` (`at` — epoch ms). JS reads it with `drain` and removes applied
 *   lines with `ack`; ids make applying idempotent on the JS side.
 * - `state.json` (v2) — what the notifications show (config and labels from JS, timer, the task
 *   schedule of the next days and its log, see [DayShade], agent threads, quick capture,
 *   reminder schedule), so receivers can redraw them and reschedule
 *   alarms after a reboot without the WebView.
 *
 * Every read-modify-write happens under the object lock (receivers on the main thread,
 * commands on the IPC thread); files are replaced atomically (temp file + rename).
 */
internal object NotifyStore {
    private const val DIR = "lifeos-notify"
    private const val QUEUE = "queue.jsonl"
    private const val STATE = "state.json"

    /** Oldest lines are dropped beyond this (JS drains on every start and resume). */
    private const val MAX_QUEUE = 500

    private fun dir(context: Context): File =
        File(context.applicationContext.noBackupFilesDir, DIR).apply { mkdirs() }

    /** Temp file + fsync + rename: a reader sees the old or the new content, never a torn one. */
    private fun writeAtomic(target: File, text: String) {
        val tmp = File(target.parentFile, ".${target.name}.tmp")
        FileOutputStream(tmp).use { out ->
            out.write(text.toByteArray(Charsets.UTF_8))
            out.fd.sync()
        }
        if (!tmp.renameTo(target)) {
            target.delete()
            if (!tmp.renameTo(target)) throw IOException("could not replace ${target.name}")
        }
    }

    private fun readLines(file: File): List<String> =
        if (!file.exists()) emptyList() else file.readLines(Charsets.UTF_8).filter { it.isNotBlank() }

    private fun idOf(line: String): String? = runCatching { JSONObject(line).optString("id") }.getOrNull()

    /** Appends one action; returns its id. */
    fun enqueue(context: Context, kind: String, payload: JSONObject): String = synchronized(this) {
        val id = UUID.randomUUID().toString()
        val line = JSONObject()
            .put("id", id)
            .put("kind", kind)
            .put("payload", payload)
            .put("at", System.currentTimeMillis())
            .toString()
        val file = File(dir(context), QUEUE)
        val lines = readLines(file).takeLast(MAX_QUEUE - 1) + line
        writeAtomic(file, lines.joinToString("\n", postfix = "\n"))
        id
    }

    /** Whether an action of this kind with `payload[key] == value` still waits for JS (double tap). */
    fun isQueued(context: Context, kind: String, key: String, value: String): Boolean =
        queued(context).any { line ->
            val o = runCatching { JSONObject(line) }.getOrNull()
            o != null && o.optString("kind") == kind && o.optJSONObject("payload")?.optString(key) == value
        }

    /** Tasks completed in the shade that JS has not applied yet. */
    fun pendingDone(context: Context): List<String> = queued(context).mapNotNull { line ->
        val o = runCatching { JSONObject(line) }.getOrNull()
        if (o?.optString("kind") != "task.complete") null else o.optJSONObject("payload")?.optString("taskId")
    }

    /** Every queued line, oldest first (not removed: JS acknowledges what it applied). */
    fun queued(context: Context): List<String> = synchronized(this) {
        readLines(File(dir(context), QUEUE))
    }

    /** Removes the lines with these ids (unparseable lines go too). */
    fun ack(context: Context, ids: Set<String>) = synchronized(this) {
        val file = File(dir(context), QUEUE)
        val keep = readLines(file).filter { line -> idOf(line)?.let { it !in ids } ?: false }
        writeAtomic(file, if (keep.isEmpty()) "" else keep.joinToString("\n", postfix = "\n"))
    }

    fun state(context: Context): JSONObject = synchronized(this) {
        val file = File(dir(context), STATE)
        if (!file.exists()) return@synchronized JSONObject()
        runCatching { JSONObject(file.readText(Charsets.UTF_8)) }.getOrDefault(JSONObject())
            // Written by an older version of the app: upgraded in memory, saved by the next update.
            .also { DayShade.migrate(it) }
    }

    /** Read-modify-write of `state.json`; returns the saved state. */
    fun update(context: Context, block: (JSONObject) -> Unit): JSONObject {
        val saved = synchronized(this) {
            val s = state(context)
            block(s)
            writeAtomic(File(dir(context), STATE), s.toString())
            s
        }
        // Outside the lock: a listener may read the state.
        ShadeState.changed()
        return saved
    }
}

/** UI strings come from JS (`configure`, current app language); these are the fallbacks. */
internal object Labels {
    private val DEFAULTS = mapOf(
        "channelTimer" to "Таймер",
        "channelTimerEnd" to "Кінець помодоро",
        "channelTask" to "Поточна задача",
        "channelToday" to "Наступна задача",
        "channelPlan" to "План дня",
        "channelAgent" to "Агент",
        "channelQuick" to "Швидкий запис",
        "channelReminders" to "Нагадування",
        "timerNone" to "Таймер",
        "timerPomodoro" to "Помодоро · {n} хв",
        "timerStopwatch" to "Секундомір",
        "timerPaused" to "Пауза · {time}",
        "timerOverrun" to "Понад план",
        "timerEndTitle" to "Час вийшов",
        "timerEndText" to "{title}: помодоро {n} хв завершено",
        "pause" to "Пауза",
        "resume" to "Продовжити",
        "stop" to "Стоп",
        "taskNext" to "Далі о {time} · {title}",
        "taskNotStarted" to "Ще не почато",
        "start" to "Почати",
        "later" to "Пізніше",
        "planOk" to "Гаразд",
        "planOpen" to "Відкрити",
        "done" to "Виконано",
        "snooze" to "Відкласти 10 хв",
        "channelCheckin" to "Чим я зайнятий",
        "checkinTitle" to "Чим я зайнятий",
        "checkinText" to "Відпочинок і «Не турбувати» вимикають звук",
        "checkinWorking" to "Працюю над…",
        "checkinWorkingHint" to "Над чим працюю",
        "checkinRest" to "Відпочиваю 30 хв",
        "checkinDnd" to "Не турбувати 1 год",
        "checkinEnd" to "Завершити",
        "checkinOnWorking" to "Працюю до {time}",
        "checkinOnRest" to "Відпочиваю до {time}",
        "checkinOnDnd" to "Не турбувати до {time}",
        "askOther" to "Інше…",
        "privateCheckin" to "Чим я зайнятий",
        "agentName" to "Агент",
        "me" to "Я",
        "reply" to "Відповісти",
        "replyHint" to "Повідомлення агенту",
        "quickTitle" to "Швидкий запис",
        "quickText" to "Нотатка, задача або питання агенту",
        "quickSaved" to "Збережено: {text}",
        "quickNote" to "Нотатка",
        "quickTask" to "Задача",
        "quickAgent" to "Агент",
        "quickNoteHint" to "Текст нотатки",
        "quickTaskHint" to "Задача: завтра 10:00 #проєкт",
        "quickAgentHint" to "Питання агенту",
        "privateTimer" to "Таймер іде",
        "privateTask" to "Поточна задача",
        "privatePlan" to "План на день готовий",
        "privateEvening" to "Час скласти план на завтра",
        "privateAgent" to "Нова відповідь агента",
        "privateReminder" to "Нагадування",
    )

    fun get(state: JSONObject, key: String): String {
        val custom = state.optJSONObject("config")?.optJSONObject("labels")?.optString(key, "")
        return if (!custom.isNullOrEmpty()) custom else DEFAULTS[key] ?: key
    }

    /** `{name}` placeholders, like the JS i18n. */
    fun format(template: String, vararg params: Pair<String, Any>): String {
        var out = template
        for ((name, value) in params) out = out.replace("{$name}", value.toString())
        return out
    }
}

/**
 * Timer clock from the saved timer (`elapsedMs` at `at`, `paused`, `plannedMs`). Twin of
 * `chronometer()` in apps/workspace/src/shared/notifyPayload.ts (tested there).
 *
 * - running stopwatch or overrun pomodoro: counts up, `whenMs = now − elapsed`;
 * - running pomodoro: counts down to `whenMs = now + (planned − elapsed)` (= `endAtMs`);
 * - paused: no chronometer, the frozen `elapsedMs` is shown as text.
 */
internal class Clock(
    val elapsedMs: Long,
    val paused: Boolean,
    val countDown: Boolean,
    val whenMs: Long,
    val endAtMs: Long?,
) {
    companion object {
        fun of(timer: JSONObject, now: Long): Clock {
            val paused = timer.optBoolean("paused")
            val base = timer.optLong("elapsedMs")
            val at = timer.optLong("at")
            val elapsed = if (paused) base else base + maxOf(0L, now - at)
            val planned: Long? = if (timer.isNull("plannedMs")) null else timer.optLong("plannedMs")
            val running = planned != null && !paused && elapsed < planned
            val endAt = if (running) now + (planned!! - elapsed) else null
            return Clock(
                elapsedMs = elapsed,
                paused = paused,
                countDown = running,
                whenMs = endAt ?: (now - elapsed),
                endAtMs = endAt,
            )
        }

        /** 1 503 000 → «25:03»; over an hour — «1:02:03» (same as `formatClock` in JS). */
        fun format(ms: Long): String {
            val total = maxOf(0L, ms) / 1000
            val h = total / 3600
            val m = (total % 3600) / 60
            val s = total % 60
            return if (h > 0) String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) else String.format(Locale.ROOT, "%02d:%02d", m, s)
        }
    }
}

internal fun JSONArray.objects(): List<JSONObject> =
    (0 until length()).mapNotNull { optJSONObject(it) }

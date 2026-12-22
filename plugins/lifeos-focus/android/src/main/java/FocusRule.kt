package app.lifeos.focus

import app.lifeos.notify.ShadeState
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * "Shade state + «5 more min» + now → is there a task to show the plan for". A twin of
 * `apps/workspace/src/shared/focusRule.ts`: change both or neither; both are checked against
 * `src/test/resources/fixtures/focus-cases.json`. No Android classes here, only org.json.
 *
 * The state is the one the notification shade works by (`ShadeState.read`): `day` (planned slots),
 * `log.snooze` («Later»), `timer`, `checkin`, `done`. [local] is kept by [FocusStore]: «5 more min» pressed in
 * the window with the plan, `{date, extra: {taskId: n}, pause: {taskId: until}}`.
 *
 * Anything missing, stale or unreadable means "no task": no window.
 */
internal object FocusRule {
    /** «Later» in the shade (`DayShade.TASK_SNOOZE_MS`): tells when it was pressed. */
    const val SNOOZE_MS = 20 * 60_000L

    /** A timer running longer was most likely forgotten: it does not count. */
    const val TIMER_MAX_MS = 12 * 60 * 60_000L

    /** «5 more min». */
    const val EXTRA_MS = 5 * 60_000L
    const val EXTRA_MAX = 3

    class Task(
        val taskId: String,
        val name: String,
        /** Because of the running timer (otherwise — the planned time). */
        val byTimer: Boolean,
        /** «18:45–19:15» — planned time; null when the timer runs outside of it. */
        val time: String?,
        /** Planned end; null while the timer runs. */
        val until: Long?,
        val extraLeft: Int,
    )

    /** [nextAt] — the next moment when the answer may change by itself. */
    class Tick(val task: Task?, val nextAt: Long?)

    private val NONE = Tick(null, null)

    private class Slot(val taskId: String, val name: String, val time: String, val start: Long, val end: Long)

    fun at(state: JSONObject, local: JSONObject, now: Long): Tick {
        val day = state.optJSONObject("day") ?: return NONE
        val horizon = day.num("until") ?: return NONE
        if (now >= horizon) return NONE
        val zone = (day.opt("timeZone") as? String)?.let { ShadeState.zone(it) } ?: return NONE
        val done = strings(state.optJSONArray("done"))
        var nextAt: Long? = null
        fun wake(at: Long) {
            val n = nextAt
            if (at > now && (n == null || at < n)) nextAt = at
        }
        wake(horizon)

        val slots = ArrayList<Slot>()
        for (o in objects(day.optJSONArray("slots"))) {
            val id = o.opt("taskId") as? String ?: continue
            val start = o.num("start") ?: continue
            val end = o.num("end") ?: continue
            if (id.isEmpty() || end <= start || id in done) continue
            wake(start)
            wake(end)
            slots.add(Slot(id, o.opt("name") as? String ?: "", o.opt("time") as? String ?: "", start, end))
        }
        // Overlapping tasks: the one that started last, as in the shade.
        fun current(taskId: String?): Slot? {
            var best: Slot? = null
            for (s in slots) {
                if (taskId != null && s.taskId != taskId) continue
                if (now < s.start || now >= s.end) continue
                if (best == null || s.start > best.start) best = s
            }
            return best
        }

        val snooze = state.optJSONObject("log")?.optJSONObject("snooze")
        val timer = state.optJSONObject("timer")
        val timerId = timer?.opt("taskId") as? String
        val at = timer?.num("at")
        val base = timer?.num("elapsedMs")
        var timerStart: Long? = null
        if (!timerId.isNullOrEmpty() && at != null && base != null && timer.opt("paused") == false &&
            timer.opt("taskDone") != true && timerId !in done
        ) {
            if (base + maxOf(0L, now - at) < TIMER_MAX_MS) {
                timerStart = at - base
                wake(at + TIMER_MAX_MS - base)
            }
        }

        // Rest and «do not disturb»: no window. The timer is stronger: «do not disturb» while working
        // is about notifications, and a rest counts only if it began after the timer.
        val checkin = state.optJSONObject("checkin")
        val rests = checkin?.opt("kind") == "rest"
        val quietUntil = (if (rests || checkin?.opt("kind") == "dnd") checkin?.num("until") else null)
            ?.takeIf { now < it }

        val task: Task
        if (timerStart != null && timerId != null) {
            // Started after «Later» — the owner changed his mind; pressed during the timer — it holds.
            val later = snooze?.num(timerId)
            if (later != null && now < later && later - SNOOZE_MS >= timerStart) {
                wake(later)
                return Tick(null, nextAt)
            }
            if (quietUntil != null && rests && (checkin?.num("at") ?: 0L) >= timerStart) {
                wake(quietUntil)
                return Tick(null, nextAt)
            }
            val s = current(timerId)
            val name = s?.name ?: slots.firstOrNull { it.taskId == timerId }?.name ?: timer?.opt("title") as? String ?: ""
            task = Task(timerId, name, true, s?.let { range(it, zone) }, null, 0)
        } else {
            for (q in objects(day.optJSONArray("quiet"))) {
                val from = q.num("from") ?: continue
                val to = q.num("to") ?: continue
                wake(from)
                if (now < from || now >= to) continue
                wake(to)
                return Tick(null, nextAt)
            }
            if (quietUntil != null) {
                wake(quietUntil)
                return Tick(null, nextAt)
            }
            val s = current(null) ?: return Tick(null, nextAt)
            val later = snooze?.num(s.taskId)
            if (later != null && now < later) {
                wake(later)
                return Tick(null, nextAt)
            }
            task = Task(s.taskId, s.name, false, range(s, zone), s.end, 0)
        }

        val mine = today(local, dateOf(now, zone))
        val pause = mine.optJSONObject("pause")?.num(task.taskId)
        if (pause != null && now < pause) {
            wake(pause)
            return Tick(null, nextAt)
        }
        val used = mine.optJSONObject("extra")?.num(task.taskId) ?: 0L
        val left = maxOf(0L, EXTRA_MAX - used).toInt()
        return Tick(Task(task.taskId, task.name, task.byTimer, task.time, task.until, left), nextAt)
    }

    /** «5 more min»: at most [EXTRA_MAX] per task and day; beyond that nothing changes. */
    fun extra(local: JSONObject, taskId: String, date: String, now: Long): JSONObject {
        val o = today(local, date)
        val extra = o.optJSONObject("extra") ?: JSONObject()
        val used = extra.num(taskId) ?: 0L
        if (used >= EXTRA_MAX) return o
        val pause = o.optJSONObject("pause") ?: JSONObject()
        return o.put("extra", extra.put(taskId, used + 1)).put("pause", pause.put(taskId, now + EXTRA_MS))
    }

    class Row(val time: String, val name: String, val done: Boolean, val current: Boolean)

    /**
     * Rows of the window: the plan of the local day [now] is in. What is done comes first (without
     * a time), then the rest by time, tasks without a time last.
     */
    fun plan(state: JSONObject, currentId: String, now: Long): List<Row> {
        val day = state.optJSONObject("day") ?: return emptyList()
        val done = strings(state.optJSONArray("done"))
        val slots = objects(day.optJSONArray("slots")).filter { (it.num("until") ?: 0L) > now }
        val past = objects(day.optJSONArray("done")).filter { (it.num("until") ?: 0L) > now }
        // Slots and completed tasks carry the end of their local day: the nearest one is today.
        val end = (slots + past).mapNotNull { it.num("until") }.minOrNull() ?: return emptyList()
        if (end - now > DAY_MAX_MS) return emptyList()
        val today = slots.filter { it.num("until") == end }.sortedBy { it.num("start") ?: Long.MAX_VALUE }
        val (gone, open) = today.partition { it.optString("taskId") in done }
        return (past.filter { it.num("until") == end } + gone)
            .distinctBy { it.optString("taskId") }
            .map { Row("", it.opt("name") as? String ?: "", done = true, current = false) } +
            open.map {
                Row(
                    it.opt("time") as? String ?: "",
                    it.opt("name") as? String ?: "",
                    done = false,
                    current = it.optString("taskId") == currentId,
                )
            }
    }

    /** The longest local day (clocks go back). */
    private const val DAY_MAX_MS = 25 * 60 * 60_000L

    /** «5 more min» of an earlier day do not count (a repeated task keeps its id). */
    private fun today(local: JSONObject, date: String): JSONObject =
        if (local.opt("date") == date) JSONObject(local.toString()) else JSONObject().put("date", date)

    fun dateOf(at: Long, zone: TimeZone): String = format("yyyy-MM-dd", at, zone)

    /** «≈18:45–19:15»: the start keeps the «≈» of a time the planner calculated. */
    private fun range(s: Slot, zone: TimeZone): String =
        "${s.time.ifEmpty { format("HH:mm", s.start, zone) }}–${format("HH:mm", s.end, zone)}"

    private fun format(pattern: String, at: Long, zone: TimeZone): String =
        SimpleDateFormat(pattern, Locale.ROOT).apply { timeZone = zone }.format(Date(at))

    private fun strings(a: JSONArray?): List<String> =
        if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.opt(it) as? String }

    private fun objects(a: JSONArray?): List<JSONObject> =
        if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }
}

/** Only a real number: a text or null in a damaged file is "unknown", not 0. */
internal fun JSONObject.num(key: String): Long? = (opt(key) as? Number)?.toLong()

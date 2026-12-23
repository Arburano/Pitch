package app.lifeos.notify

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The one task notification: "saved state + now → what to show, whether to ring, when to wake up
 * next". A line-by-line twin of `apps/workspace/src/shared/shadeDay.ts` (behaviour is tested
 * there): change both or neither. No Android classes here, only org.json.
 *
 * Works on these parts of `state.json` (v2):
 * - `day` — written by JS (`schedule`): `{timeZone, until, tasks, nudgeGapMs, quiet: [{from, to}],
 *   slots: [{taskId, start|null, end|null, time|null, name, text, from, until, nudgeUntil|null}],
 *   mornings: [{date, at, title, text}], evenings: [{date, at, title, sections: [{short, label,
 *   empty, items: [{taskId, name}]}]}], eveningSeen: date, done: [{taskId, name, until}]}`, times in epoch ms;
 *   `day.until` (end of the last planned day), `end` (planned end) and `done` (completed tasks of
 *   the day that ends at `until`) are read only by plugins/lifeos-focus through [ShadeState];
 * - `checkin` — «What I'm doing» `{kind: working|rest|dnd, text|null, at, until}`, also a past one;
 * - `log` — written only here: `{cursor, alerted: [], snooze: {taskId: until}, nudgeAt,
 *   nudged: [], morning, evening}`; a new `day` never resets it.
 */
internal object DayShade {
    /** A morning plan missed by more than this (phone was off) is not shown. */
    const val MORNING_LATE_MS = 2 * 60 * 60_000L

    /** An evening plan missed by more than this: it is night already. */
    const val EVENING_LATE_MS = 2 * 60 * 60_000L

    /** Task names in a line of the evening plan; the rest is a number. */
    const val EVENING_NAMES = 3

    /** A nudge delayed by more than this (Doze) is pointless. */
    const val NUDGE_LATE_MS = 15 * 60_000L

    /** «Later» on the task notification. */
    const val TASK_SNOOZE_MS = 20 * 60_000L

    /** A task snoozed past midnight lives this long after its new time. */
    const val SNOOZE_LIFE_MS = 60 * 60_000L

    /** How many "already rang / already nudged" keys are kept. */
    const val LOG_CAP = 40

    class Task(
        /** "Next at …" (silent, before the start) instead of the current task. */
        val next: Boolean,
        val taskId: String,
        val title: String,
        val text: String,
        val alert: Boolean,
        val nudge: Boolean,
        /** «Start» is offered unless the timer is already on this task. */
        val start: Boolean,
        val later: Boolean,
    )

    class Tick(val task: Task?, val morning: JSONObject?, val evening: JSONObject?, val nextAt: Long?)

    private class Slot(val o: JSONObject) {
        val taskId: String = o.optString("taskId")
        val start: Long? = o.longOrNull("start")
        val time: String = if (o.isNull("time")) "" else o.optString("time")
        val name: String = o.optString("name")
        val text: String = o.optString("text")
        val from: Long = o.optLong("from")
        val until: Long = o.optLong("until")
        val nudgeUntil: Long? = o.longOrNull("nudgeUntil")
        val title: String get() = if (time.isNotEmpty()) "$time · $name" else name
    }

    private class Pick(val s: Slot, val eff: Long)

    fun log(state: JSONObject): JSONObject =
        state.optJSONObject("log") ?: JSONObject().also { state.put("log", it) }

    /** The planned start, or the end of «Later» when the task was snoozed past it. */
    private fun effective(s: Slot, snooze: JSONObject?): Long? {
        val until = snooze?.longOrNull(s.taskId) ?: return s.start
        if (until < s.from) return s.start
        return if (s.start == null || s.start < until) until else s.start
    }

    private fun expiry(s: Slot, eff: Long?): Long =
        if (eff != null && eff != s.start) maxOf(s.until, eff + SNOOZE_LIFE_MS) else s.until

    private fun strings(o: JSONObject, key: String): List<String> {
        val a = o.optJSONArray(key) ?: return emptyList()
        return (0 until a.length()).map { a.optString(it) }
    }

    private fun remember(o: JSONObject, key: String, value: String) {
        o.put(key, JSONArray((strings(o, key).filter { it != value } + value).takeLast(LOG_CAP)))
    }

    private fun wall(at: Long, zone: String): String =
        SimpleDateFormat("HH:mm", Locale.ROOT)
            .apply { timeZone = ShadeState.zone(zone) ?: TimeZone.getDefault() }
            .format(Date(at))

    /**
     * Updates `log` inside [state] and says what to show. [silent]: the user is in the app or has
     * just pressed an action in the shade — nothing rings, what would have rung counts as seen.
     */
    fun tick(state: JSONObject, now: Long, silent: Boolean): Tick {
        val log = log(state)
        val snooze = log.optJSONObject("snooze")
        if (snooze != null) {
            for (id in snooze.keys().asSequence().toList()) {
                if (snooze.optLong(id) <= now - 86_400_000L) snooze.remove(id)
            }
        }
        var nextAt: Long? = null
        fun wake(at: Long) {
            val n = nextAt
            if (at > now && (n == null || at < n)) nextAt = at
        }

        // ---------- «What I'm doing» ----------
        val checkin = state.optJSONObject("checkin")
        val checkinEnd = checkin?.optLong("until") ?: 0L
        val rest = checkin?.optString("kind") == "rest"
        val hush = checkin != null && checkin.optString("kind") != "working" && now < checkinEnd
        if (checkin != null) wake(checkinEnd)
        val day = state.optJSONObject("day") ?: return Tick(null, null, null, nextAt)

        // ---------- morning plan ----------
        var morning: JSONObject? = null
        for (m in day.optJSONArray("mornings")?.objects().orEmpty()) {
            val date = m.optString("date")
            val at = m.optLong("at")
            if (date <= log.optString("morning", "")) continue
            if (at > now) {
                wake(at)
                continue
            }
            if (!silent && now - at <= MORNING_LATE_MS) morning = m
            log.put("morning", date)
        }

        // ---------- evening plan ----------
        // Without `silent`: an action in the shade at 21:30 must not swallow it; what the user has
        // already opened in the app is told by `eveningSeen`.
        var evening: JSONObject? = null
        for (e in day.optJSONArray("evenings")?.objects().orEmpty()) {
            val date = e.optString("date")
            val at = e.optLong("at")
            if (date <= log.optString("evening", "") || date <= day.optString("eveningSeen", "")) continue
            if (at > now) {
                wake(at)
                continue
            }
            // Rest / «do not disturb»: wait for its end (there is an alarm for it).
            if (hush) continue
            if (now - at <= EVENING_LATE_MS) evening = e
            log.put("evening", date)
        }
        if (!day.optBoolean("tasks")) return Tick(null, morning, evening, nextAt)

        // ---------- which task ----------
        val cursor = log.optLong("cursor")
        var current: Pick? = null
        var untimed: Slot? = null
        var next: Pick? = null
        for (o in day.optJSONArray("slots")?.objects().orEmpty()) {
            val s = Slot(o)
            if (s.taskId.isEmpty()) continue
            val eff = effective(s, snooze)
            val until = expiry(s, eff)
            if (now >= until) continue
            wake(s.from)
            wake(until)
            if (eff != null) wake(eff)
            val visible = now >= s.from
            if (eff != null && eff <= now) {
                if (eff >= cursor) {
                    val c = current
                    if (c == null || eff > c.eff || (eff == c.eff && (s.start ?: 0L) > (c.s.start ?: 0L))) {
                        current = Pick(s, eff)
                    }
                    continue
                }
            } else if (eff != null) {
                val n = next
                if (visible && (n == null || eff < n.eff)) next = Pick(s, eff)
                continue
            }
            if (s.start == null && visible && untimed == null) untimed = s
        }

        val timer = state.optJSONObject("timer")
        val timerTask = if (timer == null || timer.isNull("taskId")) null else timer.optString("taskId")
        val timerRuns = timer != null && !timer.optBoolean("paused")
        val c = current
        if (c != null) {
            val s = c.s
            if (s.start != null) log.put("cursor", maxOf(cursor, s.start))
            val startable = timerTask != s.taskId
            val key = "${s.taskId}@${c.eff}"
            var alert = false
            if (hush) {
                // The current task rings when the state ends; after a rest — even a second time.
                if (rest) log.put("alerted", JSONArray(strings(log, "alerted").filter { it != key }))
            } else if (key !in strings(log, "alerted")) {
                alert = !silent && startable
                remember(log, "alerted", key)
            }
            // ---------- «not started» ----------
            var nudge = false
            val gap = day.optLong("nudgeGapMs")
            if (gap > 0 && s.nudgeUntil != null && key !in strings(log, "nudged")) {
                val at = maxOf(c.eff, log.optLong("nudgeAt"), checkinEnd) + gap
                if (at < s.nudgeUntil) {
                    if (at > now) {
                        wake(at)
                    } else {
                        val quiet = day.optJSONArray("quiet")?.objects().orEmpty()
                            .any { now >= it.optLong("from") && now < it.optLong("to") }
                        nudge = !silent && now < s.nudgeUntil && now - at <= NUDGE_LATE_MS && !timerRuns && !quiet
                        remember(log, "nudged", key)
                        if (nudge) log.put("nudgeAt", now)
                    }
                }
            }
            val text = if (nudge) {
                listOf(Labels.get(state, "taskNotStarted"), s.text).filter { it.isNotEmpty() }.joinToString(" · ")
            } else {
                s.text
            }
            return Tick(Task(false, s.taskId, s.title, text, alert || nudge, nudge, startable, true), morning, evening, nextAt)
        }
        val u = untimed
        if (u != null) {
            return Tick(Task(false, u.taskId, u.title, u.text, false, false, timerTask != u.taskId, true), morning, evening, nextAt)
        }
        val n = next
        if (n != null) {
            val s = n.s
            val time = if (n.eff == s.start && s.time.isNotEmpty()) s.time else wall(n.eff, day.optString("timeZone"))
            val title = Labels.format(Labels.get(state, "taskNext"), "time" to time, "title" to s.name)
            return Tick(Task(true, s.taskId, title, s.text, false, false, timerTask != s.taskId, false), morning, evening, nextAt)
        }
        return Tick(null, morning, evening, nextAt)
    }

    /** Texts of the evening notification: the collapsed line and the expanded ones. */
    fun eveningText(e: JSONObject): Pair<String, List<String>> {
        val short = mutableListOf<String>()
        val lines = mutableListOf<String>()
        for (s in e.optJSONArray("sections")?.objects().orEmpty()) {
            val items = s.optJSONArray("items")?.objects().orEmpty()
            val n = items.size
            if (n == 0) {
                s.optString("empty").takeIf { it.isNotEmpty() }?.let { lines.add(it) }
                continue
            }
            short.add(Labels.format(s.optString("short"), "n" to n))
            val names = items.take(EVENING_NAMES).joinToString(", ") { it.optString("name") }
            val more = if (n > EVENING_NAMES) " +${n - EVENING_NAMES}" else ""
            lines.add("${s.optString("label")} ($n): $names$more")
        }
        return Pair(short.joinToString(" · ").ifEmpty { lines.firstOrNull().orEmpty() }, lines)
    }

    /** «Done»: the task leaves every day of the schedule (to `done`) before JS confirms. */
    fun dropTask(state: JSONObject, taskId: String) {
        val day = state.optJSONObject("day") ?: return
        for (e in day.optJSONArray("evenings")?.objects().orEmpty()) {
            for (s in e.optJSONArray("sections")?.objects().orEmpty()) {
                val items = s.optJSONArray("items")?.objects().orEmpty()
                s.put("items", JSONArray(items.filter { it.optString("taskId") != taskId }))
            }
        }
        val slots = day.optJSONArray("slots")?.objects().orEmpty()
        val gone = slots.filter { it.optString("taskId") == taskId }.minByOrNull { it.optLong("until") }
        day.put("slots", JSONArray(slots.filter { it.optString("taskId") != taskId }))
        if (gone == null) return
        val done = day.optJSONArray("done") ?: JSONArray().also { day.put("done", it) }
        done.put(JSONObject().put("taskId", taskId).put("name", gone.optString("name")).put("until", gone.optLong("until")))
    }

    /** «Later»: the same task again in 20 min unless the next one takes over. */
    fun snooze(state: JSONObject, taskId: String, now: Long) {
        val log = log(state)
        val snooze = log.optJSONObject("snooze") ?: JSONObject().also { log.put("snooze", it) }
        snooze.put(taskId, now + TASK_SNOOZE_MS)
    }

    /** The state «What I'm doing» if it lasts at [now]. */
    fun checkin(state: JSONObject, now: Long): JSONObject? =
        state.optJSONObject("checkin")?.takeIf { now < it.optLong("until") }

    /** «End»: a past state stays, it still delays «not started». */
    fun endCheckin(state: JSONObject, now: Long) {
        checkin(state, now)?.put("until", now)
    }

    /** The slot of the task to start: name for the timer title. */
    fun nameOf(state: JSONObject, taskId: String): String? =
        state.optJSONObject("day")?.optJSONArray("slots")?.objects().orEmpty()
            .firstOrNull { it.optString("taskId") == taskId }?.optString("name")

    /** `state.json` v1 (W7) → v2: the «today» heap goes away, every other field stays. */
    fun migrate(state: JSONObject): Boolean {
        if (state.optInt("v") >= 2) return false
        state.remove("today")
        state.put("v", 2)
        return true
    }
}

private fun JSONObject.longOrNull(key: String): Long? = if (isNull(key)) null else optLong(key)

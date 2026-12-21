package app.lifeos.usage

/** What happened, without Android types, so the rules below run in a plain JVM test. */
enum class Kind { RESUMED, PAUSED, STOPPED, SCREEN_OFF, KEYGUARD_SHOWN, SHUTDOWN, STARTUP }

data class UsageEvent(val kind: Kind, val timeMs: Long, val pkg: String = "", val activity: String = "")

data class UsageSession(val pkg: String, val startMs: Long, val endMs: Long)

/** Sessions of one app closer than this are one session. */
const val MERGE_GAP_MS = 5_000L
/** Shorter visits are trampolines (share sheets, redirects), not use. */
const val MIN_SESSION_MS = 1_000L

/**
 * Foreground sessions from usage events in time order. One app at a time: the last one resumed.
 *
 * The rules never add time nobody saw: an app whose pause is missing ends when the next app
 * resumes, the screen turns off, the lock screen shows or the phone shuts down; a pause without
 * a known resume gives nothing. In split screen only the app resumed last counts.
 *
 * `events` should start well before `fromMs`, so a session already open at `fromMs` is seen;
 * results are cut to `fromMs..toMs`. A session still open at the end lasts until `toMs`
 * (the caller passes at most "now").
 */
fun buildSessions(
    events: List<UsageEvent>,
    fromMs: Long,
    toMs: Long,
    skip: (String) -> Boolean = { false },
): List<UsageSession> {
    val raw = ArrayList<UsageSession>()
    var pkg: String? = null
    var since = 0L
    // Activities of `pkg` that are resumed now: the next activity of an app may resume before the
    // previous one is paused.
    val resumed = HashSet<String>()
    // Paused and not stopped yet ("pkg/activity"). Its late STOPPED must not end a second instance
    // of the same activity class that has resumed since.
    val awaitingStop = HashSet<String>()
    var last = Long.MIN_VALUE

    fun close(at: Long) {
        val p = pkg
        if (p != null && at > since) raw.add(UsageSession(p, since, at))
        pkg = null
        resumed.clear()
    }

    for (e in events) {
        // The clock was moved back: keep time monotonic instead of producing negative sessions.
        val t = maxOf(e.timeMs, last)
        if (t >= toMs) break
        val key = "${e.pkg}/${e.activity}"
        when (e.kind) {
            Kind.RESUMED -> {
                if (pkg != e.pkg) {
                    close(t)
                    pkg = e.pkg
                    since = t
                }
                resumed.add(e.activity)
            }
            Kind.PAUSED -> {
                awaitingStop.add(key)
                if (pkg == e.pkg) {
                    resumed.remove(e.activity)
                    if (resumed.isEmpty()) close(t)
                }
            }
            Kind.STOPPED -> {
                // Without a pause before it, the stop is the only sign that the activity left.
                if (!awaitingStop.remove(key) && pkg == e.pkg && resumed.remove(e.activity) && resumed.isEmpty()) close(t)
            }
            Kind.SCREEN_OFF, Kind.KEYGUARD_SHOWN, Kind.SHUTDOWN -> close(t)
            // The phone died without SHUTDOWN: the app was seen for the last time at the previous event.
            Kind.STARTUP -> {
                close(if (last == Long.MIN_VALUE) t else last)
                awaitingStop.clear()
            }
        }
        last = t
    }
    close(toMs)

    return merge(merge(raw).filter { it.endMs - it.startMs >= MIN_SESSION_MS && !skip(it.pkg) })
        .filter { it.endMs > fromMs && it.startMs < toMs }
        .map { UsageSession(it.pkg, maxOf(it.startMs, fromMs), minOf(it.endMs, toMs)) }
}

/** Joins neighbours of the same app with a gap under [MERGE_GAP_MS]; another (not skipped) app between keeps them apart. */
private fun merge(sessions: List<UsageSession>): List<UsageSession> {
    val out = ArrayList<UsageSession>()
    for (s in sessions) {
        val prev = out.lastOrNull()
        if (prev != null && prev.pkg == s.pkg && s.startMs - prev.endMs < MERGE_GAP_MS) {
            out[out.size - 1] = UsageSession(prev.pkg, prev.startMs, maxOf(prev.endMs, s.endMs))
        } else {
            out.add(s)
        }
    }
    return out
}

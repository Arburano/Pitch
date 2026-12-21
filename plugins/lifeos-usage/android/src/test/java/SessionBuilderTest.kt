package app.lifeos.usage

import org.junit.Assert.assertEquals
import org.junit.Test

/** Times in seconds; `on` / `off` / `stop` are resume, pause and stop of an activity. */
class SessionBuilderTest {
    private fun ev(kind: Kind, s: Int, pkg: String = "", act: String = "Main") = UsageEvent(kind, s * 1000L, pkg, act)
    private fun on(s: Int, pkg: String, act: String = "Main") = ev(Kind.RESUMED, s, pkg, act)
    private fun off(s: Int, pkg: String, act: String = "Main") = ev(Kind.PAUSED, s, pkg, act)
    private fun stop(s: Int, pkg: String, act: String = "Main") = ev(Kind.STOPPED, s, pkg, act)

    private fun run(vararg events: UsageEvent, from: Int = 0, to: Int = 1000, skip: Set<String> = setOf("home")) =
        buildSessions(events.toList(), from * 1000L, to * 1000L) { it in skip }
            .map { "${it.pkg} ${it.startMs / 1000}-${it.endMs / 1000}" }

    @Test
    fun plainSessionsAndLauncherLeftOut() {
        assertEquals(
            listOf("a 10-60", "b 70-90"),
            run(on(0, "home"), off(10, "home"), on(10, "a"), off(60, "a"), on(60, "home"), off(70, "home"), on(70, "b"), off(90, "b")),
        )
    }

    @Test
    fun openAtBothEdges() {
        assertEquals(listOf("a 100-150"), run(on(20, "a"), off(150, "a"), from = 100, to = 200))
        assertEquals(listOf("a 180-200"), run(on(180, "a"), from = 100, to = 200))
        assertEquals(listOf("a 100-200"), run(on(20, "a"), from = 100, to = 200))
        assertEquals(emptyList<String>(), run(on(20, "a"), off(90, "a"), from = 100, to = 200))
        assertEquals(listOf("a 180-200"), run(on(180, "a"), off(210, "a"), on(210, "b"), from = 100, to = 200))
    }

    @Test
    fun missingPauseEndsAtTheNextApp() {
        assertEquals(listOf("a 10-40", "b 40-90"), run(on(10, "a"), on(40, "b"), off(90, "b")))
        assertEquals(listOf("a 10-40"), run(on(10, "a"), on(40, "home")))
    }

    @Test
    fun missingResumeInventsNothing() {
        assertEquals(emptyList<String>(), run(off(50, "a"), stop(51, "a")))
    }

    @Test
    fun activitiesOfOneAppOverlap() {
        assertEquals(
            listOf("a 10-90"),
            run(on(10, "a", "List"), on(30, "a", "Item"), off(31, "a", "List"), stop(32, "a", "List"), off(90, "a", "Item")),
        )
        // The usual order: pause, resume, stop.
        assertEquals(
            listOf("a 10-90"),
            run(on(10, "a", "List"), off(30, "a", "List"), on(31, "a", "Item"), stop(32, "a", "List"), off(90, "a", "Item")),
        )
    }

    @Test
    fun lateStopOfAnotherInstanceDoesNotEndTheSession() {
        assertEquals(listOf("a 10-90"), run(on(10, "a"), off(30, "a"), on(30, "a"), stop(31, "a"), off(90, "a")))
    }

    @Test
    fun stopWithoutPauseEnds() {
        assertEquals(listOf("a 10-40"), run(on(10, "a"), stop(40, "a"), to = 100))
    }

    @Test
    fun screenOffKeyguardAndShutdownEnd() {
        for (kind in listOf(Kind.SCREEN_OFF, Kind.KEYGUARD_SHOWN, Kind.SHUTDOWN)) {
            assertEquals(listOf("a 10-40", "a 100-120"), run(on(10, "a"), ev(kind, 40), off(41, "a"), on(100, "a"), off(120, "a")))
        }
    }

    @Test
    fun startupWithoutShutdownEndsAtTheLastSeenEvent() {
        assertEquals(
            listOf("a 10-30"),
            run(on(10, "a", "X"), on(30, "a", "Y"), ev(Kind.STARTUP, 500), on(510, "home")),
        )
    }

    @Test
    fun mergesShortGapsButNotAcrossAnotherApp() {
        assertEquals(listOf("a 10-60"), run(on(10, "a"), off(30, "a"), on(34, "a"), off(60, "a")))
        assertEquals(listOf("a 10-30", "a 35-60"), run(on(10, "a"), off(30, "a"), on(35, "a"), off(60, "a")))
        assertEquals(
            listOf("a 10-30", "b 30-32", "a 32-60"),
            run(on(10, "a"), off(30, "a"), on(30, "b"), off(32, "b"), on(32, "a"), off(60, "a")),
        )
        // A quick look at the home screen is a short gap too; a longer one is not.
        for ((back, expected) in listOf(33 to listOf("a 10-60"), 36 to listOf("a 10-30", "a 36-60"))) {
            assertEquals(
                expected,
                run(on(10, "a"), off(30, "a"), on(30, "home"), off(back, "home"), on(back, "a"), off(60, "a")),
            )
        }
    }

    @Test
    fun trampolinesDoNotSplitASession() {
        val events = listOf(
            UsageEvent(Kind.RESUMED, 10_000, "a", "Main"),
            UsageEvent(Kind.PAUSED, 30_000, "a", "Main"),
            UsageEvent(Kind.RESUMED, 30_100, "share", "Jump"),
            UsageEvent(Kind.PAUSED, 30_400, "share", "Jump"),
            UsageEvent(Kind.RESUMED, 30_500, "a", "Main"),
            UsageEvent(Kind.PAUSED, 60_000, "a", "Main"),
        )
        assertEquals(listOf(UsageSession("a", 10_000, 60_000)), buildSessions(events, 0, 100_000))
    }

    @Test
    fun clockMovedBackGivesNoNegativeSessions() {
        assertEquals(listOf("a 100-150"), run(on(100, "a"), off(50, "a"), on(60, "a"), off(150, "a")))
    }
}

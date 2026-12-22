package app.lifeos.focus

import org.junit.Assert.assertEquals
import org.junit.Test

class FocusGateTest {
    private val chosen = setOf("yt", "chat")
    private val over = setOf("shade", "keyboard")

    private fun front(current: String?, pkg: String, activity: Boolean) =
        FocusGate.foreground(current, pkg, activity, chosen, over)

    @Test
    fun `the shade and the keyboard leave the app below in front`() {
        assertEquals("yt", front("yt", "shade", true))
        assertEquals("yt", front("yt", "keyboard", false))
        assertEquals(null, front(null, "shade", true))
    }

    @Test
    fun `an activity comes to the front, home leaves the app`() {
        assertEquals("yt", front("home", "yt", true))
        assertEquals("home", front("yt", "home", true))
    }

    @Test
    fun `a chat bubble of a chosen app is not an opened app`() {
        assertEquals("maps", front("maps", "chat", false))
        assertEquals("yt", front("yt", "yt", false))
    }

    @Test
    fun `an unknown window means another app`() {
        assertEquals("other", front("yt", "other", false))
    }

    @Test
    fun `a launch on its way is not repeated`() {
        val g = StubGate()
        assertEquals(StubAct.SHOW, g.decide(0, false, false, true))
        assertEquals(StubAct.NONE, g.decide(300, false, false, true))
        g.seen()
        assertEquals(StubAct.NONE, g.decide(2_000, true, false, true))
    }

    @Test
    fun `a phone that does not show the screen goes home`() {
        val g = StubGate()
        assertEquals(StubAct.SHOW, g.decide(0, false, false, true))
        assertEquals(StubAct.SHOW, g.decide(1_600, false, false, false))
        assertEquals(StubAct.HOME, g.decide(3_200, false, false, false))
        // The next opening starts from scratch.
        assertEquals(StubAct.SHOW, g.decide(10_000, false, false, true))
    }

    @Test
    fun `an app that fights back does not make it blink`() {
        val g = StubGate()
        val acts = (0 until 6).map { i -> g.decide(i * 1_600L, false, false, true).also { g.seen() } }
        assertEquals(List(4) { StubAct.SHOW } + StubAct.HOME + StubAct.SHOW, acts)
    }

    @Test
    fun `split screen - using the other half goes home, just showing does not`() {
        val g = StubGate()
        g.decide(0, false, false, true)
        g.seen()
        assertEquals(StubAct.NONE, g.decide(1_000, true, true, true))
        assertEquals(StubAct.NONE, g.decide(5_000, true, true, false))
        assertEquals(StubAct.HOME, g.decide(6_000, true, true, true))
    }

    @Test
    fun `the clock moved back does not stop it`() {
        val g = StubGate()
        g.decide(1_000_000, false, false, true)
        g.seen()
        assertEquals(StubAct.SHOW, g.decide(5_000, false, false, true))
    }
}

package app.lifeos.focus

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FocusGateTest {
    private val min = 60_000L

    @Test
    fun `the last opened app is in front, system screens over it do not count`() {
        assertEquals("yt", FocusGate.front("home", listOf("chat", "yt")))
        assertEquals("yt", FocusGate.front("yt", emptyList()))
        assertEquals("yt", FocusGate.front("yt", listOf("com.android.systemui", "com.android.permissioncontroller")))
        assertEquals("home", FocusGate.front("yt", listOf("home")))
        assertEquals(null, FocusGate.front(null, listOf("android")))
    }

    @Test
    fun `«Close» holds for ten minutes, for that app and that task`() {
        val presses = listOf(Press(100 * min, "yt", "a", "Task a"))
        assertTrue(FocusGate.closed(presses, "yt", "a", 100 * min))
        assertTrue(FocusGate.closed(presses, "yt", "a", 110 * min - 1))
        assertFalse(FocusGate.closed(presses, "yt", "a", 110 * min))
        assertFalse(FocusGate.closed(presses, "ig", "a", 101 * min))
        assertFalse(FocusGate.closed(presses, "yt", "b", 101 * min))
    }

    @Test
    fun `the clock moved back does not keep it closed`() {
        assertFalse(FocusGate.closed(listOf(Press(100 * min, "yt", "a", "")), "yt", "a", 40 * min))
    }

    private val now = 1_000 * min
    private val tonight = now + 300 * min

    private fun slot(id: String, start: Long?, until: Long = tonight) = JSONObject()
        .put("taskId", id).put("name", "Task $id").put("until", until)
        .put("start", start ?: JSONObject.NULL).put("time", if (start == null) JSONObject.NULL else "t$id")

    private fun rows(slots: List<JSONObject>, done: List<JSONObject>, shade: List<String> = emptyList()) = FocusRule.plan(
        JSONObject()
            .put("day", JSONObject().put("slots", JSONArray(slots)).put("done", JSONArray(done)))
            .put("done", JSONArray(shade)),
        "b",
        now,
    ).map { "${if (it.done) "x" else "-"}${if (it.current) "*" else ""} ${it.time} ${it.name}" }

    @Test
    fun `the plan of today - done, by time, without a time`() {
        val tomorrow = tonight + 24 * 60 * min
        assertEquals(
            listOf("x  Task z", "- ta Task a", "-* tb Task b", "-  Task u"),
            rows(
                listOf(slot("u", null), slot("b", now), slot("a", now - min), slot("c", now + 900 * min, tomorrow)),
                listOf(slot("z", null), slot("old", null, now - min)),
            ),
        )
    }

    @Test
    fun `completed in the shade counts as done, once`() {
        assertEquals(
            listOf("x  Task a", "-* tb Task b"),
            rows(listOf(slot("a", now - min), slot("b", now)), listOf(slot("a", null)), listOf("a")),
        )
    }

    @Test
    fun `no list for a day without tasks or a damaged schedule`() {
        assertEquals(emptyList<String>(), rows(listOf(slot("c", null, tonight + 48 * 60 * min)), emptyList()))
        assertTrue(FocusRule.plan(JSONObject(), "b", now).isEmpty())
        assertTrue(FocusRule.plan(JSONObject().put("day", JSONObject().put("slots", "x")), "b", now).isEmpty())
    }
}

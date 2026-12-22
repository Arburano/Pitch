package app.lifeos.focus

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same examples as `apps/workspace/src/shared/focusRule.test.ts` (written by it). */
class FocusRuleTest {
    private fun fixture(name: String): String =
        javaClass.getResourceAsStream("/fixtures/$name")!!.bufferedReader(Charsets.UTF_8).readText()

    /** Key order does not matter, and 1 equals 1L. */
    private fun plain(v: Any?): Any? = when (v) {
        null, JSONObject.NULL -> null
        is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
        is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
        is Number -> v.toLong()
        else -> v
    }

    private fun result(t: FocusRule.Tick): Map<String, Any?> = mapOf(
        "task" to t.task?.let {
            mapOf(
                "taskId" to it.taskId,
                "name" to it.name,
                "byTimer" to it.byTimer,
                "time" to it.time,
                "until" to it.until,
                "extraLeft" to it.extraLeft.toLong(),
            )
        },
        "nextAt" to t.nextAt,
    )

    @Test
    fun decisions() {
        val cases = JSONObject(fixture("focus-cases.json")).getJSONArray("cases")
        assertTrue(cases.length() > 40)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val got = FocusRule.at(c.getJSONObject("state"), c.optJSONObject("local") ?: JSONObject(), c.getLong("now"))
            assertEquals(c.getString("name"), plain(c.getJSONObject("want")), result(got))
        }
    }

    @Test
    fun exceptions() {
        val cases = JSONObject(fixture("focus-cases.json")).getJSONArray("local")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val local = c.getJSONObject("local")
            val before = local.toString()
            val got = when (c.getString("op")) {
                "extra" -> FocusRule.extra(local, c.getString("taskId"), c.getString("date"), c.getLong("now"))
                else -> FocusRule.turnOff(local, c.getString("taskId"), c.getString("date"))
            }
            assertEquals(c.getString("name"), plain(c.getJSONObject("want")), plain(got))
            assertEquals("the input is not changed", before, local.toString())
        }
    }

    @Test
    fun neverBlockList() {
        assertEquals(plain(JSONArray(fixture("never-block.json"))), FocusGate.NEVER.sorted())
    }
}

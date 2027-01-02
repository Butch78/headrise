package cards.fruit.headrise

import java.time.Instant
import java.time.ZoneId
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BusTest {
    private val zone = ZoneId.of("Europe/Zurich")
    private val now = Instant.parse("2027-01-04T07:00:00Z")

    private fun foot(minutes: Int) = """{"journey":null,"walk":{"duration":${minutes * 60}}}"""

    private fun leg(from: String, leaves: String, real: String? = null, line: String = """"category":"B","number":"30"""") =
        """{"journey":{$line},"walk":null,"departure":{"station":{"name":"Basel, $from"},"departure":"2027-01-04T$leaves:00+0100",
            "prognosis":{"departure":${real?.let { "\"2027-01-04T$it:00+0100\"" } ?: "null"}}}}"""

    private fun way(arrives: String, vararg legs: String) =
        """{"to":{"arrival":"2027-01-04T$arrives:00+01:00","prognosis":{"arrival":null}},"sections":[${legs.joinToString(",")}]}"""

    private fun rides(vararg ways: String) = Timetable.parse(JSONObject("""{"connections":[${ways.joinToString(",")}]}"""))

    @Test
    fun `says when it leaves the stop that gets you there first, and then the other stop`() {
        val all =
            rides(
                // Seven minutes on foot, and it leaves in six.
                way("08:14", foot(7), leg("Wettsteinplatz", "08:06")),
                // Two minutes late, and with a change.
                way("08:19", foot(7), leg("Messeplatz", "08:07", "08:09", """"category":"T","number":"2""""), leg("Bahnhof", "08:14")),
                way("08:21", foot(7), leg("Messeplatz", "08:12")),
                way("08:22", foot(3), leg("Claraplatz", "08:05")),
            )
        assertEquals(Words("08:09 Tram 2 · Messeplatz", "or 08:05 Bus 30 · Claraplatz"), say(all, now, zone))
    }

    @Test
    fun `with one stop it says the next one there`() {
        val one = way("08:14", foot(3), leg("Claraplatz", "08:05"))
        assertEquals(Words("08:05 Bus 30 · Claraplatz", "or 08:12 Bus 30 · Claraplatz"), say(rides(one, way("08:21", foot(3), leg("Claraplatz", "08:12"))), now, zone))
        assertEquals(Words("08:05 Bus 30 · Claraplatz", ""), say(rides(one), now, zone))
    }

    @Test
    fun `of the same bus at two stops it takes the one that leaves you more time`() {
        val all = rides(way("08:22", foot(6), leg("Claraplatz", "08:08")), way("08:22", foot(4), leg("Messeplatz", "08:10")))
        assertEquals("08:10 Bus 30 · Messeplatz", say(all, now, zone)?.title)
    }

    @Test
    fun `says nothing when nothing can be reached`() {
        assertNull(say(rides(way("08:15", foot(3), leg("Claraplatz", "08:02"))), now, zone))
        // All the way on foot.
        assertEquals(emptyList<Ride>(), rides(way("08:15", foot(15))))
    }

    @Test
    fun `knows a tram in Zürich by its number`() {
        fun line(journey: String) = rides(way("08:15", leg("Claraplatz", "08:05", line = journey))).single().line
        assertEquals("Tram 11", line(""""category":null,"operator":"VBZ","number":"011""""))
        assertEquals("Bus 80", line(""""category":"","operator":"VBZ","number":"80""""))
        assertEquals("IR 75", line(""""category":"IR","operator":"SBB","number":"75""""))
    }

    @Test
    fun `walking by the gym and working next door are no visits`() {
        val minute = 60_000L
        assertNull(Visit.of(0, 14 * minute))
        assertEquals(70L, Visit.of(0, 70 * minute)?.minutes)
        assertNull(Visit.of(0, 300 * minute))
    }
}

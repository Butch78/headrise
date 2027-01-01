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

    private fun on(line: String, to: String) = """{$line,"to":"$to"}"""

    private val bus = on(""""category":"B","number":"30"""", "Bad Bahnhof")

    private fun foot(minutes: Int) = """{"journey":null,"walk":{"duration":${minutes * 60}}}"""

    private fun leg(journey: String, from: String, leaves: String, real: String? = null) =
        """{"journey":$journey,"walk":null,"departure":{"station":{"name":"Basel, $from"},"departure":"2027-01-04T$leaves:00+0100",
            "prognosis":{"departure":${real?.let { "\"2027-01-04T$it:00+0100\"" } ?: "null"}}}}"""

    private fun way(arrives: String, vararg legs: String) =
        """{"to":{"arrival":"2027-01-04T$arrives:00+01:00","prognosis":{"arrival":null}},"sections":[${legs.joinToString(",")}]}"""

    private fun rides(vararg ways: String) = Timetable.parse(JSONObject("""{"connections":[${ways.joinToString(",")}]}"""))

    @Test
    fun `says the stop that gets you there first, and the next best`() {
        val all =
            rides(
                // Seven minutes on foot, and it leaves in six.
                way("08:14", foot(7), leg(bus, "Wettsteinplatz", "08:06")),
                way("08:22", foot(3), leg(bus, "Claraplatz", "08:05")),
                way("08:19", foot(7), leg(on(""""category":"T","number":"2"""", "Basel, Eglisee"), "Messeplatz", "08:07", "08:09"), leg(on(""""category":"S","number":"6"""", "Zell"), "Bahnhof", "08:14")),
            )
        assertEquals(
            Words(
                "Messeplatz: Tram 2 at 08:09",
                "Go in 2 min, 7 min on foot. Towards Eglisee. Then S6. There at 08:19.\nOr Claraplatz: Bus 30 at 08:05, there at 08:22.",
            ),
            say(all, now, zone),
        )
    }

    @Test
    fun `of the same bus at two stops it takes the one that leaves you more time`() {
        val all = rides(way("08:22", foot(6), leg(bus, "Claraplatz", "08:08")), way("08:22", foot(4), leg(bus, "Messeplatz", "08:10")))
        assertEquals("Messeplatz: Bus 30 at 08:10", say(all, now, zone)?.title)
    }

    @Test
    fun `says nothing when nothing can be reached`() {
        assertNull(say(rides(way("08:15", foot(3), leg(bus, "Claraplatz", "08:02"))), now, zone))
        // All the way on foot.
        assertEquals(emptyList<Ride>(), rides(way("08:15", foot(15))))
    }

    @Test
    fun `knows a tram in Zürich by its number`() {
        fun line(journey: String) = rides(way("08:15", leg(on(journey, "Somewhere"), "Claraplatz", "08:05"))).single().line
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

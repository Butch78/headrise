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

    private fun journey(kind: String, number: String, to: String) = """{"category":"$kind","number":"$number","to":"$to"}"""

    private fun leg(journey: String?, leaves: String, real: String?) =
        """{"journey":${journey ?: "null"},"departure":{"station":{"name":"Basel SBB"},"departure":"2027-01-04T$leaves:00+0100",
            "prognosis":{"departure":${real?.let { "\"2027-01-04T$it:00+0100\"" } ?: "null"}}}}"""

    private fun way(arrives: String, vararg legs: String) =
        """{"to":{"arrival":"2027-01-04T$arrives:00+01:00","prognosis":{"arrival":null}},"sections":[${legs.joinToString(",")}]}"""

    private fun rides(vararg ways: String) = Timetable.parse(JSONObject("""{"connections":[${ways.joinToString(",")}]}"""))

    private fun near(name: String, walk: Int) = Near(Stop(name, "Basel, $name"), walk)

    private fun bus(number: String, leaves: String, arrives: String, real: String? = null) =
        way(arrives, leg(journey("B", number, "Bad Bahnhof"), leaves, real))

    @Test
    fun `says the first that you still reach, with its delay`() {
        val all =
            rides(
                bus("30", "08:02", "08:15"),
                """{"from":{"departure":"2027-01-04T08:00:00+0100"},"to":{"arrival":"2027-01-04T08:18:00+0100"},
                    "sections":[${leg(null, "08:00", null)},${leg(journey("B", "36", "Kleinhüningen"), "08:09", null)}]}""",
                way("08:20", leg(journey("T", "2", "Eglisee"), "08:02", "08:04"), leg(journey("S", "6", "Zell"), "08:12", null)),
                bus("30", "08:17", "08:30"),
            )
        assertEquals(
            Words(
                "Messeplatz: Tram 2 at 08:04",
                "Go in 1 min, 3 min on foot. Towards Eglisee. Then S6. There at 08:20.\nOr Messeplatz: Bus 30 at 08:17, there at 08:30.",
            ),
            say(mapOf(near("Messeplatz", 3) to all), now, zone),
        )
    }

    @Test
    fun `chooses the stop that gets you there first`() {
        val ways =
            mapOf(
                near("Claraplatz", 3) to rides(bus("30", "08:05", "08:22"), bus("30", "08:15", "08:32")),
                near("Wettsteinplatz", 7) to rides(bus("31", "08:06", "08:14"), bus("31", "08:09", "08:19")),
            )
        // The one at 08:06 is too close for seven minutes on foot.
        assertEquals(
            Words(
                "Wettsteinplatz: Bus 31 at 08:09",
                "Go in 2 min, 7 min on foot. Towards Bad Bahnhof. There at 08:19.\nOr Claraplatz: Bus 30 at 08:05, there at 08:22.",
            ),
            say(ways, now, zone),
        )
    }

    @Test
    fun `of the same bus at two stops it takes the one that leaves you more time`() {
        val ways = mapOf(near("Claraplatz", 6) to rides(bus("30", "08:08", "08:22")), near("Messeplatz", 4) to rides(bus("30", "08:10", "08:22")))
        assertEquals("Messeplatz: Bus 30 at 08:10", say(ways, now, zone)?.title)
    }

    @Test
    fun `says nothing when nothing can be reached`() {
        assertNull(say(mapOf(near("Messeplatz", 3) to rides(bus("30", "08:02", "08:15"))), now, zone))
        // All the way on foot.
        assertEquals(emptyList<Ride>(), rides(way("08:15", leg(null, "08:02", null))))
    }

    @Test
    fun `works out the walk, and keeps the stops`() {
        assertEquals(5, Near.minutes(300f))
        assertEquals(1, Near.minutes(0f))
        assertNull(Near.minutes(5_000f))
        val all = listOf(near("Messeplatz", 4), near("Claraplatz", 7))
        assertEquals(all, Near.parse(Near.write(all)))
    }

    @Test
    fun `walking by the gym and working next door are no visits`() {
        val minute = 60_000L
        assertNull(Visit.of(0, 14 * minute))
        assertEquals(70L, Visit.of(0, 70 * minute)?.minutes)
        assertNull(Visit.of(0, 300 * minute))
    }
}

package cards.fruit.headrise

import java.time.Duration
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

    private val walk = Duration.ofMinutes(3)

    @Test
    fun `says the first that you still reach, with its delay`() {
        val all =
            rides(
                way("08:15", leg(journey("B", "30", "Bad Bahnhof"), "08:02", null)),
                way("08:20", leg(null, "08:00", null), leg(journey("T", "2", "Eglisee"), "08:02", "08:04"), leg(journey("S", "6", "Zell"), "08:12", null)),
                way("08:30", leg(journey("B", "30", "Bad Bahnhof"), "08:17", null)),
            )
        assertEquals(
            Words(
                "Tram 2 at 08:04, in 4 min",
                "From Basel SBB towards Eglisee. Then S6. You arrive at 08:20. After that: Bus 30 at 08:17.",
            ),
            say(all, now, walk, zone),
        )
    }

    @Test
    fun `says nothing when nothing can be reached`() {
        assertNull(say(rides(way("08:15", leg(journey("B", "30", "Bad Bahnhof"), "08:02", null))), now, walk, zone))
        // All the way on foot.
        assertEquals(emptyList<Ride>(), rides(way("08:15", leg(null, "08:02", null))))
    }

    @Test
    fun `walking by the gym and working next door are no visits`() {
        val minute = 60_000L
        assertNull(Visit.of(0, 14 * minute))
        assertEquals(70L, Visit.of(0, 70 * minute)?.minutes)
        assertNull(Visit.of(0, 300 * minute))
    }
}

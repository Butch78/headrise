package cards.fruit.headrise

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.concurrent.thread
import kotlin.math.ceil
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** A stop as the timetable knows it. Where it is may be unknown. */
data class Stop(val id: String, val name: String, val latitude: Double? = null, val longitude: Double? = null) {
    /** Without the town, such as Messeplatz. */
    val short
        get() = name.substringAfter(", ")

    fun write(): String = JSONObject().put("id", id).put("name", name).toString()

    companion object {
        fun parse(text: String) = JSONObject(text).run { Stop(getString("id"), getString("name")) }
    }
}

/** A stop that you can walk to from home, and the minutes that it takes. */
data class Near(val stop: Stop, val walk: Int) {
    companion object {
        fun write(all: List<Near>): String =
            JSONArray(all.map { JSONObject().put("id", it.stop.id).put("name", it.stop.name).put("walk", it.walk) }).toString()

        fun parse(text: String): List<Near> {
            val all = JSONArray(text)
            return (0 until all.length()).map { all.getJSONObject(it) }.map { Near(Stop.parse(it.toString()), it.getInt("walk")) }
        }

        /** Streets are seldom straight: a third longer than the bird flies, at 80 metres a minute. Null if that is no walk. */
        fun minutes(metres: Float): Int? = ceil(metres * 1.3 / 80).toInt().coerceAtLeast(1).takeIf { it <= 30 }
    }
}

/**
 * One way to get there. `line` is what you get on first, such as Bus 12. It leaves from there at `leaves`, and for that
 * you have to be at the stop that was asked about at `start`.
 */
data class Ride(
    val line: String,
    val from: String,
    val towards: String,
    val start: Instant,
    val leaves: Instant,
    val arrives: Instant,
    val then: List<String>,
)

/** The Swiss timetable with its delays, from transport.opendata.ch. It learns only the two stops. */
object Timetable {
    // Comes as +0100, and is written in its manual as +01:00.
    private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss[XXX][XX]")

    fun search(address: String, words: String): List<Stop> {
        val stations = read("$address/v1/locations?type=station&query=${coded(words)}").getJSONArray("stations")
        return (0 until stations.length())
            .map { stations.getJSONObject(it) }
            .filter { !it.isNull("id") && !it.isNull("name") }
            .map {
                // Here x is the latitude.
                val at = it.optJSONObject("coordinate")
                val (x, y) = (at?.optDouble("x") ?: Double.NaN) to (at?.optDouble("y") ?: Double.NaN)
                Stop(it.getString("id"), it.getString("name"), x.takeUnless(Double::isNaN), y.takeUnless(Double::isNaN))
            }
    }

    fun rides(address: String, from: Stop, to: Stop): List<Ride> =
        parse(read("$address/v1/connections?from=${coded(from.id)}&to=${coded(to.id)}&limit=6"))

    fun parse(answer: JSONObject): List<Ride> {
        val all = answer.getJSONArray("connections")
        return (0 until all.length()).mapNotNull { ride(all.getJSONObject(it)) }.sortedBy { it.leaves }
    }

    private fun ride(connection: JSONObject): Ride? {
        val sections = connection.getJSONArray("sections")
        // The others are on foot.
        val rides = (0 until sections.length()).map { sections.getJSONObject(it) }.filter { !it.isNull("journey") }
        val first = rides.firstOrNull() ?: return null
        val start = first.getJSONObject("departure")
        val leaves = time(start, "departure") ?: return null
        return Ride(
            line(first.getJSONObject("journey")),
            start.getJSONObject("station").getString("name"),
            first.getJSONObject("journey").optString("to"),
            // Earlier, if it begins on foot to another stop.
            if (sections.getJSONObject(0).isNull("journey")) time(connection.getJSONObject("from"), "departure") ?: leaves else leaves,
            leaves,
            time(connection.getJSONObject("to"), "arrival") ?: return null,
            rides.drop(1).map { line(it.getJSONObject("journey")) },
        )
    }

    /** When it will really be there, if that is known. */
    private fun time(at: JSONObject, what: String): Instant? {
        val real = at.optJSONObject("prognosis")?.takeIf { !it.isNull(what) }?.getString(what)
        val planned = if (at.isNull(what)) null else at.getString(what)
        return (real ?: planned)?.let { OffsetDateTime.parse(it, TIME).toInstant() }
    }

    private fun line(journey: JSONObject): String {
        val kind = if (journey.isNull("category")) "" else journey.getString("category")
        val number = if (journey.isNull("number")) "" else journey.getString("number")
        return when (kind) {
            "B", "BUS", "NFB" -> "Bus $number"
            "T", "NFT" -> "Tram $number"
            "S" -> "S$number"
            else -> "$kind $number"
        }.trim().ifEmpty { "Connection" }
    }

    private fun coded(words: String) = URLEncoder.encode(words, "UTF-8")

    private fun read(address: String): JSONObject {
        val http = URL(address).openConnection() as HttpURLConnection
        try {
            http.connectTimeout = 8_000
            http.readTimeout = 8_000
            if (http.responseCode != 200) throw IOException("The timetable answered ${http.responseCode}")
            return JSONObject(http.inputStream.use { it.readBytes().decodeToString() })
        } catch (error: JSONException) {
            throw IOException("The timetable answered something else", error)
        } finally {
            http.disconnect()
        }
    }
}

/** What the notification says: a line, and more about it. */
data class Words(val title: String, val text: String)

/**
 * Which stop to walk to: the one that gets you there first, of all that you still reach on foot. Of two that arrive
 * together it is the one that you can leave later for. Then the next best.
 */
fun say(ways: Map<Near, List<Ride>>, now: Instant, zone: ZoneId): Words? {
    fun clock(at: Instant) = at.atZone(zone).format(DateTimeFormatter.ofPattern("HH:mm"))
    val reached =
        ways
            .flatMap { (near, rides) -> rides.map { near to it } }
            .map { (near, ride) -> Triple(near, ride, ride.start - Duration.ofMinutes(near.walk.toLong())) }
            .filter { (_, _, go) -> go >= now }
            .sortedWith(compareBy<Triple<Near, Ride, Instant>> { it.second.arrives }.thenByDescending { it.third })
    val (near, ride, go) = reached.firstOrNull() ?: return null
    val wait = Duration.between(now, go).toMinutes()
    val change = if (ride.then.isEmpty()) "" else " Then ${ride.then.joinToString(", ")}."
    val next =
        reached
            .firstOrNull { it.second.arrives > ride.arrives }
            ?.let { (other, later, _) ->
                "\nOr ${other.stop.short}: ${later.line} at ${clock(later.leaves)}, there at ${clock(later.arrives)}."
            }
            .orEmpty()
    return Words(
        "${near.stop.short}: ${ride.line} at ${clock(ride.leaves)}",
        "${if (wait < 1) "Go now" else "Go in $wait min"}, ${near.walk} min on foot. Towards ${ride.towards}.$change There at ${clock(ride.arrives)}.$next",
    )
}

object Bus {
    const val CHANNEL = "bus"
    private const val TAG = "bus"

    fun makeChannel(context: Context) {
        context
            .getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Bus when you leave home", NotificationManager.IMPORTANCE_HIGH))
    }

    /** Looks up the next ones and shows them. Not for the main thread. `tries` is for when the connection just changed. */
    fun show(context: Context, tries: Int = 1) {
        val store = Store(context)
        val (stops, to) = store.stops.ifEmpty { return } to (store.to ?: return)
        var words: Words? = null
        for (attempt in 1..tries) {
            try {
                // One that does not answer must not hide the other.
                val answers = stops.map { near -> near to runCatching { Timetable.rides(store.timetable, near.stop, to) } }
                if (answers.all { it.second.isFailure }) throw answers.first().second.exceptionOrNull()!!
                words = say(answers.associate { (near, rides) -> near to rides.getOrDefault(emptyList()) }, Instant.now(), ZoneId.systemDefault())
                    ?: Words("Nothing leaves soon", "No connection to ${to.name} was found. Tap to look again.")
                break
            } catch (error: Exception) {
                // No names of stops here: only what went wrong.
                Log.w("Headrise", "No timetable: ${error.javaClass.simpleName}")
                if (attempt < tries) Thread.sleep(6_000)
            }
        }
        post(context, words ?: Words("No bus times", "The timetable could not be reached. Tap to look again."))
    }

    private fun post(context: Context, words: Words) {
        val again =
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, BusReceiver::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        context
            .getSystemService(NotificationManager::class.java)
            .notify(
                TAG,
                0,
                Notification.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.badge)
                    .setContentTitle(words.title)
                    .setContentText(words.text)
                    .setStyle(Notification.BigTextStyle().bigText(words.text))
                    .setContentIntent(again)
                    .addAction(Notification.Action.Builder(null, "Look again", again).build())
                    // Where you live is nobody else's business.
                    .setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setShowWhen(true)
                    .setTimeoutAfter(Duration.ofMinutes(30).toMillis())
                    .build(),
            )
    }
}

/** A tap on the notification looks again. */
class BusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val result = goAsync()
        thread {
            try {
                Bus.show(context.applicationContext)
            } finally {
                result.finish()
            }
        }
    }
}

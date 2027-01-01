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
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.concurrent.thread
import org.json.JSONException
import org.json.JSONObject

/** A stop as the timetable knows it. */
data class Stop(val id: String, val name: String) {
    fun write(): String = JSONObject().put("id", id).put("name", name).toString()

    companion object {
        fun parse(text: String) = JSONObject(text).run { Stop(getString("id"), getString("name")) }
    }
}

/** One way to get there. `line` is what you get on first, such as Bus 12. */
data class Ride(val line: String, val from: String, val towards: String, val leaves: Instant, val arrives: Instant, val then: List<String>)

/** The Swiss timetable with its delays, from transport.opendata.ch. It learns only the two stops. */
object Timetable {
    // Comes as +0100, and is written in its manual as +01:00.
    private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss[XXX][XX]")

    fun search(address: String, words: String): List<Stop> {
        val stations = read("$address/v1/locations?type=station&query=${coded(words)}").getJSONArray("stations")
        return (0 until stations.length())
            .map { stations.getJSONObject(it) }
            .filter { !it.isNull("id") && !it.isNull("name") }
            .map { Stop(it.getString("id"), it.getString("name")) }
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
        return Ride(
            line(first.getJSONObject("journey")),
            start.getJSONObject("station").getString("name"),
            first.getJSONObject("journey").optString("to"),
            time(start, "departure") ?: return null,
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

/** The next one that you still reach on foot, and the one after it. */
fun say(rides: List<Ride>, now: Instant, walk: Duration, zone: ZoneId): Words? {
    fun clock(at: Instant) = LocalTime.ofInstant(at, zone).format(DateTimeFormatter.ofPattern("HH:mm"))
    val reached = rides.filter { it.leaves >= now + walk }
    val ride = reached.firstOrNull() ?: return null
    val change = if (ride.then.isEmpty()) "" else " Then ${ride.then.joinToString(", ")}."
    val next = reached.getOrNull(1)?.let { " After that: ${it.line} at ${clock(it.leaves)}." }.orEmpty()
    return Words(
        "${ride.line} at ${clock(ride.leaves)}, in ${Duration.between(now, ride.leaves).toMinutes()} min",
        "From ${ride.from} towards ${ride.towards}.$change You arrive at ${clock(ride.arrives)}.$next",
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
        val (from, to) = (store.from ?: return) to (store.to ?: return)
        var words: Words? = null
        for (attempt in 1..tries) {
            try {
                val rides = Timetable.rides(store.timetable, from, to)
                words = say(rides, Instant.now(), Duration.ofMinutes(store.walk.toLong()), ZoneId.systemDefault())
                    ?: Words("Nothing leaves soon", "No connection was found from ${from.name} to ${to.name}. Tap to look again.")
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

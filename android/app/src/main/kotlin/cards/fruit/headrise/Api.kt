package cards.fruit.headrise

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/** The day as the widget shows it. */
data class Today(
    val day: String,
    val protein: Int,
    val proteinGoal: Int,
    val kcal: Int,
    val kcalGoal: Int,
    val water: Int,
    val waterGoal: Int,
) {
    fun write(): String =
        JSONObject()
            .put("day", day)
            .put("protein", protein)
            .put("proteinGoal", proteinGoal)
            .put("kcal", kcal)
            .put("kcalGoal", kcalGoal)
            .put("water", water)
            .put("waterGoal", waterGoal)
            .toString()

    companion object {
        fun parse(text: String, day: String? = null): Today =
            JSONObject(text).run {
                Today(
                    day ?: getString("day"),
                    getInt("protein"),
                    getInt("proteinGoal"),
                    getInt("kcal"),
                    getInt("kcalGoal"),
                    getInt("water"),
                    getInt("waterGoal"),
                )
            }
    }
}

/** Null is what this app was not allowed to look at. */
data class PhoneDay(
    val day: LocalDate,
    val screen: Int?,
    val steps: Int?,
    val sleep: Int?,
    val apps: Map<String, Int>,
) {
    val empty
        get() = screen == null && steps == null && sleep == null
}

/** The server no longer knows the key. You have to connect again. */
class NotConnected : IOException("Not connected")

/** What the server will refuse each time, so there is no point in trying again. */
class Refused(status: Int) : IOException("The server answered $status")

/** How this app talks to sync/src/phone.ts. */
class Api(private val store: Store) {
    fun pair(code: String, verifier: String): String {
        val answer = send("/from-phone/pair", JSONObject().put("code", code).put("verifier", verifier), null)
        return JSONObject(answer).getString("key")
    }

    fun today(day: LocalDate): Today = Today.parse(send("/from-phone/today?day=$day", null, key()), day.toString())

    fun drink(id: String, day: String, ml: Int): Today =
        Today.parse(send("/from-phone/water", JSONObject().put("id", id).put("day", day).put("ml", ml), key()), day)

    fun sendDays(days: List<PhoneDay>) {
        send("/from-phone/days", JSONObject().put("days", JSONArray(days.map(::write))), key())
    }

    fun visit(id: String, visit: Visit) {
        send("/from-phone/visit", JSONObject().put("id", id).put("arrived", visit.arrived).put("left", visit.left), key())
    }

    private fun write(day: PhoneDay): JSONObject =
        JSONObject()
            .put("day", day.day.toString())
            .put("screen", day.screen ?: JSONObject.NULL)
            .put("steps", day.steps ?: JSONObject.NULL)
            .put("sleep", day.sleep ?: JSONObject.NULL)
            .put("apps", JSONArray(day.apps.map { (app, minutes) -> JSONObject().put("app", app).put("minutes", minutes) }))

    private fun key() = store.key ?: throw NotConnected()

    private fun send(path: String, body: JSONObject?, key: String?): String {
        val http = URL(store.address + path).openConnection() as HttpURLConnection
        try {
            http.connectTimeout = 15_000
            http.readTimeout = 15_000
            http.instanceFollowRedirects = false
            if (key != null) http.setRequestProperty("Authorization", "Bearer $key")
            if (body != null) {
                http.requestMethod = "POST"
                http.doOutput = true
                http.setRequestProperty("Content-Type", "application/json")
                http.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = http.responseCode
            if (status == 401) {
                // Another key may have come in the meantime, and that one stays.
                if (store.key == key) store.key = null
                throw NotConnected()
            }
            if (status in 400..499 && status != 408 && status != 429) throw Refused(status)
            if (status !in 200..299) throw IOException("The server answered $status")
            return http.inputStream.use { it.readBytes().decodeToString() }
        } finally {
            http.disconnect()
        }
    }

    companion object {
        fun newId() = UUID.randomUUID().toString().replace("-", "")
    }
}

package cards.fruit.headrise

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.security.MessageDigest
import java.security.SecureRandom

/** What this app remembers. Only it can read this, and Android's backups leave it out. */
class Store(context: Context) {
    private val kept = context.getSharedPreferences("headrise", Context.MODE_PRIVATE)

    fun listen(to: SharedPreferences.OnSharedPreferenceChangeListener) = kept.registerOnSharedPreferenceChangeListener(to)

    fun unlisten(to: SharedPreferences.OnSharedPreferenceChangeListener) =
        kept.unregisterOnSharedPreferenceChangeListener(to)

    /** Opens only what sync/src/phone.ts has. Null until you connect. */
    var key: String?
        get() = kept.getString("key", null)
        set(value) = kept.edit { putString("key", value) }

    /** Waits for the code that belongs to it. */
    var verifier: String?
        get() = kept.getString("verifier", null)
        set(value) = kept.edit(commit = true) { putString("verifier", value) }

    /** Whether you saw the setup, which opens by itself only the first time. */
    var seen: Boolean
        get() = kept.getBoolean("seen", false)
        set(value) = kept.edit { putBoolean("seen", value) }

    /** When the days last arrived, in milliseconds. */
    var sent: Long
        get() = kept.getLong("sent", 0)
        set(value) = kept.edit { putLong("sent", value) }

    /** What the widget shows, and for which day. */
    var today: Today?
        get() = kept.getString("today", null)?.let { runCatching { Today.parse(it) }.getOrNull() }
        set(value) = kept.edit(commit = true) { putString("today", value?.write()) }

    /** Only the tests change it. */
    var address: String
        get() = kept.getString("address", null) ?: ADDRESS
        set(value) = kept.edit(commit = true) { putString("address", value) }

    /** How the last look for a new version went, in words. */
    var update: String?
        get() = kept.getString("update", null)
        set(value) = kept.edit(commit = true) { putString("update", value) }

    /** Where new versions are. Only the tests change it. */
    var releases: String
        get() = kept.getString("releases", null) ?: RELEASES
        set(value) = kept.edit(commit = true) { putString("releases", value) }

    /** The name of your Wi-Fi, the stops and the gyms stay on this phone. */
    var home: String?
        get() = kept.getString("home", null)
        set(value) = kept.edit(commit = true) { putString("home", value) }

    /** The stops that you can walk to from home. The first version knew only one. */
    var stops: List<Near>
        get() =
            kept.getString("stops", null)?.let(Near::parse)
                ?: listOfNotNull(kept.getString("from", null)?.let { Near(Stop.parse(it), kept.getInt("walk", 3)) })
        set(value) = kept.edit(commit = true) { putString("stops", Near.write(value)) }

    var to: Stop?
        get() = kept.getString("to", null)?.let(Stop::parse)
        set(value) = kept.edit(commit = true) { putString("to", value?.write()) }

    /** When you last left home, in milliseconds. */
    var lastBus: Long
        get() = kept.getLong("last bus", 0)
        set(value) = kept.edit(commit = true) { putLong("last bus", value) }

    var gyms: List<Gym>
        get() = kept.getString("gyms", null)?.let(Gym::parse).orEmpty()
        set(value) = kept.edit(commit = true) { putString("gyms", Gym.write(value)) }

    /** Since when you are at a gym, or 0. */
    var arrived: Long
        get() = kept.getLong("arrived", 0)
        set(value) = kept.edit(commit = true) { putLong("arrived", value) }

    /** Whether Android will say when you come to a gym. */
    var watched: Boolean
        get() = kept.getBoolean("watched", true)
        set(value) = kept.edit { putBoolean("watched", value) }

    /** Only the tests change it. */
    var timetable: String
        get() = kept.getString("timetable", null) ?: TIMETABLE
        set(value) = kept.edit(commit = true) { putString("timetable", value) }

    companion object {
        const val TIMETABLE = "https://transport.opendata.ch"
        const val ADDRESS = "https://headrise.fruit.cards"
        const val RELEASES = "https://github.com/Butch78/headrise/releases/latest/download"

        fun newVerifier() = ByteArray(32).also { SecureRandom().nextBytes(it) }.hex()

        /** What the page learns. Nobody can work out the verifier from it. */
        fun challenge(verifier: String) = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()).hex()

        private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }
    }
}

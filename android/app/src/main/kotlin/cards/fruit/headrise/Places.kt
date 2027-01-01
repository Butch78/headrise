package cards.fruit.headrise

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import java.time.Duration
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject

/** A gym that you gave the address of. It stays on this phone: the server only learns when you were at one. */
data class Gym(val id: String, val name: String, val latitude: Double, val longitude: Double) {
    private fun write(): JSONObject =
        JSONObject().put("id", id).put("name", name).put("latitude", latitude).put("longitude", longitude)

    companion object {
        fun write(gyms: List<Gym>): String = JSONArray(gyms.map { it.write() }).toString()

        fun parse(text: String): List<Gym> {
            val all = JSONArray(text)
            return (0 until all.length()).map { all.getJSONObject(it) }.map {
                Gym(it.getString("id"), it.getString("name"), it.getDouble("latitude"), it.getDouble("longitude"))
            }
        }
    }
}

/** From when to when you were at a gym, in milliseconds. */
data class Visit(val arrived: Long, val left: Long) {
    val minutes
        get() = Duration.ofMillis(left - arrived).toMinutes()

    companion object {
        /** Shorter is walking by, and longer is working next door. */
        fun of(arrived: Long, left: Long): Visit? = Visit(arrived, left).takeIf { it.minutes in 15..240 }
    }
}

object Places {
    private const val NEAR = 100f
    /** You are there once you stayed this long. */
    val STAY: Duration = Duration.ofMinutes(5)

    fun allowed(context: Context) =
        context.may(Manifest.permission.ACCESS_FINE_LOCATION) && context.may(Manifest.permission.ACCESS_BACKGROUND_LOCATION)

    /** Where the phone is, or null if that takes too long. */
    @SuppressLint("MissingPermission")
    suspend fun now(context: Context): Location? =
        withTimeoutOrNull(8_000) {
            suspendCancellableCoroutine { waiting ->
                LocationServices.getFusedLocationProviderClient(context)
                    .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                    .addOnCompleteListener { if (waiting.isActive) waiting.resume(if (it.isSuccessful) it.result else null) }
            }
        }

    /** Asks Android to tell when you come and go. It forgets that when the phone starts anew. */
    @SuppressLint("MissingPermission")
    fun look(context: Context) {
        val store = Store(context)
        val client = LocationServices.getGeofencingClient(context)
        val tell = told(context)
        val gyms = store.gyms
        store.watched = gyms.isEmpty()
        if (gyms.isEmpty() || !allowed(context)) {
            client.removeGeofences(tell)
            return
        }
        val request =
            GeofencingRequest.Builder()
                .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_DWELL)
                .addGeofences(
                    gyms.map {
                        Geofence.Builder()
                            .setRequestId(it.id)
                            .setCircularRegion(it.latitude, it.longitude, NEAR)
                            .setExpirationDuration(Geofence.NEVER_EXPIRE)
                            .setLoiteringDelay(STAY.toMillis().toInt())
                            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_DWELL or Geofence.GEOFENCE_TRANSITION_EXIT)
                            .build()
                    }
                )
                .build()
        client.removeGeofences(tell).addOnCompleteListener {
            client
                .addGeofences(request, tell)
                .addOnSuccessListener { store.watched = true }
                .addOnFailureListener { Log.w("Headrise", "Gyms are not watched: ${it.message}") }
        }
    }

    private fun told(context: Context): PendingIntent {
        // Android adds to it what happened, so it has to be one that can change.
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(context, 0, Intent(context, PlaceReceiver::class.java), flags)
    }

    fun came(context: Context, at: Long) {
        val store = Store(context)
        // Said again after the phone started anew, it is still the same visit.
        if (store.arrived == 0L || Visit.of(store.arrived, at) == null) store.arrived = at - STAY.toMillis()
    }

    fun went(context: Context, at: Long) {
        val store = Store(context)
        val arrived = store.arrived
        store.arrived = 0
        val visit = if (arrived == 0L) null else Visit.of(arrived, at)
        if (visit == null || store.key == null) return
        VisitWorker.send(context, visit)
        val open =
            PendingIntent.getActivity(
                context,
                1,
                Intent(Intent.ACTION_VIEW, Uri.parse("${Store.ADDRESS}/training"), context, OpenActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE,
            )
        context
            .getSystemService(NotificationManager::class.java)
            .notify(
                "gym",
                0,
                Notification.Builder(context, Reminders.CHANNEL)
                    .setSmallIcon(R.drawable.badge)
                    .setContentTitle("${visit.minutes} minutes at the gym")
                    .setContentText("Tap to note your session.")
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build(),
            )
    }
}

class PlaceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val event = GeofencingEvent.fromIntent(intent) ?: return
        if (event.hasError()) {
            // Such as when you switch location off. SendWorker asks again.
            Store(context).watched = false
            return
        }
        when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_DWELL -> Places.came(context, System.currentTimeMillis())
            Geofence.GEOFENCE_TRANSITION_EXIT -> Places.went(context, System.currentTimeMillis())
        }
    }
}

/** Sends one visit. Sent twice, it still counts once. */
class VisitWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            attempt {
                Api(Store(applicationContext))
                    .visit(inputData.getString("id")!!, Visit(inputData.getLong("arrived", 0), inputData.getLong("left", 0)))
            }
        }

    companion object {
        fun send(context: Context, visit: Visit) {
            WorkManager.getInstance(context)
                .enqueueUniqueWork(
                    "visits",
                    ExistingWorkPolicy.APPEND_OR_REPLACE,
                    OneTimeWorkRequestBuilder<VisitWorker>()
                        .setInputData(workDataOf("id" to Api.newId(), "arrived" to visit.arrived, "left" to visit.left))
                        .setConstraints(online)
                        .build(),
                )
        }
    }
}

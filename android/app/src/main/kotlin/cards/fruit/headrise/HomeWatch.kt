package cards.fruit.headrise

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** Android gives a name only to who may know where you are. */
object Wifi {
    private fun clean(name: String?) = name?.removeSurrounding("\"")?.takeIf { it.isNotEmpty() && it != WifiManager.UNKNOWN_SSID }

    @Suppress("DEPRECATION")
    fun now(context: Context): String? =
        clean(context.applicationContext.getSystemService(WifiManager::class.java).connectionInfo?.ssid)

    fun of(capabilities: NetworkCapabilities): String? = clean((capabilities.transportInfo as? WifiInfo)?.ssid)
}

/**
 * Waits for you to leave your Wi-Fi at home. Android tells this only to an app that is running, so this stays, with a
 * quiet notification of its own. It does nothing in between.
 */
class HomeWatch : Service() {
    private val later = Executors.newSingleThreadScheduledExecutor()
    private val networks by lazy { getSystemService(ConnectivityManager::class.java) }
    /** The Wi-Fi that the phone is on, and the same once it is known to be the one at home. */
    private var current: Network? = null
    private var home: Network? = null
    private var leaving: ScheduledFuture<*>? = null
    private var callback: ConnectivityManager.NetworkCallback? = null

    /** The same news by two other ways, because now and then the first one does not come. */
    private val other =
        object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = look("another network")

            override fun onLost(network: Network) = look("no network")
        }
    private val told =
        object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = look("the Wi-Fi changed")
        }

    override fun onCreate() {
        super.onCreate()
        networks.registerDefaultNetworkCallback(other)
        val changes = IntentFilter(WifiManager.NETWORK_STATE_CHANGED_ACTION).apply { addAction(WifiManager.WIFI_STATE_CHANGED_ACTION) }
        // Only the system sends these, and an app that is not exported to others still hears the system.
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(told, changes, RECEIVER_NOT_EXPORTED) else registerReceiver(told, changes)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID, notice(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(ID, notice())
        if (!wanted(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        // Once more each time, because the permission may have come since, or another Wi-Fi.
        listen()
        return START_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun listen() {
        callback?.let(networks::unregisterNetworkCallback)
        val heard = if (Build.VERSION.SDK_INT >= 31) Heard(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO) else Heard()
        callback = heard
        networks.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), heard)
        // It may have gone just while nobody listened.
        look("listening anew")
    }

    private inner class Heard : ConnectivityManager.NetworkCallback {
        constructor() : super()

        @androidx.annotation.RequiresApi(31)
        constructor(flags: Int) : super(flags)

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            val name = Wifi.of(capabilities)
            runCatching {
                later.execute {
                    current = network
                    recognise(network, name, 0)
                }
            }
        }

        override fun onLost(network: Network) = look("the Wi-Fi is lost")
    }

    /** Whether the Wi-Fi at home is still there. Each way of hearing that something changed ends here. */
    private fun look(why: String) {
        // The phone may sleep in your pocket before this is through.
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "headrise:bus")
        awake.acquire(TimeUnit.SECONDS.toMillis(10))
        // After the service ended, there is nothing left to do.
        runCatching {
            later.execute { gone(why) }
            // The news can come a moment before it is so.
            later.schedule({ gone("$why, a moment ago") }, 5, TimeUnit.SECONDS)
        }
    }

    private fun gone(why: String) {
        val was = home ?: return
        if (networks.getNetworkCapabilities(was)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true) return
        Log.i("Headrise", "Left the Wi-Fi at home: $why")
        home = null
        if (current == was) current = null
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "headrise:bus")
        awake.acquire(TimeUnit.SECONDS.toMillis(90))
        leaving?.cancel(false)
        // It may only be out of reach for a moment.
        leaving = later.schedule({ left(awake) }, WAIT, TimeUnit.SECONDS)
    }

    /** Android sometimes leaves the name out at first, and may say nothing more until you leave. So this asks again. */
    private fun recognise(network: Network, told: String?, tries: Int) {
        if (network != current) return
        val name = told ?: Wifi.now(this)
        if (name == null) {
            Log.i("Headrise", "A Wi-Fi without a name, asked $tries times")
            if (network != home && tries < 10) later.schedule({ recognise(network, null, tries + 1) }, 2L shl tries, TimeUnit.SECONDS)
        } else if (name == Store(this).home) {
            if (network != home) Log.i("Headrise", "On the Wi-Fi at home")
            home = network
            leaving?.cancel(false)
            leaving = null
        } else if (network == home) {
            home = null
        }
    }

    private fun left(awake: PowerManager.WakeLock) {
        try {
            val store = Store(this)
            val now = System.currentTimeMillis()
            // Taking out the rubbish should not tell you twice.
            if (now - store.lastBus in 0 until PAUSE) return
            store.lastBus = now
            Bus.show(this, tries = 4)
        } catch (error: Exception) {
            Log.w("Headrise", "No bus: ${error.javaClass.simpleName}")
        } finally {
            if (awake.isHeld) awake.release()
        }
    }

    override fun onDestroy() {
        callback?.let(networks::unregisterNetworkCallback)
        networks.unregisterNetworkCallback(other)
        unregisterReceiver(told)
        later.shutdownNow()
        super.onDestroy()
    }

    private fun notice(): Notification {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(
                NotificationChannel(CHANNEL, "Watching for when you leave", NotificationManager.IMPORTANCE_MIN)
            )
        val open = PendingIntent.getActivity(this, 0, Intent(this, SetupActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.badge)
            .setContentTitle("Waiting for you to leave home")
            .setContentText("Then it shows your next bus. You can swipe this away.")
            .setContentIntent(open)
            .build()
    }

    companion object {
        private const val CHANNEL = "watching"
        private const val ID = 7
        private const val WAIT = 15L
        private const val PAUSE = 10 * 60_000L

        fun wanted(context: Context): Boolean {
            val store = Store(context)
            return store.home != null && store.stops.isNotEmpty() && store.to != null && Places.allowed(context)
        }

        /** Begins, begins again with other settings, or ends. */
        fun look(context: Context) {
            val intent = Intent(context, HomeWatch::class.java)
            if (!wanted(context)) {
                context.stopService(intent)
                return
            }
            // Android allows it after a start, after an update and while you look, and not otherwise.
            runCatching { context.startForegroundService(intent) }
                .onFailure { Log.w("Headrise", "Not watching: ${it.javaClass.simpleName}") }
        }
    }
}

/** The phone started, or this app is a new version. */
class StartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        HomeWatch.look(context)
        Places.look(context)
    }
}

fun Context.may(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

/** For both the name of your Wi-Fi and the gym. */
val LOCATION = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

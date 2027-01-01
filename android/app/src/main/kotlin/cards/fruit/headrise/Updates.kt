package cards.fruit.headrise

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.time.Duration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Looks for a newer release on GitHub and installs it. Android takes it only with the same signature, and never an
 * older one. Since Android 12 an app may update itself without asking. Before, or if Android wants to ask all the
 * same, a notification leads to its question.
 */
class UpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            val store = Store(applicationContext)
            try {
                val release = JSONObject(read("${store.releases}/headrise.json").decodeToString())
                val mine = applicationContext.packageManager.getPackageInfo(applicationContext.packageName, 0).longVersionCode
                if (release.getLong("code") <= mine) {
                    store.update = "This is the newest version."
                } else if (!applicationContext.packageManager.canRequestPackageInstalls()) {
                    store.update = "There is a new version. Allow installing first."
                } else {
                    store.update = "Installing ${release.getString("name")}…"
                    val file = File(applicationContext.cacheDir, "update.apk")
                    fetch("${store.releases}/headrise.apk", file)
                    if (digest(file) != release.getString("sha256")) throw IOException("The file is not whole")
                    install(file)
                }
                Result.success()
            } catch (error: IOException) {
                Log.w("Headrise", "No update: ${error.message}")
                store.update = "Could not look for a new version."
                // The next look comes by itself. After a tap you see what happened.
                Result.success()
            }
        }

    private fun install(file: File) {
        val installer = applicationContext.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(applicationContext.packageName)
        params.setSize(file.length())
        if (Build.VERSION.SDK_INT >= 31) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("headrise.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            file.delete()
            // Android adds to it how it went, so it has to be one that can change.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val said = Intent(applicationContext, UpdateReceiver::class.java)
            session.commit(PendingIntent.getBroadcast(applicationContext, id, said, flags).intentSender)
        }
    }

    private fun read(address: String) = open(address) { it.readBytes() }

    private fun fetch(address: String, file: File) = open(address) { from -> file.outputStream().use { from.copyTo(it) } }

    private fun <A> open(address: String, use: (java.io.InputStream) -> A): A {
        val http = URL(address).openConnection() as HttpURLConnection
        try {
            http.connectTimeout = 15_000
            http.readTimeout = 30_000
            if (http.responseCode != 200) throw IOException("GitHub answered ${http.responseCode}")
            return http.inputStream.use(use)
        } finally {
            http.disconnect()
        }
    }

    private fun digest(file: File): String {
        val sha = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { from ->
            val part = ByteArray(65_536)
            while (true) {
                val n = from.read(part)
                if (n < 0) break
                sha.update(part, 0, n)
            }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }

    companion object {
        /** While the phone lies still, because an update closes the app for a moment. */
        fun whileIdle(context: Context) {
            val constraints =
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresDeviceIdle(true).build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(
                    "updates",
                    ExistingPeriodicWorkPolicy.KEEP,
                    PeriodicWorkRequestBuilder<UpdateWorker>(Duration.ofHours(6)).setConstraints(constraints).build(),
                )
        }

        fun now(context: Context) {
            val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            WorkManager.getInstance(context)
                .enqueueUniqueWork(
                    "update now",
                    ExistingWorkPolicy.REPLACE,
                    OneTimeWorkRequestBuilder<UpdateWorker>().setConstraints(constraints).build(),
                )
        }
    }
}

/** Hears how the installation went. After one that worked, the new version hears that it took over. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            Store(context).update = null
            context.getSystemService(NotificationManager::class.java).cancel("update", 0)
            TodayWidget.show(context)
            return
        }
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_SUCCESS -> {}
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                Log.i("Headrise", "Android wants to ask before it updates")
                @Suppress("DEPRECATION") val ask = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                val tap =
                    PendingIntent.getActivity(
                        context,
                        0,
                        ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    )
                Store(context).update = "A new version is ready. Tap its notification to install it."
                context
                    .getSystemService(NotificationManager::class.java)
                    .notify(
                        "update",
                        0,
                        Notification.Builder(context, Reminders.CHANNEL)
                            .setSmallIcon(R.drawable.badge)
                            .setContentTitle("A new Headrise is ready")
                            .setContentText("Tap to install it.")
                            .setContentIntent(tap)
                            .setAutoCancel(true)
                            .build(),
                    )
            }
            else -> {
                Log.w("Headrise", "Not updated: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                Store(context).update = "Android did not take the new version (code $status)."
            }
        }
    }
}

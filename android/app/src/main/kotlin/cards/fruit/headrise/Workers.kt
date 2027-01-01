package cards.fruit.headrise

import android.content.Context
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
import androidx.work.workDataOf
import java.io.IOException
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

/** Sends the last days whole each time, so nothing has to keep track of what went. */
class SendWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            val store = Store(applicationContext)
            val api = Api(store)
            val day = LocalDate.now()
            val result = attempt {
                val days = collect().filterNot { it.empty }
                if (days.isNotEmpty()) api.sendDays(days)
                store.sent = System.currentTimeMillis()
                store.today = api.today(day)
            }
            TodayWidget.show(applicationContext)
            if (!store.watched) Places.look(applicationContext)
            result
        }

    private suspend fun collect(): List<PhoneDay> {
        val zone = ZoneId.systemDefault()
        val days = (0L until DAYS).map { LocalDate.now(zone).minusDays(it) }
        val screen = ScreenTime(applicationContext).read(days, zone, System.currentTimeMillis())
        val health = Health(applicationContext)
        val allowed = health.allowed()
        return days.map { day ->
            PhoneDay(
                day,
                screen[day]?.first,
                if (Health.STEPS in allowed) known { health.steps(day, zone) } else null,
                if (Health.SLEEP in allowed) known { health.sleep(day, zone) } else null,
                screen[day]?.second.orEmpty(),
            )
        }
    }

    /** Health Connect may refuse, such as in the background. The rest still goes. */
    private suspend fun <A> known(read: suspend () -> A?): A? =
        try {
            read()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            Log.w("Headrise", "Health Connect did not answer: ${error.javaClass.simpleName}")
            null
        }

    companion object {
        private const val DAYS = 7L

        fun everyHour(context: Context) {
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(
                    "every hour",
                    ExistingPeriodicWorkPolicy.KEEP,
                    PeriodicWorkRequestBuilder<SendWorker>(Duration.ofHours(1)).setConstraints(online).build(),
                )
        }

        /** Later is for after you noted something on the pages, which this app cannot see. */
        fun soon(context: Context, later: Duration = Duration.ZERO) {
            WorkManager.getInstance(context)
                .enqueueUniqueWork(
                    "soon ${later.toMinutes()}",
                    ExistingWorkPolicy.REPLACE,
                    OneTimeWorkRequestBuilder<SendWorker>().setConstraints(online).setInitialDelay(later).build(),
                )
        }

        fun stop(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork("every hour")
        }
    }
}

/** Notes one drink. Without a connection it waits for one, and sent twice it still counts once. */
class DrinkWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            val store = Store(applicationContext)
            val (id, day) = inputData.getString("id")!! to inputData.getString("day")!!
            val result = attempt {
                val now = Api(store).drink(id, day, inputData.getInt("ml", 0))
                if (day == LocalDate.now().toString()) store.today = now
            }
            TodayWidget.show(applicationContext)
            result
        }

    companion object {
        fun note(context: Context, ml: Int) {
            val store = Store(context)
            val day = LocalDate.now().toString()
            // Shown at once. What the server answers takes its place.
            store.today = store.today?.takeIf { it.day == day }?.let { it.copy(water = it.water + ml) } ?: store.today
            WorkManager.getInstance(context)
                .enqueueUniqueWork(
                    "drinks",
                    ExistingWorkPolicy.APPEND_OR_REPLACE,
                    OneTimeWorkRequestBuilder<DrinkWorker>()
                        .setInputData(workDataOf("id" to Api.newId(), "day" to day, "ml" to ml))
                        .setConstraints(online)
                        .build(),
                )
        }
    }
}

internal inline fun attempt(work: () -> Unit): androidx.work.ListenableWorker.Result =
    try {
        work()
        androidx.work.ListenableWorker.Result.success()
    } catch (error: NotConnected) {
        // Said on the widget and in the setup. Trying again would not help.
        androidx.work.ListenableWorker.Result.success()
    } catch (error: Refused) {
        Log.w("Headrise", error.message.orEmpty())
        androidx.work.ListenableWorker.Result.success()
    } catch (error: IOException) {
        androidx.work.ListenableWorker.Result.retry()
    }

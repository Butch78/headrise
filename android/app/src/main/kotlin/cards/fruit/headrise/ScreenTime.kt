package cards.fruit.headrise

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Process
import java.time.LocalDate
import java.time.ZoneId

/** Reads from Android which apps you had open. Only names and minutes leave this class. */
class ScreenTime(private val context: Context) {
    fun allowed(): Boolean {
        val ops = context.getSystemService(AppOpsManager::class.java)
        @Suppress("DEPRECATION")
        val mode = ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        return mode == AppOpsManager.MODE_ALLOWED ||
            (mode == AppOpsManager.MODE_DEFAULT &&
                context.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) ==
                    PackageManager.PERMISSION_GRANTED)
    }

    /** Minutes in total and by app, for the days that Android still remembers whole. */
    fun read(days: List<LocalDate>, zone: ZoneId, now: Long): Map<LocalDate, Pair<Int, Map<String, Int>>> {
        if (!allowed()) return emptyMap()
        val spans = days.map { Span(start(it, zone), start(it.plusDays(1), zone)) }
        // An hour more, for what was open at midnight.
        val events = events(spans.minOf { it.from } - 3_600_000, now)
        val earliest = events.firstOrNull()?.at ?: return emptyMap()
        val today = spans.maxOf { it.from }
        return spent(events, spans, now, home())
            .mapIndexedNotNull { n, spent ->
                // Of a day that Android half forgot, the first count is better than this one.
                if (spans[n].from < earliest && spans[n].from != today) return@mapIndexedNotNull null
                val named = mutableMapOf<String, Int>()
                spent.apps
                    .mapValues { minutes(it.value) }
                    .filter { it.value > 0 }
                    .forEach { (app, time) -> named.merge(name(app), time, Int::plus) }
                days[n] to (minutes(spent.total) to named)
            }
            .toMap()
    }

    private fun events(from: Long, until: Long): List<Event> {
        val found = context.getSystemService(UsageStatsManager::class.java).queryEvents(from, until) ?: return emptyList()
        val events = mutableListOf<Event>()
        val one = UsageEvents.Event()
        while (found.getNextEvent(one)) {
            val kind =
                when (one.eventType) {
                    UsageEvents.Event.ACTIVITY_RESUMED -> Event.Kind.SHOWN
                    UsageEvents.Event.ACTIVITY_PAUSED -> Event.Kind.HIDDEN
                    UsageEvents.Event.SCREEN_NON_INTERACTIVE,
                    UsageEvents.Event.DEVICE_SHUTDOWN,
                    UsageEvents.Event.DEVICE_STARTUP -> Event.Kind.OFF
                    else -> continue
                }
            events += Event(one.timeStamp, one.packageName.orEmpty(), one.className.orEmpty(), kind)
        }
        return events
    }

    private fun home(): Set<String> {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        // The settings are among them, for the time before there is a home screen. Those you do use.
        val apps = context.packageManager.queryIntentActivities(home, 0).map { it.activityInfo.packageName }
        return apps.toSet() - "com.android.settings" + "com.android.systemui"
    }

    private fun name(app: String): String {
        val packages = context.packageManager
        val name =
            runCatching { packages.getApplicationLabel(packages.getApplicationInfo(app, 0)).toString().trim() }.getOrNull()
        // One that you removed since, or that is not among those you can open.
        return (if (name.isNullOrEmpty()) app else name).take(80)
    }

    companion object {
        fun start(day: LocalDate, zone: ZoneId): Long = day.atStartOfDay(zone).toInstant().toEpochMilli()
    }
}

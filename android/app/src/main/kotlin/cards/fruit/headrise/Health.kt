package cards.fruit.headrise

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId

/** Steps and sleep of your Garmin, which Garmin Connect puts into Android's Health Connect. */
class Health(private val context: Context) {
    /** Old phones may have no Health Connect. */
    val available
        get() = HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    private val client by lazy { HealthConnectClient.getOrCreate(context) }

    private val inBackground
        get() =
            client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    fun wanted(): Set<String> =
        setOf(STEPS, SLEEP) +
            if (inBackground) setOf(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND) else emptySet()

    suspend fun allowed(): Set<String> = if (available) client.permissionController.getGrantedPermissions() else emptySet()

    /** Only the watch counts. The phone counts steps too, and those would come twice. */
    suspend fun steps(day: LocalDate, zone: ZoneId): Int? =
        client
            .aggregate(
                AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start(day, zone), start(day.plusDays(1), zone)), WATCH)
            )[StepsRecord.COUNT_TOTAL]
            ?.toInt()

    /** Minutes asleep in what ended on this day, without the time awake in between. */
    suspend fun sleep(day: LocalDate, zone: ZoneId): Int? {
        val (from, until) = start(day, zone) to start(day.plusDays(1), zone)
        val nights =
            client
                .readRecords(
                    ReadRecordsRequest(
                        SleepSessionRecord::class,
                        TimeRangeFilter.between(from.minus(Duration.ofDays(1)), until),
                        WATCH,
                    )
                )
                .records
                .filter { it.endTime > from && it.endTime <= until }
        val asleep =
            nights.sumOf { night ->
                val awake = night.stages.filter { it.stage in AWAKE }.sumOf { Duration.between(it.startTime, it.endTime).toMinutes() }
                Duration.between(night.startTime, night.endTime).toMinutes() - awake
            }
        return asleep.toInt().takeIf { it > 0 }
    }

    companion object {
        val STEPS = HealthPermission.getReadPermission(StepsRecord::class)
        val SLEEP = HealthPermission.getReadPermission(SleepSessionRecord::class)
        private val WATCH = setOf(DataOrigin("com.garmin.android.apps.connectmobile"))
        private val AWAKE =
            setOf(
                SleepSessionRecord.STAGE_TYPE_AWAKE,
                SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED,
                SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
            )

        private fun start(day: LocalDate, zone: ZoneId) = day.atStartOfDay(zone).toInstant()
    }
}

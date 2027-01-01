package cards.fruit.headrise

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import com.google.androidbrowserhelper.trusted.DelegationService

/**
 * Shows the reminders that Chrome gets for the site. Chrome itself puts them where they do not pop up, and no site can
 * change that. Here they have a channel of their own that does.
 */
class Reminders : DelegationService() {
    private val notifications
        get() = getSystemService(NotificationManager::class.java)

    override fun onAreNotificationsEnabled(channelName: String): Boolean =
        notifications.areNotificationsEnabled() &&
            notifications.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE

    override fun onNotifyNotificationWithChannel(
        platformTag: String,
        platformId: Int,
        notification: Notification,
        channelName: String,
    ): Boolean {
        if (!onAreNotificationsEnabled(channelName)) return false
        makeChannel(this)
        val ours = Notification.Builder.recoverBuilder(this, notification).setChannelId(CHANNEL).build()
        notifications.notify(platformTag, platformId, ours)
        return true
    }

    companion object {
        const val CHANNEL = "reminders"

        fun makeChannel(context: Context) {
            context
                .getSystemService(NotificationManager::class.java)
                .createNotificationChannel(
                    NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH)
                )
        }
    }
}

package cards.fruit.headrise

import android.app.Application

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Reminders.makeChannel(this)
        Bus.makeChannel(this)
        UpdateWorker.whileIdle(this)
        if (Store(this).key != null) SendWorker.everyHour(this)
    }
}

package cards.fruit.headrise

import android.content.Intent
import android.os.Bundle
import com.google.androidbrowserhelper.trusted.LauncherActivity
import java.time.Duration

/** Opens the pages in the Chrome that you already use, with its sign-in, and without an address bar. */
class OpenActivity : LauncherActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = Store(this)
        if (!shouldLaunchImmediately()) {
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
        } else if (store.key != null) {
            SendWorker.soon(this)
            // By then you have noted what you came for, and the widget can show it.
            SendWorker.soon(this, Duration.ofMinutes(3))
        }
    }

    /** The first time, the setup comes before the pages. */
    override fun shouldLaunchImmediately(): Boolean = Store(this).seen
}

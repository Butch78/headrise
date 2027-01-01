package cards.fruit.headrise

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Test
import org.junit.runner.RunWith

/** Only begins it: the app ends while Android replaces it. test-on-phone.sh looks whether the new one is there. */
@RunWith(AndroidJUnit4::class)
class UpdateTest {
    @Test
    fun bringsItselfUpToDate() {
        val context: Context = ApplicationProvider.getApplicationContext()
        Store(context).releases = "http://10.0.2.2:8000"
        // The test before this one switched the Wi-Fi off and on, and nothing is fetched until Android trusts it again.
        val networks = context.getSystemService(ConnectivityManager::class.java)
        for (second in 1..90) {
            val known = networks.getNetworkCapabilities(networks.activeNetwork)
            if (known?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true) break
            Thread.sleep(1_000)
        }
        UpdateWorker.now(context)
        Thread.sleep(60_000)
    }
}

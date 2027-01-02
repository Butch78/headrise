package cards.fruit.headrise

import android.app.NotificationManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.util.Log
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PhoneTest {
    data class Request(val line: String, val key: String?, val body: String)

    private val context: Context = ApplicationProvider.getApplicationContext()
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val store = Store(context)
    private val requests = LinkedBlockingQueue<Request>()
    private val server = ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"))
    private var status = 200
    private val day = """{"protein":80,"proteinGoal":200,"kcal":900,"kcalGoal":2500,"water":1250,"waterGoal":3500}"""

    @Before
    fun start() {
        store.address = "http://127.0.0.1:${server.localPort}"
        store.seen = true
        store.key = null
        store.today = null
        context.getSystemService(NotificationManager::class.java).cancelAll()
        shell("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")
        thread {
            runCatching {
                while (true) {
                    server.accept().use { one ->
                        val reader = one.getInputStream().bufferedReader()
                        val line = reader.readLine() ?: return@use
                        val headers = generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }
                            .associate { it.substringBefore(":").lowercase() to it.substringAfter(": ") }
                        // Chunked when the length is not known: read what is there.
                        val body = headers["content-length"]?.toInt()?.let { n -> CharArray(n).also { var at = 0; while (at < n) at += reader.read(it, at, n - at) }.concatToString() }.orEmpty()
                        requests += Request(line, headers["authorization"], body)
                        val answer = if ("/pair" in line) """{"key":"k1"}""" else if ("/days" in line || "/visit" in line) "" else if ("/connections" in line) ways() else day
                        one.getOutputStream().write("HTTP/1.1 $status x\r\nContent-Length: ${answer.length}\r\nConnection: close\r\n\r\n$answer".toByteArray())
                    }
                }
            }
        }
    }

    /** Of two stops that have nothing to do with anyone. */
    private fun ways(): String {
        val leaves = OffsetDateTime.now().plusMinutes(9)
        fun at(time: OffsetDateTime) = time.format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssZ"))
        return """{"connections":[{"to":{"arrival":"${at(leaves.plusMinutes(12))}"},"sections":[{"journey":null,"walk":{"duration":240}},{"journey":{"category":"B","number":"30","to":"Bad Bahnhof"},"departure":{"station":{"name":"Basel, Claraplatz"},"departure":"${at(leaves)}"}}]}]}"""
    }

    @After
    fun stop() {
        server.close()
        store.home = null
        store.gyms = emptyList()
        HomeWatch.look(context)
    }

    private fun shell(command: String) = device.executeShellCommand(command)

    private fun picture(name: String) {
        device.waitForIdle()
        device.takeScreenshot(File(context.getExternalFilesDir(null), "$name.png"))
    }

    private fun next() = requests.poll(20, TimeUnit.SECONDS) ?: error("No request came")

    @Test
    fun connectsWithTheCodeThatThePageGives() {
        val verifier = Store.newVerifier()
        store.verifier = verifier
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse("headrise://paired?code=c1")).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        val asked = next()
        assertEquals("POST /from-phone/pair HTTP/1.1", asked.line)
        assertEquals(verifier, JSONObject(asked.body).getString("verifier"))
        assertNotNull(device.wait(Until.findObject(By.textStartsWith("Connect ✓")), 10_000))
        assertEquals("k1", store.key)
        assertNull(store.verifier)
        picture("setup")
    }

    @Test
    fun sendsTheMinutesOfTheAppsThatWereOpen() = runBlocking {
        shell("appops set ${context.packageName} GET_USAGE_STATS allow")
        assertTrue(ScreenTime(context).allowed())
        store.key = "k1"
        shell("input keyevent KEYCODE_WAKEUP")
        shell("svc power stayon true")
        // A phone that just started may put something else in front.
        val opened = (1..4).any {
            shell("am start -W -a android.settings.SETTINGS")
            Thread.sleep(3_000)
            device.currentPackageName == "com.android.settings"
        }
        assertTrue("In front is ${device.currentPackageName}", opened)
        // Less than half a minute does not count.
        Thread.sleep(45_000)
        assertEquals("com.android.settings", device.currentPackageName)
        device.pressHome()
        Thread.sleep(2_000)
        // The app may have sent by itself while the settings were still open.
        requests.clear()
        val worker = TestListenableWorkerBuilder<SendWorker>(context).build()
        assertEquals(ListenableWorker.Result.success(), worker.doWork())
        val sent = generateSequence { requests.poll(5, TimeUnit.SECONDS) }.last { "/days" in it.line }
        assertEquals("Bearer k1", sent.key)
        val today = JSONObject(sent.body).getJSONArray("days").getJSONObject(0)
        assertEquals(LocalDate.now().toString(), today.getString("day"))
        assertTrue(today.toString(), today.getInt("screen") >= 1)
        val apps = today.getJSONArray("apps")
        val named = (0 until apps.length()).map { apps.getJSONObject(it) }.associate { it.getString("app") to it.getInt("minutes") }
        assertTrue("$named from ${happened()}", (named["Settings"] ?: 0) >= 1)
        assertEquals(80, store.today?.protein)
    }

    /** What Android says about the last minutes, to see why a count is wrong. */
    private fun happened(): String {
        val now = System.currentTimeMillis()
        val events = context.getSystemService(UsageStatsManager::class.java).queryEvents(now - 180_000, now)
        val one = UsageEvents.Event()
        val lines = mutableListOf<String>()
        while (events.getNextEvent(one)) {
            if (one.eventType in listOf(1, 2, 15, 16, 23, 26, 27)) lines += "${(one.timeStamp - now) / 100 / 10.0} ${one.eventType} ${one.packageName} ${one.className}"
        }
        return lines.joinToString("; ")
    }

    @Test
    fun aKeyThatWasTakenBackIsForgotten() = runBlocking {
        store.key = "old"
        status = 401
        assertEquals(ListenableWorker.Result.success(), TestListenableWorkerBuilder<DrinkWorker>(context).setInputData(androidx.work.workDataOf("id" to Api.newId(), "day" to "2027-01-01", "ml" to 250)).build().doWork())
        assertNull(store.key)
    }

    @Test
    fun theWidgetShowsTodayAndAddsWaterAtOnce() {
        store.key = "k1"
        store.today = Today.parse(day, LocalDate.now().toString())
        context.sendBroadcast(Intent(context, DrinkReceiver::class.java).putExtra("ml", 250))
        val sent = generateSequence { next() }.first { "/water" in it.line }
        assertEquals(250, JSONObject(sent.body).getInt("ml"))
        instrumentation.runOnMainSync {
            val view = TodayWidget.draw(context).apply(context, FrameLayout(context))
            assertEquals("120 g left", view.findViewById<TextView>(R.id.protein).text.toString())
            assertEquals("protein, 1600 kcal left", view.findViewById<TextView>(R.id.kcal).text.toString())
            val dp = context.resources.displayMetrics.density
            view.measure(View.MeasureSpec.makeMeasureSpec((330 * dp).toInt(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((170 * dp).toInt(), View.MeasureSpec.EXACTLY))
            view.layout(0, 0, view.measuredWidth, view.measuredHeight)
            val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(picture))
            File(context.getExternalFilesDir(null), "widget.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    private fun shown(tag: String) =
        context.getSystemService(NotificationManager::class.java).activeNotifications.find { it.tag == tag }?.notification?.extras?.getString("android.title")

    /** The system's own view, so that a phone that stays on its Wi-Fi does not look like a fault of this app. */
    private fun onWifi(): Boolean {
        val networks = context.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION")
        return networks.allNetworks.any { networks.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
    }

    /** Just after it started, an emulated phone may not listen the first time. */
    private fun leaveTheWifi() {
        for (attempt in 1..4) {
            shell("svc wifi disable")
            repeat(30) {
                if (!onWifi()) {
                    Log.i("Headrise", "Test: the Wi-Fi is gone after $attempt attempts")
                    return
                }
                Thread.sleep(500)
            }
            Log.i("Headrise", "Test: still on the Wi-Fi. ${shell("cmd wifi status").lines().take(2)}")
        }
        error("The phone stays on its Wi-Fi")
    }

    private fun waitFor(what: String, seconds: Int = 60, seen: () -> Boolean) {
        repeat(seconds * 2) { if (seen()) return else Thread.sleep(500) }
        error("Never happened: $what")
    }

    @Test
    fun showsTheBusWhenThePhoneLeavesTheWifiAtHome() {
        for (name in listOf("ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION")) {
            shell("pm grant ${context.packageName} android.permission.$name")
        }
        shell("cmd location set-location-enabled true")
        shell("svc wifi enable")
        waitFor("a Wi-Fi with a name") { Wifi.now(context) != null }
        store.timetable = store.address
        store.home = Wifi.now(context)
        store.from = Stop("Basel, Clarastrasse 10", "Basel, Clarastrasse 10")
        store.to = Stop("2", "Basel, Messeplatz")
        store.lastBus = 0
        context.startActivity(Intent(context, SetupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        assertNotNull(device.wait(Until.findObject(By.textStartsWith("Headrise on this phone")), 10_000))
        // Further down are the two new steps.
        repeat(3) { device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4, device.displayWidth / 2, device.displayHeight / 4, 40) }
        picture("places")
        device.pressHome()
        Thread.sleep(3_000)
        assertNull(shown("bus"))
        try {
            leaveTheWifi()
            waitFor("the bus") { shown("bus") != null }
            assertTrue(shown("bus"), Regex("\\d\\d:\\d\\d Bus 30 · Claraplatz").matches(shown("bus")!!))
            device.openNotification()
            Thread.sleep(2_000)
            picture("bus")
            device.pressHome()
        } finally {
            shell("svc wifi enable")
        }
    }

    @Test
    fun showsTheBusWhenThePageAsks() {
        store.timetable = store.address
        store.to = Stop("2", "Basel, Messeplatz")
        store.from = null
        val page = "am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d headrise://bus"
        shell(page)
        assertNotNull("The setup, without an address", device.wait(Until.findObject(By.textStartsWith("Headrise on this phone")), 20_000))
        device.pressHome()
        store.from = Stop("Basel, Clarastrasse 10", "Basel, Clarastrasse 10")
        shell(page)
        waitFor("the bus", 20) { shown("bus") != null }
        assertTrue(shown("bus"), Regex("\\d\\d:\\d\\d Bus 30 · Claraplatz").matches(shown("bus")!!))
        assertTrue("The page stays", device.currentPackageName != context.packageName)
    }

    @Test
    fun sendsAVisitToTheGym() {
        store.key = "k1"
        store.arrived = 0
        val now = System.currentTimeMillis()
        Places.came(context, now - 65 * 60_000)
        Places.went(context, now)
        val sent = generateSequence { next() }.first { "/visit" in it.line }
        assertEquals(70 * 60_000L, JSONObject(sent.body).run { getLong("left") - getLong("arrived") })
        waitFor("the notification", 10) { shown("gym") != null }
        assertEquals("70 minutes at the gym", shown("gym"))
        // Gone without having come says nothing.
        Places.went(context, now)
        assertNull(requests.poll(3, TimeUnit.SECONDS)?.takeIf { "/visit" in it.line })
    }

    @Test
    fun remindersPopUp() {
        Reminders.makeChannel(context)
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(Reminders.CHANNEL)
        assertEquals(NotificationManager.IMPORTANCE_HIGH, channel.importance)
    }
}

package cards.fruit.headrise

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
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
                        val answer = if ("/pair" in line) """{"key":"k1"}""" else if ("/days" in line) "" else day
                        one.getOutputStream().write("HTTP/1.1 $status x\r\nContent-Length: ${answer.length}\r\nConnection: close\r\n\r\n$answer".toByteArray())
                    }
                }
            }
        }
    }

    @After fun stop() = server.close()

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
        shell("am start -a android.settings.SETTINGS")
        Thread.sleep(40_000)
        device.pressHome()
        Thread.sleep(2_000)
        val worker = TestListenableWorkerBuilder<SendWorker>(context).build()
        assertEquals(ListenableWorker.Result.success(), worker.doWork())
        val sent = generateSequence { requests.poll(5, TimeUnit.SECONDS) }.first { "/days" in it.line }
        assertEquals("Bearer k1", sent.key)
        val today = JSONObject(sent.body).getJSONArray("days").getJSONObject(0)
        assertEquals(LocalDate.now().toString(), today.getString("day"))
        assertTrue(today.toString(), today.getInt("screen") >= 1)
        val apps = today.getJSONArray("apps")
        val named = (0 until apps.length()).map { apps.getJSONObject(it) }.associate { it.getString("app") to it.getInt("minutes") }
        assertTrue(named.toString(), (named["Settings"] ?: 0) >= 1)
        assertEquals(80, store.today?.protein)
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

    @Test
    fun remindersPopUp() {
        Reminders.makeChannel(context)
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(Reminders.CHANNEL)
        assertEquals(NotificationManager.IMPORTANCE_HIGH, channel.importance)
    }
}

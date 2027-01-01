package cards.fruit.headrise

import android.Manifest
import android.app.AlertDialog
import android.app.NotificationManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Typeface
import android.location.Geocoder
import android.location.Location
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.format.DateUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Everything on the phone that the pages cannot do, one step at a time. All but the first can be left out. */
class SetupActivity : ComponentActivity() {
    private val store by lazy { Store(this) }
    private val health by lazy { Health(this) }
    private lateinit var list: LinearLayout
    private var said: String? = null
    private var healthAllowed: Set<String> = emptySet()

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { draw() }
    private val askLocation =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { placesChanged() }
    private val askAlways = registerForActivityResult(ActivityResultContracts.RequestPermission()) { placesChanged() }
    private val askHealth =
        registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
            SendWorker.soon(this)
            look()
        }

    /** What happens in the background while you look. */
    private val changes = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> if (::list.isInitialized) draw() }

    override fun onStart() {
        super.onStart()
        store.listen(changes)
    }

    override fun onStop() {
        store.unlisten(changes)
        super.onStop()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store.seen = true
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val page = ScrollView(this).apply { addView(list) }
        setContentView(page)
        ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(bars.left + dp(20), bars.top, bars.right + dp(20), bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        // Before Chrome opens the pages in this app: from then on, it asks this app whether the site may notify you.
        if (savedInstanceState == null && !mayNotify() && Build.VERSION.SDK_INT >= 33) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (savedInstanceState == null) paired(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        paired(intent)
    }

    override fun onResume() {
        super.onResume()
        placesChanged()
        look()
    }

    private fun look() {
        draw()
        lifecycleScope.launch {
            healthAllowed = runCatching { health.allowed() }.getOrDefault(emptySet())
            draw()
        }
    }

    private fun connect() {
        val verifier = Store.newVerifier()
        store.verifier = verifier
        open("/phone?challenge=${Store.challenge(verifier)}")
    }

    /** The page sent you back with a code. */
    private fun paired(intent: Intent) {
        val data = intent.data ?: return
        if (data.scheme != "headrise" || data.host != "paired") return
        val (code, verifier) = (data.getQueryParameter("code") ?: return) to (store.verifier ?: return)
        store.verifier = null
        said = "Connecting…"
        lifecycleScope.launch {
            said =
                try {
                    store.key = withContext(Dispatchers.IO) { Api(store).pair(code, verifier) }
                    SendWorker.everyHour(this@SetupActivity)
                    SendWorker.soon(this@SetupActivity)
                    TodayWidget.show(this@SetupActivity)
                    null
                } catch (_: IOException) {
                    "That did not work. Choose Connect again."
                }
            draw()
        }
    }

    private fun mayNotify() = getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    private fun open(page: String) {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Store.ADDRESS + page), this, OpenActivity::class.java))
    }

    private fun settings(action: String) {
        val here = Uri.fromParts("package", packageName, null)
        // Some phones open only the whole list.
        runCatching { startActivity(Intent(action, here)) }.onFailure { startActivity(Intent(action)) }
    }

    private fun draw() {
        list.removeAllViews()
        list.addView(text("Headrise on this phone", 28f, bold = true).apply { setPadding(0, dp(24), 0, dp(4)) })
        said?.let { list.addView(text(it, 16f, bold = true)) }

        val connected = store.key != null
        step(
            "Connect",
            if (connected) {
                val sent = store.sent
                if (sent == 0L) "Connected."
                else "Connected. Last sent ${DateUtils.getRelativeTimeSpanString(sent, System.currentTimeMillis(), 0)}."
            } else "Lets this app send to your Headrise. Your page opens and asks you once.",
            connected,
            if (connected) "Send now" to { SendWorker.soon(this) } else "Connect" to ::connect,
        )

        val usage = ScreenTime(this).allowed()
        step(
            "Screen time",
            if (usage) "Sends the names of your apps and the minutes in each, about once an hour. Never what is on your screen."
            else
                "Switch on Headrise in the list that opens. If Android says that the setting is restricted, open App info here, tap the three dots at the top, choose Allow restricted settings, and try again.",
            usage,
            if (usage) null else "Open usage access" to { settings(Settings.ACTION_USAGE_ACCESS_SETTINGS) },
            if (usage) null else "App info" to { settings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS) },
        )

        if (health.available) {
            val wanted = health.wanted()
            val done = healthAllowed.containsAll(wanted)
            step(
                "Steps and sleep",
                if (done) "Read from Health Connect, only what Garmin Connect put there. They go to your Headrise and nowhere else."
                else
                    "First switch on Health Connect in the Garmin Connect app's settings. Then allow steps, sleep and reading in the background here. They go to your Headrise and nowhere else.",
                done,
                if (done) null else "Allow" to { askHealth.launch(wanted) },
            )
        }

        val located = may(Manifest.permission.ACCESS_FINE_LOCATION)
        val always = Places.allowed(this)
        step(
            "Location",
            if (always) "Knows your Wi-Fi at home by its name, and when you are at the gym. Where you are never leaves this phone."
            else if (located) "Now choose Allow all the time, because you will not be looking at this app when you leave."
            else "For the next two: to know your Wi-Fi at home by its name, and when you are at the gym. Where you are never leaves this phone.",
            always,
            if (always) null
            else if (!located) "Allow location" to { askLocation.launch(LOCATION) }
            else "Allow all the time" to { askAlways.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION) },
        )
        if (located) {
            bus(always)
            gym(always)
        }

        val notify = mayNotify()
        step(
            "Reminders as banners",
            if (notify) "They pop up at the top of the screen. What they are about is on the Reminders page."
            else "Allow notifications, so that reminders can pop up.",
            notify,
            if (notify) "Reminders page" to { open("/reminders") }
            else "Allow" to { startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)) },
        )

        val widgets = AppWidgetManager.getInstance(this)
        val widget = ComponentName(this, TodayWidget::class.java)
        val placed = widgets.getAppWidgetIds(widget).isNotEmpty()
        step(
            "Widget",
            "Protein and calories left today, and water with one tap.",
            placed,
            if (!placed && widgets.isRequestPinAppWidgetSupported) "Add to home screen" to { widgets.requestPinAppWidget(widget, null, null) }
            else null,
        )

        val installs = packageManager.canRequestPackageInstalls()
        val version = packageManager.getPackageInfo(packageName, 0).versionName
        step(
            "Updates",
            listOfNotNull(
                    "Version $version.",
                    if (installs) "New ones install by themselves while the phone lies still."
                    else "Allow Headrise to install its own new versions. Android calls it installing unknown apps.",
                    store.update,
                )
                .joinToString(" "),
            installs,
            if (installs) "Look now" to { UpdateWorker.now(this) }
            else "Allow" to { settings(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES) },
        )

        list.addView(button("Open Headrise", true) { open("/") }, margins(top = 20))
        list.addView(
            text("To come back here, hold the Headrise icon and choose Phone settings.", 14f, soft = true),
            margins(top = 12, bottom = 24),
        )
    }

    private fun placesChanged() {
        HomeWatch.look(this)
        if (!store.watched && Places.allowed(this)) Places.look(this)
        draw()
    }

    private fun bus(always: Boolean) {
        val (home, stops, to) = Triple(store.home, store.stops, store.to)
        val done = always && home != null && stops.isNotEmpty() && to != null
        step(
            "Bus when you leave",
            listOfNotNull(
                    if (done) "When the phone leaves $home, it says which stop to walk to, and what to take to ${to?.name}."
                    else "Says which stop to walk to, and what to take, when the phone leaves your Wi-Fi at home. Add every stop that you would walk to.",
                    "The Swiss timetable at transport.opendata.ch learns the stops, and nothing else.",
                )
                .joinToString(" "),
            done,
            (if (home == null) "Use the Wi-Fi I am on now" else "Wi-Fi: $home") to ::chooseWifi,
            *stops.map { near -> "From ${near.stop.short}: ${near.walk} min on foot" to { change(near) } }.toTypedArray(),
            (if (stops.isEmpty()) "Add a stop near home" else "Add another stop near home") to ::addStop,
            (to?.let { "To: ${it.name}" } ?: "Choose where to") to {
                chooseStop("Where you go") {
                    store.to = it
                    placesChanged()
                }
            },
            if (stops.isNotEmpty() && to != null) "Try it now" to { lifecycleScope.launch(Dispatchers.IO) { Bus.show(applicationContext) } } else null,
            if (home != null) "Switch off" to {
                store.home = null
                placesChanged()
            } else null,
        )
    }

    /** Works out the walk from where you are, if that is at home. The place is forgotten again at once. */
    private fun addStop() =
        chooseStop("A stop near home") { stop ->
            lifecycleScope.launch {
                val here = if (store.home != null && Wifi.now(this@SetupActivity) == store.home) Places.now(this@SetupActivity) else null
                val walk =
                    if (here == null || stop.latitude == null || stop.longitude == null) null
                    else {
                        val metres = FloatArray(1)
                        Location.distanceBetween(here.latitude, here.longitude, stop.latitude, stop.longitude, metres)
                        Near.minutes(metres[0])
                    }
                val near = Near(stop, walk ?: 5)
                store.stops = store.stops.filter { it.stop.id != stop.id } + near
                placesChanged()
                if (walk == null) change(near)
            }
        }

    private fun change(near: Near) {
        val times = (1..20).toList()
        pick("On foot to ${near.stop.short}", times.map { if (it == near.walk) "$it min ✓" else "$it min" } + "Remove this stop") { n ->
            store.stops =
                if (n == times.size) store.stops - near else store.stops.map { if (it == near) it.copy(walk = times[n]) else it }
            placesChanged()
        }
    }

    private fun chooseWifi() {
        val name = Wifi.now(this)
        if (name == null) {
            tell("The phone is on no Wi-Fi, or its location is switched off.")
            return
        }
        store.home = name
        placesChanged()
    }

    private fun chooseStop(title: String, chosen: (Stop) -> Unit) =
        askFor(title, "Such as Basel, Messeplatz") { words ->
            val stops = withContext(Dispatchers.IO) { Timetable.search(store.timetable, words) }
            pick("Which one?", stops.map { it.name }) {
                chosen(stops[it])
            }
        }

    private fun gym(always: Boolean) {
        val gyms = store.gyms
        step(
            "Gym visits",
            listOfNotNull(
                    "Notes from when to when you were at the gym, on the Gym page, and asks for your session when you leave.",
                    if (gyms.isEmpty()) null else "Yours: ${gyms.joinToString("; ") { it.name }}.",
                    if (store.watched) null else "Android is not watching yet. Is location switched on?",
                )
                .joinToString(" "),
            always && gyms.isNotEmpty() && store.watched,
            "Add a gym by its address" to ::addGym,
            if (gyms.isEmpty()) null
            else "Remove all" to {
                store.gyms = emptyList()
                Places.look(this)
                draw()
            },
        )
    }

    private fun addGym() =
        askFor("Address of the gym", "Street and number, town") { words ->
            @Suppress("DEPRECATION")
            val found = withContext(Dispatchers.IO) { Geocoder(this@SetupActivity).getFromLocationName(words, 5) }.orEmpty()
            pick("Is it one of these?", found.map { it.getAddressLine(0) ?: words }) {
                val place = found[it]
                store.gyms += Gym(Api.newId(), place.getAddressLine(0) ?: words, place.latitude, place.longitude)
                Places.look(this@SetupActivity)
                draw()
            }
        }

    /** Asks for words and looks them up. */
    private fun askFor(title: String, hint: String, look: suspend (String) -> Unit) {
        val field =
            EditText(this).apply {
                this.hint = hint
                isSingleLine = true
            }
        AlertDialog.Builder(this)
            .setTitle(title)
            .setView(LinearLayout(this).apply {
                setPadding(dp(20), dp(8), dp(20), 0)
                addView(field, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            })
            .setPositiveButton("Search") { _, _ ->
                val words = field.text.toString().trim()
                if (words.isNotEmpty()) lifecycleScope.launch {
                    try {
                        look(words)
                    } catch (_: IOException) {
                        tell("The search did not work. Check your connection and try again.")
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun pick(title: String, names: List<String>, chosen: (Int) -> Unit) {
        if (names.isEmpty()) return tell("Nothing was found. Try other words.")
        AlertDialog.Builder(this).setTitle(title).setItems(names.toTypedArray()) { _, n -> chosen(n) }.setNegativeButton("Cancel", null).show()
    }

    private fun tell(words: String) {
        AlertDialog.Builder(this).setMessage(words).setPositiveButton("OK", null).show()
    }

    private fun step(name: String, about: String, done: Boolean, vararg actions: Pair<String, () -> Unit>?) {
        val card =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.card)
                setPadding(dp(18), dp(16), dp(18), dp(16))
            }
        card.addView(text(if (done) "$name ✓" else name, 19f, bold = true))
        card.addView(text(about, 15f, soft = true), margins(top = 4))
        actions.filterNotNull().forEachIndexed { n, (label, act) ->
            card.addView(button(label, n == 0 && !done, act), margins(top = if (n == 0) 12 else 8))
        }
        list.addView(card, margins(top = 14))
    }

    private fun text(words: String, size: Float, bold: Boolean = false, soft: Boolean = false) =
        TextView(this).apply {
            text = words
            textSize = size
            setTextColor(getColor(if (soft) R.color.soft else R.color.ink))
            if (bold) typeface = Typeface.DEFAULT_BOLD
            if (bold) ViewCompat.setAccessibilityHeading(this, true)
        }

    private fun button(label: String, main: Boolean, act: () -> Unit): View =
        Button(this, null, 0, android.R.style.Widget_Material_Light_Button_Borderless).apply {
            text = label
            isAllCaps = false
            textSize = 16f
            gravity = Gravity.CENTER
            minHeight = dp(48)
            setTextColor(getColor(if (main) R.color.wall else R.color.ink))
            setBackgroundResource(if (main) R.drawable.button else R.drawable.quiet)
            setOnClickListener { act() }
        }

    private fun margins(top: Int = 0, bottom: Int = 0) =
        LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { setMargins(0, dp(top), 0, dp(bottom)) }

    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
}

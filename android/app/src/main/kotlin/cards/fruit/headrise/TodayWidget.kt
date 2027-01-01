package cards.fruit.headrise

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import java.time.LocalDate
import java.util.Locale

/** Protein and calories left, and water with one tap. */
class TodayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        show(context)
        if (Store(context).key != null) SendWorker.soon(context)
    }

    companion object {
        fun show(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
            if (ids.isNotEmpty()) manager.updateAppWidget(ids, draw(context))
        }

        fun draw(context: Context): RemoteViews {
            val store = Store(context)
            val views = RemoteViews(context.packageName, R.layout.today_widget)
            val connected = store.key != null
            // Yesterday's numbers say nothing about today.
            val today = store.today?.takeIf { it.day == LocalDate.now().toString() }
            views.setTextViewText(
                R.id.protein,
                when {
                    !connected -> "Headrise"
                    today == null -> "Protein"
                    today.protein >= today.proteinGoal -> "Protein done"
                    else -> "${today.proteinGoal - today.protein} g left"
                },
            )
            views.setTextViewText(
                R.id.kcal,
                when {
                    !connected -> "Tap to connect"
                    today == null -> "Loading…"
                    today.kcal > today.kcalGoal -> "protein, ${today.kcal - today.kcalGoal} kcal over"
                    else -> "protein, ${today.kcalGoal - today.kcal} kcal left"
                },
            )
            views.setTextViewText(R.id.water, if (today == null) "Water" else litres(today.water))
            views.setTextViewText(R.id.water_goal, if (today == null) "" else "of ${litres(today.waterGoal)} water")
            views.setProgressBar(R.id.protein_bar, today?.proteinGoal ?: 1, today?.protein ?: 0, false)
            views.setProgressBar(R.id.water_bar, today?.waterGoal ?: 1, today?.water ?: 0, false)
            views.setOnClickPendingIntent(R.id.food, if (connected) open(context, "/food") else setup(context))
            views.setOnClickPendingIntent(R.id.drunk, if (connected) open(context, "/") else setup(context))
            views.setOnClickPendingIntent(R.id.glass, if (connected) drink(context, 250) else setup(context))
            views.setOnClickPendingIntent(R.id.bottle, if (connected) drink(context, 500) else setup(context))
            return views
        }

        fun litres(ml: Int) = String.format(Locale.ROOT, if (ml % 100 == 0) "%.1f l" else "%.2f l", ml / 1000.0)

        private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

        private fun open(context: Context, page: String) =
            PendingIntent.getActivity(
                context,
                0,
                Intent(Intent.ACTION_VIEW, Uri.parse(Store.ADDRESS + page), context, OpenActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                FLAGS,
            )

        private fun setup(context: Context) =
            PendingIntent.getActivity(
                context,
                0,
                Intent(context, SetupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                FLAGS,
            )

        private fun drink(context: Context, ml: Int) =
            PendingIntent.getBroadcast(
                context,
                ml,
                Intent(context, DrinkReceiver::class.java).putExtra("ml", ml),
                FLAGS,
            )
    }
}

class DrinkReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ml = intent.getIntExtra("ml", 0)
        if (ml <= 0) return
        DrinkWorker.note(context, ml)
        TodayWidget.show(context)
    }
}

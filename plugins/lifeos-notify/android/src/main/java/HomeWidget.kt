package app.lifeos.notify

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

private const val PREFS = "lifeos_widget"
private const val DATA = "data"
private const val ROWS = 4

/**
 * Home screen widget «coming up»: the next routine items the app saved last time. Items carry
 * their start/end in epoch ms, so finished ones drop out on the system's periodic update even
 * while the app is closed.
 */
class HomeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, render(context))
    }

    companion object {
        fun component(context: Context) = ComponentName(context, HomeWidget::class.java)

        /** `{title, now, empty, items:[{startMs,endMs,block,when,title}]}` from JS. */
        fun save(context: Context, data: JSONObject) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(DATA, data.toString()).apply()
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(component(context))
            if (ids.isNotEmpty()) manager.updateAppWidget(ids, render(context))
        }

        private fun render(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.lifeos_widget)
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(DATA, null)
            val data = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
            val rows = intArrayOf(R.id.row0, R.id.row1, R.id.row2, R.id.row3)
            val times = intArrayOf(R.id.time0, R.id.time1, R.id.time2, R.id.time3)
            val titles = intArrayOf(R.id.title0, R.id.title1, R.id.title2, R.id.title3)
            val now = System.currentTimeMillis()
            val items = data?.optJSONArray("items")
            var shown = 0
            var i = 0
            while (items != null && i < items.length() && shown < ROWS) {
                val x = items.optJSONObject(i++) ?: continue
                if (x.optLong("endMs") <= now) continue
                val current = x.optBoolean("block") && x.optLong("startMs") <= now
                views.setViewVisibility(rows[shown], View.VISIBLE)
                views.setTextViewText(times[shown], if (current) data.optString("now") else x.optString("when"))
                views.setTextViewText(titles[shown], x.optString("title"))
                shown++
            }
            for (k in shown until ROWS) views.setViewVisibility(rows[k], View.GONE)
            views.setTextViewText(R.id.header, data?.optString("title") ?: "Pitch")
            views.setTextViewText(R.id.empty, data?.optString("empty") ?: "")
            views.setViewVisibility(R.id.empty, if (shown == 0) View.VISIBLE else View.GONE)
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                views.setOnClickPendingIntent(
                    R.id.root,
                    PendingIntent.getActivity(
                        context,
                        0x5749,
                        launch,
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    ),
                )
            }
            return views
        }
    }
}

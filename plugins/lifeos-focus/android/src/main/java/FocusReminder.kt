package app.lifeos.focus

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.lifeos.notify.ShadeState

/** «Remind»: a notification about the current task when a chosen app is opened. And the one of the service. */
internal object FocusReminder {
    const val GAP_MS = 20 * 60_000L
    private const val CHANNEL = "lifeos_focus"
    private const val ID = 7101
    private const val LIFE_MS = 10 * 60_000L

    /** The service's own notification, for when the shade has no card to hang on. */
    const val WATCH_ID = 7102
    private const val WATCH_CHANNEL = "lifeos_focus_watch"

    fun watching(context: Context): Notification {
        NotificationManagerCompat.from(context).createNotificationChannelsCompat(
            listOf(
                NotificationChannelCompat.Builder(WATCH_CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
                    .setName(FocusStore.label(context, "watchChannel"))
                    .setShowBadge(false)
                    .build(),
            ),
        )
        return NotificationCompat.Builder(context, WATCH_CHANNEL)
            .setSmallIcon(R.drawable.lifeos_focus_small)
            .setContentTitle(FocusStore.label(context, "watch"))
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setSilent(true)
            .setShowWhen(false)
            .build()
    }

    /** false — not posted (no permission); then the 20 min are not used up. */
    @SuppressLint("MissingPermission")
    fun show(context: Context, task: FocusRule.Task, pkg: String): Boolean {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return false
        manager.createNotificationChannelsCompat(
            listOf(
                NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
                    .setName(FocusStore.label(context, "channel"))
                    .setShowBadge(false)
                    .build(),
            ),
        )
        val opened = FocusStore.label(context, "opened").fill("app" to appLabel(context, pkg))
        val b = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.lifeos_focus_small)
            .setContentTitle(FocusStore.label(context, "remindTitle").fill("title" to task.name))
            .setContentText(listOfNotNull(task.time, opened).joinToString(" · "))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setTimeoutAfter(LIFE_MS)
        ShadeState.openTask(context, task.taskId)?.let {
            b.setContentIntent(
                PendingIntent.getActivity(context, ID, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
            )
        }
        if (ShadeState.hidePrivate(context)) {
            b.setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(
                NotificationCompat.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.lifeos_focus_small)
                    .setContentTitle(FocusStore.label(context, "privateText"))
                    .build(),
            )
        } else {
            b.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        }
        return try {
            manager.notify(ID, b.build())
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "reminder not posted: ${e.javaClass.simpleName}")
            false
        }
    }

    fun cancel(context: Context) = NotificationManagerCompat.from(context).cancel(ID)
}

/** The app's name; its package when it is gone. */
internal fun appLabel(context: Context, pkg: String): String = try {
    val pm = context.packageManager
    pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString().ifBlank { pkg }
} catch (e: PackageManager.NameNotFoundException) {
    pkg
}

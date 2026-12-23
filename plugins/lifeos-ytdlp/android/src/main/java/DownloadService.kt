package app.lifeos.ytdlp

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

/**
 * Foreground service (`dataSync`) that keeps the process alive while [Downloads] works, with a
 * progress notification and Cancel. It runs nothing itself: without it (not allowed to start,
 * time limit) a download goes on as long as the app lives. Everything here is on the main thread.
 */
class DownloadService : Service() {
    companion object {
        private const val CHANNEL = "lifeos_downloads"
        private const val NOTIFICATION = 7101
        private const val ACTION_CANCEL = "app.lifeos.ytdlp.CANCEL"
        private const val PREFS = "lifeos_ytdlp_labels"

        /**
         * The service stays this long after a job: the next one in the queue then needs no new
         * start, which Android 12+ refuses to an app in the background.
         */
        private const val LINGER_MS = 20_000L

        /** The system drops notification updates that come more often. */
        private const val REDRAW_MS = 1_000L

        private val main = Handler(Looper.getMainLooper())

        /** Main thread only. */
        private var live: DownloadService? = null

        /**
         * `startService`, not `startForegroundService`: the latter kills the app when
         * `startForeground` is refused. Both are refused in the background on Android 12+.
         */
        fun start(context: Context) {
            val app = context.applicationContext
            main.post {
                try {
                    app.startService(Intent(app, DownloadService::class.java))
                } catch (e: IllegalStateException) {
                    Log.w(TAG, "service not started: ${e.javaClass.simpleName}")
                }
            }
        }

        /** Progress or the number of jobs changed. */
        fun refresh() {
            main.post { live?.update() }
        }

        /** Notification texts in the app's language. */
        fun setLabels(context: Context, channel: String, title: String, cancel: String) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("channel", channel)
                .putString("title", title)
                .putString("cancel", cancel)
                .apply()
        }
    }

    private var foreground = false
    private var drawnAt = 0L
    private var drawnPercent = -2
    private val finish = Runnable { if (Downloads.idle()) stopSelf() else update() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        live = this
    }

    override fun onDestroy() {
        main.removeCallbacks(finish)
        if (live === this) live = null
        super.onDestroy()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            Downloads.cancelAll()
            if (!foreground) stopSelf()
        } else {
            promote()
            update()
        }
        return START_NOT_STICKY
    }

    /** The app was swiped away: nobody is left to put the files into the archive. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        Downloads.cancelAll()
        stopSelf()
    }

    /** Android 15+: the daily time of `dataSync` services is used up; the service must stop now. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        Log.w(TAG, "foreground time limit reached")
        stopSelf()
    }

    private fun promote() {
        if (foreground) return
        val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, build(), type)
            foreground = true
        } catch (e: IllegalStateException) {
            // ForegroundServiceStartNotAllowedException: in the background or out of time.
            Log.w(TAG, "not in the foreground: ${e.javaClass.simpleName}")
            stopSelf()
        } catch (e: SecurityException) {
            Log.w(TAG, "not in the foreground: ${e.message}")
            stopSelf()
        }
    }

    private fun update() {
        main.removeCallbacks(finish)
        if (Downloads.idle()) {
            main.postDelayed(finish, LINGER_MS)
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (!foreground || Downloads.percent == drawnPercent || now - drawnAt < REDRAW_MS) return
        drawnAt = now
        drawnPercent = Downloads.percent
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION, build())
        } catch (e: SecurityException) {
            // POST_NOTIFICATIONS is not granted: the download goes on without a notification.
            Log.d(TAG, "notification not shown")
        }
    }

    private fun build(): Notification {
        val labels = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        fun label(key: String, default: String) = labels.getString(key, null) ?: default
        NotificationManagerCompat.from(this).createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName(label("channel", "Downloads"))
                .setShowBadge(false)
                .build(),
        )
        val percent = Downloads.percent
        val immutable = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val cancel = PendingIntent.getService(
            this,
            1,
            Intent(this, DownloadService::class.java).setAction(ACTION_CANCEL),
            immutable,
        )
        val builder = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.lifeos_ytdlp_small)
            .setContentTitle(label("title", "Downloading"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setProgress(100, percent.coerceAtLeast(0), percent < 0)
            .addAction(0, label("cancel", "Cancel"), cancel)
        if (percent >= 0) builder.setContentText("$percent%")
        packageManager.getLaunchIntentForPackage(packageName)?.let {
            builder.setContentIntent(PendingIntent.getActivity(this, 0, it, immutable))
        }
        return builder.build()
    }
}

package app.lifeos.ytdlp

import android.content.Context
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal const val TAG = "LifeosYtdlp"

/** Why a run ended without a result; `code` as in `ErrorCode` of the Rust side. */
internal class DownloadError(val code: String, message: String) : Exception(message)

/**
 * Runs yt-dlp (youtubedl-android: bundled Python, yt-dlp, ffmpeg; port of Downloader.kt of the
 * Flutter app). Every function blocks: call off the main thread. State lives in the process, so
 * [DownloadService] and [YtdlpPlugin] see the same jobs.
 */
internal object Downloads {
    private const val PREFS = "lifeos_ytdlp"
    private const val LAST_UPDATE = "lastUpdate"

    /** yt-dlp is checked for updates at most this often. */
    private const val UPDATE_EVERY_MS = 72 * 3_600_000L

    /** A silent run is stuck and would block the queue; same limits as the Flutter version. */
    private const val IDLE_MS = 4 * 60_000L
    private const val TOTAL_MS = 45 * 60_000L
    private const val WATCH_MS = 2_000L
    private const val PROGRESS_MS = 250L
    private const val TAIL = 4000

    private class Job(val id: String) {
        val startedAt = SystemClock.elapsedRealtime()

        @Volatile
        var lastLineAt = startedAt

        @Volatile
        var canceled = false

        @Volatile
        var timedOut = false
    }

    private val jobs = LinkedHashMap<String, Job>()
    private var ready = false

    /** Percent of the newest job for the notification; -1 while unknown. */
    @Volatile
    var percent = -1
        private set

    fun idle(): Boolean = synchronized(jobs) { jobs.isEmpty() }

    /** Unpacks Python, yt-dlp and ffmpeg on first use. */
    @Synchronized
    private fun ensureInit(context: Context) {
        if (ready) return
        try {
            YoutubeDL.getInstance().init(context)
            FFmpeg.getInstance().init(context)
        } catch (e: Throwable) {
            // Linkage errors (a class stripped from the release build) come here too.
            Log.e(TAG, "init failed", e)
            throw DownloadError("init", "yt-dlp failed to start: ${e.message ?: e.javaClass.simpleName}")
        }
        ready = true
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun updateNow(context: Context) {
        YoutubeDL.getInstance().updateYoutubeDL(context, YoutubeDL.UpdateChannel.STABLE)
        prefs(context).edit().putLong(LAST_UPDATE, System.currentTimeMillis()).apply()
    }

    /** A failed update is not fatal: the bundled yt-dlp still runs. */
    @Synchronized
    private fun updateIfDue(context: Context) {
        if (System.currentTimeMillis() - prefs(context).getLong(LAST_UPDATE, 0L) <= UPDATE_EVERY_MS) return
        try {
            updateNow(context)
        } catch (e: YoutubeDLException) {
            Log.w(TAG, "yt-dlp not updated: ${e.message}")
        }
    }

    fun version(context: Context): String {
        ensureInit(context)
        val ytdlp = YoutubeDL.getInstance()
        return ytdlp.versionName(context) ?: ytdlp.version(context) ?: "bundled"
    }

    /** Updates yt-dlp now; not while a download uses it. */
    fun update(context: Context): String {
        if (!idle()) throw DownloadError("invalid", "A download is running")
        ensureInit(context)
        try {
            updateNow(context)
        } catch (e: YoutubeDLException) {
            throw DownloadError("init", e.message ?: "Update failed")
        }
        return version(context)
    }

    fun cancelAll() {
        val running = synchronized(jobs) { jobs.values.toList() }
        for (job in running) {
            job.canceled = true
            YoutubeDL.getInstance().destroyProcessById(job.id)
        }
    }

    /** Runs `yt-dlp <args> -P <dir> <source>` and returns the last part of stdout. */
    fun run(
        context: Context,
        id: String,
        source: String,
        dir: String,
        args: List<String>,
        isFile: Boolean,
        onProgress: (Double) -> Unit,
    ): String {
        val job = Job(id)
        synchronized(jobs) {
            if (jobs.containsKey(id)) throw DownloadError("invalid", "This download already runs")
            jobs[id] = job
        }
        percent = -1
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lifeos:ytdlp")
        wake.setReferenceCounted(false)
        val watchdog = Executors.newSingleThreadScheduledExecutor()
        try {
            wake.acquire(TOTAL_MS)
            DownloadService.start(context)
            ensureInit(context)
            updateIfDue(context)
            if (job.canceled) throw DownloadError("canceled", "Canceled")
            // Unpacking and updating do not count as silence.
            job.lastLineAt = SystemClock.elapsedRealtime()
            watchdog.scheduleWithFixedDelay({ watch(job) }, WATCH_MS, WATCH_MS, TimeUnit.MILLISECONDS)
            return execute(job, source, dir, args, isFile, onProgress)
        } finally {
            watchdog.shutdownNow()
            synchronized(jobs) { jobs.remove(id) }
            if (wake.isHeld) wake.release()
            DownloadService.refresh()
        }
    }

    /** Stops a stuck run; also repeats a cancel that came before the process was registered. */
    private fun watch(job: Job) {
        val now = SystemClock.elapsedRealtime()
        if (now - job.lastLineAt > IDLE_MS || now - job.startedAt > TOTAL_MS) job.timedOut = true
        if (job.canceled || job.timedOut) YoutubeDL.getInstance().destroyProcessById(job.id)
    }

    private fun execute(
        job: Job,
        source: String,
        dir: String,
        args: List<String>,
        isFile: Boolean,
        onProgress: (Double) -> Unit,
    ): String {
        val extra = if (isFile) listOf("-P", dir, "--enable-file-urls") else listOf("-P", dir)
        val request = YoutubeDLRequest(source).addCommands(args + extra)
        var lastSent = 0L
        try {
            val response = YoutubeDL.getInstance().execute(request, job.id) { progress, _, _ ->
                val now = SystemClock.elapsedRealtime()
                job.lastLineAt = now
                if (progress >= 0f && (now - lastSent >= PROGRESS_MS || progress >= 100f)) {
                    lastSent = now
                    percent = progress.toInt().coerceIn(0, 100)
                    onProgress(progress.toDouble())
                    DownloadService.refresh()
                }
            }
            if (job.canceled) throw DownloadError("canceled", "Canceled")
            return response.out.takeLast(TAIL)
        } catch (e: DownloadError) {
            throw e
        } catch (e: Exception) {
            // CanceledException, InterruptedException and YoutubeDLException (stderr as the message).
            throw when {
                job.timedOut -> DownloadError("timeout", "yt-dlp stopped responding")
                job.canceled || e is YoutubeDL.CanceledException || e is InterruptedException ->
                    DownloadError("canceled", "Canceled")
                else -> DownloadError("ytdlp", (e.message ?: "yt-dlp failed").takeLast(TAIL))
            }
        }
    }
}

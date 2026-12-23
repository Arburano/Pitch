package app.lifeos.ytdlp

import android.net.Uri
import java.io.File

/** A refused request; the message goes to JS with the code `invalid`. */
internal class InvalidRequest(message: String) : Exception(message)

/**
 * What the WebView may ask for — the same rules as `src/validate.rs` on desktop: an http(s) link
 * or a file of the archive, `<Inbox>/.cache/staging/<name>`, and only the options `ytdlp.ts` builds.
 */
internal object Request {
    private val FLAGS = setOf(
        "--no-playlist", "--no-mtime", "--newline", "--no-colors", "--ignore-config",
        "--ignore-errors", "--write-info-json", "--write-thumbnail", "--write-subs",
        "--write-auto-subs", "--skip-download", "-x",
    )
    private val WORDS = setOf(
        "--socket-timeout", "--retries", "--convert-thumbnails", "--sub-langs", "--sub-format",
        "--convert-subs", "-f", "-S", "--merge-output-format", "--max-filesize", "--audio-format",
    )
    private val OUTPUTS = setOf(
        "media.%(ext)s", "thumbnail:thumb.%(ext)s", "subtitle:subs.%(ext)s", "audio.%(ext)s",
    )
    private const val POSTPROCESSOR = "ExtractAudio:-ac 1 -ar 16000 -b:a 32k"
    private val WORD = Regex("[A-Za-z0-9+*/.,:_-]{1,200}")

    fun checkArgs(args: List<String>) {
        var i = 0
        while (i < args.size) {
            val option = args[i]
            if (option in FLAGS) {
                i += 1
                continue
            }
            val value = args.getOrNull(i + 1)
            val ok = value != null && when (option) {
                "-o" -> value in OUTPUTS
                "--postprocessor-args" -> value == POSTPROCESSOR
                else -> option in WORDS && WORD.matches(value)
            }
            if (!ok) throw InvalidRequest("yt-dlp option not allowed: $option")
            i += 2
        }
        if ("--ignore-config" !in args) throw InvalidRequest("--ignore-config is required")
    }

    /** Only http(s) links to other machines. */
    fun checkUrl(raw: String): String {
        val uri = Uri.parse(raw)
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") {
            throw InvalidRequest("Only http and https links can be downloaded")
        }
        val host = uri.host?.lowercase()?.trim('[', ']').orEmpty()
        val local = host.isEmpty() || host == "localhost" || host.endsWith(".localhost") ||
            host.startsWith("127.") || host == "0.0.0.0" || host == "::1" || host == "::"
        if (local) throw InvalidRequest("Local addresses cannot be downloaded")
        return raw
    }

    /** `<root>/.cache/staging/<name>` → the folder and the archive root it belongs to. */
    fun staging(path: String): Pair<File, File> {
        val dir = File(path).canonicalFile
        val staging = dir.parentFile
        val cache = staging?.parentFile
        val root = cache?.parentFile
        if (root == null || staging.name != "staging" || cache.name != ".cache" || !dir.isDirectory) {
            throw InvalidRequest("The download folder is outside the archive")
        }
        return dir to root
    }

    /** A saved file of the archive as a `file://` URL. */
    fun localFile(root: File, path: String): String {
        val file = File(path).canonicalFile
        if (!file.isFile || !file.path.startsWith(File(root, "items").path + File.separator)) {
            throw InvalidRequest("The file is outside the archive")
        }
        return Uri.fromFile(file).toString()
    }
}

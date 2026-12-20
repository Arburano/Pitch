package app.lifeos.files

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.util.Log
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.FileNotFoundException

private const val TAG = "LifeosFiles"
private const val EXTERNAL_STORAGE = "com.android.externalstorage.documents"
/** Folder the picker opens first (the user can create `LifeOS` there with "New folder"). */
private const val DEFAULT_INITIAL = "Documents/LifeOS"
/** `createDocument` with this type keeps the display name as is (no extension appended). */
private const val OCTET = "application/octet-stream"
private const val RW = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

/**
 * Shared LifeOS folder (docs/workspace/PLAN.md, decision 15): a Storage Access Framework tree
 * the user picks once. The grant is persisted, so files there survive uninstalling the app and
 * the same folder can be granted again after a reinstall.
 *
 * Every file command takes `{tree, path}`: `tree` must be a URI this app holds a read+write
 * grant for, `path` is `/`-separated and relative to it (`..`, `.` and empty segments are
 * refused). Names are matched exactly first, then ignoring case (shared storage is case-insensitive).
 * `@Command`s run on the IPC thread; files are small text notes.
 */
@TauriPlugin
class FilesPlugin(private val activity: Activity) : Plugin(activity) {
    private val resolver: ContentResolver get() = activity.contentResolver

    private class Node(val id: String, val name: String, val isDir: Boolean, val mtime: Long, val size: Long)

    private class BadInput(message: String) : Exception(message)

    // ---------- grants ----------

    private fun granted(): List<Uri> =
        resolver.persistedUriPermissions
            .filter { it.isReadPermission && it.isWritePermission && DocumentsContract.isTreeUri(it.uri) }
            .map { it.uri }

    /** `primary:Documents/LifeOS` → `Documents/LifeOS`; other providers — the display name. */
    private fun nameOf(tree: Uri): String {
        val id = runCatching { DocumentsContract.getTreeDocumentId(tree) }.getOrNull() ?: return tree.toString()
        if (tree.authority == EXTERNAL_STORAGE) {
            val colon = id.indexOf(':')
            val volume = if (colon > 0) id.substring(0, colon) else ""
            val rel = if (colon >= 0) id.substring(colon + 1) else id
            return if (volume == "primary" || volume.isEmpty()) rel.ifEmpty { "/" } else "$volume/$rel"
        }
        return node(tree, id)?.name ?: id
    }

    private fun treeJs(tree: Uri): JSObject {
        val o = JSObject()
        o.put("uri", tree.toString())
        o.put("name", nameOf(tree))
        return o
    }

    @Command
    fun status(invoke: Invoke) {
        val trees = JSArray()
        for (t in granted()) trees.put(treeJs(t))
        val o = JSObject()
        o.put("supported", true)
        o.put("trees", trees)
        invoke.resolve(o)
    }

    /** System folder picker; resolves `{tree: {uri, name}}` or `{tree: null}` when cancelled. */
    @Command
    fun pick(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        intent.addFlags(RW or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
        if (Build.VERSION.SDK_INT >= 26) {
            val initial = invoke.getArgs().optString("initial", DEFAULT_INITIAL).trim('/')
            intent.putExtra(
                DocumentsContract.EXTRA_INITIAL_URI,
                DocumentsContract.buildDocumentUri(EXTERNAL_STORAGE, "primary:$initial"),
            )
        }
        try {
            startActivityForResult(invoke, intent, "picked")
        } catch (e: Exception) {
            Log.w(TAG, "picker not opened: ${e.javaClass.simpleName}")
            invoke.reject("The folder picker could not be opened")
        }
    }

    @ActivityCallback
    private fun picked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        val o = JSObject()
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            // JSONObject drops keys put with a plain null.
            o.put("tree", JSONObject.NULL)
            invoke.resolve(o)
            return
        }
        try {
            resolver.takePersistableUriPermission(uri, RW)
        } catch (e: SecurityException) {
            Log.w(TAG, "grant not persisted: ${e.javaClass.simpleName}")
            invoke.reject("Android did not let the app keep access to this folder")
            return
        }
        o.put("tree", treeJs(uri))
        invoke.resolve(o)
    }

    /** `{uri}` — give the grant back (the files stay where they are). */
    @Command
    fun release(invoke: Invoke) {
        val uri = Uri.parse(invoke.getArgs().getString("uri", "") ?: "")
        runCatching { resolver.releasePersistableUriPermission(uri, RW) }
        invoke.resolve()
    }

    // ---------- paths ----------

    private fun treeOf(invoke: Invoke): Uri {
        val raw = invoke.getArgs().getString("tree", null) ?: throw BadInput("tree is required")
        val uri = Uri.parse(raw)
        if (granted().none { it == uri }) throw BadInput("No access to this folder: choose it again")
        return uri
    }

    private fun segments(path: String?): List<String> {
        val p = (path ?: "").trim('/')
        if (p.isEmpty()) return emptyList()
        val parts = p.split('/')
        if (parts.any { it.isEmpty() || it == "." || it == ".." }) throw BadInput("Bad path: $path")
        return parts
    }

    private fun docUri(tree: Uri, id: String): Uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)

    private val columns = arrayOf(
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_SIZE,
    )

    private fun readNode(c: android.database.Cursor): Node {
        val mime = c.getString(2) ?: ""
        return Node(
            id = c.getString(0),
            name = c.getString(1) ?: "",
            isDir = mime == Document.MIME_TYPE_DIR,
            mtime = if (c.isNull(3)) 0L else c.getLong(3),
            size = if (c.isNull(4)) 0L else c.getLong(4),
        )
    }

    private fun node(tree: Uri, id: String): Node? =
        resolver.query(docUri(tree, id), columns, null, null, null)?.use { c ->
            if (c.moveToFirst()) readNode(c) else null
        }

    private fun children(tree: Uri, parentId: String): List<Node> {
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId)
        val out = ArrayList<Node>()
        resolver.query(uri, columns, null, null, null)?.use { c ->
            while (c.moveToNext()) out.add(readNode(c))
        }
        return out
    }

    private fun child(tree: Uri, parentId: String, name: String): Node? {
        val all = children(tree, parentId)
        return all.firstOrNull { it.name == name } ?: all.firstOrNull { it.name.equals(name, ignoreCase = true) }
    }

    private fun root(tree: Uri): Node =
        node(tree, DocumentsContract.getTreeDocumentId(tree))
            ?: throw FileNotFoundException("The LifeOS folder is gone: choose it again")

    /** Node at `parts` or null when any segment is missing. */
    private fun find(tree: Uri, parts: List<String>): Node? {
        var cur = root(tree)
        for (s in parts) {
            if (!cur.isDir) return null
            cur = child(tree, cur.id, s) ?: return null
        }
        return cur
    }

    /** Folder at `parts`, created with its parents when missing. */
    private fun ensureDir(tree: Uri, parts: List<String>): Node {
        var cur = root(tree)
        for (s in parts) {
            val next = child(tree, cur.id, s)
            cur = when {
                next == null -> {
                    val made = DocumentsContract.createDocument(resolver, docUri(tree, cur.id), Document.MIME_TYPE_DIR, s)
                        ?: throw FileNotFoundException("Could not create folder $s")
                    node(tree, DocumentsContract.getDocumentId(made)) ?: throw FileNotFoundException(s)
                }
                next.isDir -> next
                else -> throw BadInput("Not a folder: $s")
            }
        }
        return cur
    }

    private fun entryJs(n: Node): JSObject {
        val o = JSObject()
        o.put("name", n.name)
        o.put("isDir", n.isDir)
        o.put("mtime", n.mtime)
        o.put("size", n.size)
        return o
    }

    /** Runs a file command; every failure becomes a rejection with a short message (no contents). */
    private fun io(invoke: Invoke, op: String, block: (Uri) -> JSObject?) {
        try {
            val out = block(treeOf(invoke))
            if (out == null) invoke.resolve() else invoke.resolve(out)
        } catch (e: FileNotFoundException) {
            invoke.reject("ENOENT: ${e.message ?: op}")
        } catch (e: BadInput) {
            invoke.reject(e.message)
        } catch (e: Exception) {
            Log.w(TAG, "$op failed: ${e.javaClass.simpleName}")
            invoke.reject("$op failed: ${e.javaClass.simpleName}")
        }
    }

    private fun pathArg(invoke: Invoke, key: String = "path"): List<String> =
        segments(invoke.getArgs().getString(key, ""))

    // ---------- file commands ----------

    /** `{tree, path}` → `{entries: [{name, isDir, mtime, size}]}`; a missing folder lists nothing. */
    @Command
    fun list(invoke: Invoke) = io(invoke, "list") { tree ->
        val dir = find(tree, pathArg(invoke))
        val entries = JSArray()
        if (dir != null && dir.isDir) for (n in children(tree, dir.id)) entries.put(entryJs(n))
        JSObject().apply { put("entries", entries) }
    }

    /** `{tree, path}` → `{exists, isDir, mtime, size}`. */
    @Command
    fun stat(invoke: Invoke) = io(invoke, "stat") { tree ->
        val n = find(tree, pathArg(invoke))
        JSObject().apply {
            put("exists", n != null)
            put("isDir", n?.isDir ?: false)
            put("mtime", n?.mtime ?: 0L)
            put("size", n?.size ?: 0L)
        }
    }

    /** `{tree, path}` → `{text}` (UTF-8). */
    @Command
    fun read(invoke: Invoke) = io(invoke, "read") { tree ->
        val parts = pathArg(invoke)
        val n = find(tree, parts)
        if (n == null || n.isDir) throw FileNotFoundException(parts.joinToString("/"))
        val bytes = resolver.openInputStream(docUri(tree, n.id))?.use { it.readBytes() }
            ?: throw FileNotFoundException(parts.joinToString("/"))
        JSObject().apply { put("text", String(bytes, Charsets.UTF_8)) }
    }

    /** `{tree, path, text}` — creates the file (and missing folders) or truncates and rewrites it. */
    @Command
    fun write(invoke: Invoke) = io(invoke, "write") { tree ->
        val parts = pathArg(invoke)
        if (parts.isEmpty()) throw BadInput("Bad path")
        val text = invoke.getArgs().getString("text", "") ?: ""
        val dir = ensureDir(tree, parts.dropLast(1))
        val name = parts.last()
        val existing = child(tree, dir.id, name)
        if (existing != null && existing.isDir) throw BadInput("A folder has this name: $name")
        val target = if (existing != null) {
            docUri(tree, existing.id)
        } else {
            DocumentsContract.createDocument(resolver, docUri(tree, dir.id), OCTET, name)
                ?: throw FileNotFoundException("Could not create $name")
        }
        // "wt": truncate — plain "w" leaves a tail of a longer old file on some Android versions.
        resolver.openOutputStream(target, "wt")?.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            ?: throw FileNotFoundException(name)
        null
    }

    /** `{tree, path}` — folders with their parents; an existing folder is fine. */
    @Command
    fun mkdir(invoke: Invoke) = io(invoke, "mkdir") { tree ->
        ensureDir(tree, pathArg(invoke))
        null
    }

    /** `{tree, path, recursive}` — a missing entry is fine; a non-empty folder needs `recursive`. */
    @Command
    fun remove(invoke: Invoke) = io(invoke, "remove") { tree ->
        val parts = pathArg(invoke)
        if (parts.isEmpty()) throw BadInput("The LifeOS folder itself cannot be removed")
        val n = find(tree, parts) ?: return@io null
        val recursive = invoke.getArgs().getBoolean("recursive", false)
        if (n.isDir && !recursive && children(tree, n.id).isNotEmpty()) throw BadInput("Folder is not empty")
        if (!DocumentsContract.deleteDocument(resolver, docUri(tree, n.id))) {
            throw FileNotFoundException(parts.joinToString("/"))
        }
        null
    }

    /**
     * `{tree, from, to}` — rename and / or move. Fails when `to` already exists (callers that
     * replace a file remove it first, as the notes module's atomic write does).
     */
    @Command
    fun rename(invoke: Invoke) = io(invoke, "rename") { tree ->
        val from = pathArg(invoke, "from")
        val to = pathArg(invoke, "to")
        if (from.isEmpty() || to.isEmpty()) throw BadInput("Bad path")
        val src = find(tree, from) ?: throw FileNotFoundException(from.joinToString("/"))
        val srcParent = find(tree, from.dropLast(1)) ?: throw FileNotFoundException(from.joinToString("/"))
        val dstParent = ensureDir(tree, to.dropLast(1))
        val newName = to.last()
        val clash = child(tree, dstParent.id, newName)
        // Same document (case-only rename on a case-insensitive volume) is not a clash.
        if (clash != null && clash.id != src.id) throw BadInput("Already exists: ${to.joinToString("/")}")
        var uri = docUri(tree, src.id)
        if (srcParent.id != dstParent.id) {
            // minSdk 24: moveDocument is always there (the provider may still refuse it).
            uri = DocumentsContract.moveDocument(resolver, uri, docUri(tree, srcParent.id), docUri(tree, dstParent.id))
                ?: throw FileNotFoundException("Could not move ${from.joinToString("/")}")
        }
        if (src.name != newName) {
            DocumentsContract.renameDocument(resolver, uri, newName)
                ?: throw FileNotFoundException("Could not rename ${from.joinToString("/")}")
        }
        null
    }
}

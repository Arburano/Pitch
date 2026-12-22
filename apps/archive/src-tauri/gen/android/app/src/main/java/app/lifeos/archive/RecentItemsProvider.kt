package app.lifeos.archive

import android.content.ContentProvider
import android.content.ContentValues
import android.content.pm.PackageManager
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Binder
import android.os.Environment
import android.os.Process
import java.io.File

private const val WORKSPACE = "app.lifeos.workspace"

/**
 * Lets Workspace show what was saved lately (docs/ECOSYSTEM.md, "Archive ↔ Workspace"): other apps
 * cannot open this app's folder. One read-only query, one row with one JSON column.
 *
 * Exported, so [query] checks who asks: only Workspace signed with the same key. A signature
 * `<permission>` is not used: it is granted only if Archive is installed before Workspace.
 */
class RecentItemsProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor? {
        val context = context ?: return null
        // The system verifies that callingPackage belongs to the calling uid.
        val sameKey = context.packageManager.checkSignatures(Binder.getCallingUid(), Process.myUid()) ==
            PackageManager.SIGNATURE_MATCH
        if (callingPackage != WORKSPACE || !sameKey) throw SecurityException("Only Workspace may read this")
        val since = uri.getQueryParameter("since")?.toLongOrNull() ?: return null
        val documents = context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: return null
        val inbox = File(File(documents, "ShareArchive"), "Inbox")
        return MatrixCursor(arrayOf("json"), 1).apply {
            addRow(arrayOf<Any>(RecentItems.read(inbox, since).toString()))
        }
    }

    override fun getType(uri: Uri): String? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException()

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int =
        throw UnsupportedOperationException()

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int =
        throw UnsupportedOperationException()
}

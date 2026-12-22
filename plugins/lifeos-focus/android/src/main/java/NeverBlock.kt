package app.lifeos.focus

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.provider.Telephony
import android.telecom.TelecomManager
import android.util.Log
import android.view.inputmethod.InputMethodManager

/** What this very phone uses for calls, SMS, typing and its home screen: never blocked. */
internal object NeverBlock {
    fun packages(context: Context): Set<String> {
        val pm = context.packageManager
        val out = HashSet(FocusGate.NEVER)
        out.add(context.packageName)
        attempt { out.addAll(resolvers(pm, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME))) }
        attempt { out.addAll(resolvers(pm, Intent(Settings.ACTION_SETTINGS))) }
        attempt { context.getSystemService(TelecomManager::class.java)?.defaultDialerPackage?.let { out.add(it) } }
        attempt { Telephony.Sms.getDefaultSmsPackage(context)?.let { out.add(it) } }
        attempt { out.addAll(keyboards(context)) }
        return out
    }

    fun keyboards(context: Context): Set<String> =
        context.getSystemService(InputMethodManager::class.java)?.inputMethodList.orEmpty().map { it.packageName }.toSet()

    /** Apps that open any web page: blocking one blocks the whole browser. */
    fun browsers(pm: PackageManager): Set<String> = resolvers(
        pm,
        Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).addCategory(Intent.CATEGORY_BROWSABLE),
        PackageManager.MATCH_ALL,
    )

    private fun resolvers(pm: PackageManager, intent: Intent, flags: Int = 0): Set<String> =
        pm.queryIntentActivities(intent, flags).mapNotNull { it.activityInfo?.packageName }.toSet()

    /** One system service that refuses must not shorten the rest of the list. */
    private fun attempt(block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            Log.w(TAG, "never-block list: ${e.javaClass.simpleName}")
        }
    }
}

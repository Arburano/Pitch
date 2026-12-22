package app.lifeos.focus

/**
 * Decisions of the service that need no Android classes (tested on the JVM): which app is in
 * front, what must never get the window, and how long «Close» holds.
 */
internal object FocusGate {
    /**
     * Never covered by the window, whatever the settings say. Twin of `NEVER_BLOCK` in
     * modules/workspace/src/focus.ts (checked against `fixtures/never-block.json`); the current
     * home screen, dialer, SMS app and keyboards are added on the phone (`NeverBlock.packages`).
     */
    val NEVER = setOf(
        // Workspace itself.
        "app.lifeos.workspace",
        // System UI and settings: the way out must stay open.
        "android",
        "com.android.systemui",
        "com.android.settings",
        "com.samsung.android.lool",
        "com.miui.securitycenter",
        "com.android.intentresolver",
        // Calls, emergency, SMS.
        "com.android.phone",
        "com.android.server.telecom",
        "com.android.incallui",
        "com.android.dialer",
        "com.google.android.dialer",
        "com.samsung.android.dialer",
        "com.samsung.android.incallui",
        "com.android.emergency",
        "com.android.cellbroadcastreceiver",
        "com.google.android.cellbroadcastreceiver",
        "com.google.android.apps.safetyhub",
        "com.sec.android.app.safetyassistance",
        "com.android.mms",
        "com.android.messaging",
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        // Installer and permissions.
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.miui.packageinstaller",
        "com.samsung.android.packageinstaller",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        // Common home screens.
        "com.android.launcher3",
        "com.google.android.apps.nexuslauncher",
        "com.sec.android.app.launcher",
        "com.miui.home",
        "com.mi.android.globallauncher",
        // Common keyboards.
        "com.google.android.inputmethod.latin",
        "com.samsung.android.honeyboard",
        "com.touchtype.swiftkey",
    )

    /** Screens over an app (permission prompts, «share with»): the app below is still in front. */
    val OVER_APPS = setOf(
        "android",
        "com.android.systemui",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.intentresolver",
    )

    /** «Close»: the window comes back after this long, if the app is still (or again) open. */
    const val CLOSE_MS = 10 * 60_000L

    /** The app in front after [resumed] activities (oldest first); [current] when nothing changed. */
    fun front(current: String?, resumed: List<String>): String? =
        resumed.lastOrNull { it !in OVER_APPS } ?: current

    /**
     * Whether the window stays closed. «Close» holds for that app and that task only: another
     * chosen app or the next task shows it at once. A press "in the future" means that the clock
     * was moved back, and does not count.
     */
    fun closed(presses: List<Press>, pkg: String, taskId: String, now: Long): Boolean =
        presses.any { it.pkg == pkg && it.taskId == taskId && now - it.at in 0 until CLOSE_MS }
}

/** One press of «Close» in the window. */
internal class Press(val at: Long, val pkg: String, val taskId: String, val title: String)

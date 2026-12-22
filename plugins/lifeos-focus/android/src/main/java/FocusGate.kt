package app.lifeos.focus

/**
 * Decisions of the service that need no Android classes (tested on the JVM): which app is in
 * front, what must never be blocked, and how not to fall into a loop with the blocked app.
 */
internal object FocusGate {
    /**
     * Never blocked, whatever the settings say. Twin of `NEVER_BLOCK` in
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

    /** Windows drawn over an app: the shade, dialogs of the system. The app below is still in front. */
    val OVER_APPS = setOf(
        "android",
        "com.android.systemui",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.intentresolver",
    )

    /**
     * The app in front after a window of [pkg] appeared. A window of a chosen app that is not an
     * activity (a chat bubble over another app) does not mean the app was opened; any other
     * unknown window is taken as "some other app": in doubt nothing is blocked.
     */
    fun foreground(
        current: String?,
        pkg: String,
        isActivity: Boolean,
        chosen: Set<String>,
        overApps: Set<String>,
    ): String? = when {
        pkg in overApps -> current
        isActivity -> pkg
        pkg in chosen -> current
        else -> pkg
    }
}

internal enum class StubAct { NONE, SHOW, HOME }

/**
 * Keeps the screen over a blocked app from blinking: while a launch is on its way nothing is
 * launched again; an app that fights back, or a phone that refuses to show the screen, is left
 * for the home screen instead.
 */
internal class StubGate {
    private var launchedAt = Long.MIN_VALUE / 2
    private val launches = ArrayDeque<Long>()

    /** Launches since the screen was really seen. */
    private var unseen = 0

    fun seen() {
        unseen = 0
    }

    /**
     * @param visible the screen is shown for this app now
     * @param split it is shown in split screen
     * @param opened a window of the blocked app has just come to the front
     */
    fun decide(now: Long, visible: Boolean, split: Boolean, opened: Boolean): StubAct {
        val age = now - launchedAt
        if (visible) {
            // The other half of the split screen is the blocked app, and the owner went on using it.
            return if (split && opened && age > SETTLE_MS) home() else StubAct.NONE
        }
        // The clock may have been moved back: then the launch is not "on its way".
        if (age in 0 until SETTLE_MS) return StubAct.NONE
        launches.removeAll { now - it !in 0 until WINDOW_MS }
        if (unseen >= MAX_UNSEEN || launches.size >= MAX_LAUNCHES) return home()
        launchedAt = now
        launches.addLast(now)
        unseen++
        return StubAct.SHOW
    }

    private fun home(): StubAct {
        launches.clear()
        unseen = 0
        return StubAct.HOME
    }

    companion object {
        /** How long a launch may take before it counts as refused. */
        const val SETTLE_MS = 1_500L
        private const val WINDOW_MS = 10_000L
        private const val MAX_LAUNCHES = 4
        private const val MAX_UNSEEN = 2
    }
}

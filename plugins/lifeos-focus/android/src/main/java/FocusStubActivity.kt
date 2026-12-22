package app.lifeos.focus

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import app.lifeos.notify.ShadeState
import java.util.TimeZone

/**
 * The screen over a blocked app: the current task and the ways out. Plain views, no WebView, so it
 * appears at once with Workspace killed. An activity, not an overlay window: calls, the lock screen
 * and system dialogs stay above it, and it goes away with the process.
 *
 * Back leads to the home screen, never to the blocked app.
 */
class FocusStubActivity : Activity() {
    companion object {
        private const val EXTRA_PKG = "app.lifeos.focus.PKG"

        /** The screen between `onStart` and `onStop`. Main thread only, as everything here. */
        private var shown: FocusStubActivity? = null

        /** The app it covers now; null — not on screen. */
        val pkg: String? get() = shown?.blocked

        /** `isInMultiWindowMode`: the blocked app may be in the other half. */
        val split: Boolean get() = shown?.isInMultiWindowMode == true

        fun covers(pkg: String?): Boolean = pkg != null && pkg == this.pkg

        fun intent(context: Context, pkg: String): Intent =
            Intent(context, FocusStubActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                .putExtra(EXTRA_PKG, pkg)

        /** The task is over (or blocking was turned off): show the app underneath again. */
        fun close() {
            shown?.finishAndRemoveTask()
        }

        fun refresh() {
            shown?.render()
        }
    }

    private var blocked: String? = null
    private var confirming = false

    /** What is drawn now, to redraw only when it changed (a tap must not lose its button). */
    private var drawn = ""
    private lateinit var content: LinearLayout
    private var back: OnBackInvokedCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        blocked = intent.getStringExtra(EXTRA_PKG)
        content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        setContentView(frame())
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 16+ no longer calls onBackPressed for apps that target it.
            val callback = OnBackInvokedCallback { goHome() }
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
            back = callback
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        blocked = intent.getStringExtra(EXTRA_PKG)
        confirming = false
        render()
    }

    override fun onStart() {
        super.onStart()
        shown = this
        // Restored by the system without the service (turned off, process restarted): not needed.
        if (!FocusService.running) finishAndRemoveTask() else render()
        FocusService.recheck()
    }

    override fun onStop() {
        super.onStop()
        if (shown === this) shown = null
        // Screen off or locked: stay, so the blocked app does not flash after unlocking.
        val awake = getSystemService(PowerManager::class.java)?.isInteractive != false
        val locked = getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true
        if (awake && !locked && !isFinishing) finishAndRemoveTask()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 33) back?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        if (shown === this) shown = null
        super.onDestroy()
    }

    @Deprecated("Android 13-15 without the opt-in to predictive back still call it")
    @Suppress("DEPRECATION")
    override fun onBackPressed() = goHome()

    /** The home screen comes first; `onStop` then closes this one, so the app never shows through. */
    private fun goHome() {
        FocusService.left()
        open(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun openTask(taskId: String) {
        val intent = ShadeState.openTask(this, taskId) ?: return goHome()
        FocusService.left()
        open(intent)
    }

    private fun open(intent: Intent) {
        try {
            startActivity(intent)
        } catch (e: Exception) {
            Log.w(TAG, "could not leave the screen: ${e.javaClass.simpleName}")
            finishAndRemoveTask()
        }
    }

    // ---------- content ----------

    private fun render() {
        val pkg = blocked
        val now = System.currentTimeMillis()
        val task = try {
            FocusRule.at(ShadeState.read(this), FocusStore.local(this), now).task
        } catch (e: Exception) {
            Log.w(TAG, "no task to show: ${e.javaClass.simpleName}")
            null
        }
        if (task == null || pkg == null) {
            finishAndRemoveTask()
            return
        }
        val key = listOf(pkg, task.taskId, task.name, task.time, task.byTimer, task.extraLeft, confirming).joinToString("|")
        if (key == drawn) return
        drawn = key
        content.removeAllViews()

        val now1 = if (task.time != null) label("now").fill("time" to task.time) else label("nowTimer")
        text(now1, 16f, R.color.lifeos_focus_accent, bold = true)
        text(task.name, 26f, R.color.lifeos_focus_text, bold = true, top = 8)
        text(label("blocked").fill("app" to appLabel(this, pkg)), 16f, R.color.lifeos_focus_text_variant, top = 12)

        if (confirming) {
            text(label("offAsk"), 16f, R.color.lifeos_focus_text, top = 28)
            button(label("offYes"), primary = true, top = 16) {
                save { FocusStore.turnOff(this, task.taskId, today()) }
            }
            button(label("offNo"), primary = false, top = 10) {
                confirming = false
                render()
            }
            return
        }
        button(label("openTask"), primary = true, top = 28) { openTask(task.taskId) }
        button(label("home"), primary = false, top = 10) { goHome() }
        if (task.extraLeft > 0) {
            button(label("extra").fill("n" to task.extraLeft), primary = false, top = 10) {
                save { FocusStore.extra(this, task.taskId, today(), System.currentTimeMillis()) }
            }
        }
        button(label("off"), primary = false, top = 10) {
            confirming = true
            render()
        }
    }

    /** The day of the exception in the time zone of the plan, as [FocusRule] compares it. */
    private fun today(): String {
        val id = ShadeState.read(this).optJSONObject("day")?.optString("timeZone").orEmpty()
        return FocusRule.dateOf(System.currentTimeMillis(), ShadeState.zone(id) ?: TimeZone.getDefault())
    }

    /** Saves the exception and lets the owner into the app; if it cannot be saved, lets him in too. */
    private fun save(block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            Log.e(TAG, "exception not saved: ${e.javaClass.simpleName}")
        }
        finishAndRemoveTask()
        FocusService.recheck()
    }

    private fun label(key: String) = FocusStore.label(this, key)

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    /** Centred column, at most 420dp wide, scrollable in landscape and with a large font. */
    private fun frame(): View {
        val column = FrameLayout(this).apply {
            addView(
                content,
                FrameLayout.LayoutParams(
                    minOf(dp(420), resources.displayMetrics.widthPixels - dp(48)),
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER,
                ),
            )
            setPadding(0, dp(24), 0, dp(24))
        }
        return ScrollView(this).apply {
            setBackgroundColor(getColor(R.color.lifeos_focus_bg))
            isFillViewport = true
            addView(column, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            // Edge-to-edge is forced on Android 15+: keep clear of the bars and the camera cutout.
            setOnApplyWindowInsetsListener { v, insets ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    v.setPadding(i.left, i.top, i.right, i.bottom)
                }
                insets
            }
        }
    }

    /** Rotation and split screen come here (`configChanges`): the column width depends on them. */
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        (content.parent as? ViewGroup)?.removeView(content)
        setContentView(frame())
    }

    private fun margins(top: Int) =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            .apply { topMargin = dp(top) }

    private fun text(value: String, size: Float, color: Int, bold: Boolean = false, top: Int = 0) {
        content.addView(
            TextView(this).apply {
                text = value
                setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
                setTextColor(getColor(color))
                if (bold) typeface = Typeface.DEFAULT_BOLD
            },
            margins(top),
        )
    }

    private fun button(value: String, primary: Boolean, top: Int, onClick: () -> Unit) {
        val shape = GradientDrawable().apply {
            cornerRadius = dp(26).toFloat()
            setColor(getColor(if (primary) R.color.lifeos_focus_accent else R.color.lifeos_focus_surface))
        }
        content.addView(
            Button(this).apply {
                text = value
                isAllCaps = false
                stateListAnimator = null
                minHeight = dp(52)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                setTextColor(getColor(if (primary) R.color.lifeos_focus_on_accent else R.color.lifeos_focus_text))
                background = RippleDrawable(ColorStateList.valueOf(getColor(R.color.lifeos_focus_text_variant)), shape, null)
                setOnClickListener { onClick() }
            },
            margins(top),
        )
    }
}

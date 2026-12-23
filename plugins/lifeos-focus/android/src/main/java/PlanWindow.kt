package app.lifeos.focus

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Today's plan over the app the owner has just opened. Plain views, no WebView, so it appears with
 * Workspace closed. The app underneath keeps running and is dimly visible.
 *
 * Not focusable: Back and Home act on that app as usual, and leaving it takes the window away.
 * Main thread only.
 */
internal class PlanWindow(private val service: FocusService) {
    class Content(val pkg: String, val task: FocusRule.Task, val rows: List<FocusRule.Row>, val timerOn: Boolean) {
        /** Redrawn only when this changes: a tap must not lose its button, nor the list its place. */
        val key: String =
            listOf(pkg, task.taskId, task.name, task.time, task.extraLeft, timerOn).joinToString("|") +
                rows.joinToString("|") { "${it.time} ${it.name} ${it.done} ${it.current}" }
    }

    private companion object {
        /** Taps meant for the app underneath must not hit a button that has just appeared there. */
        const val GUARD_MS = 700L
        const val WIDTH_DP = 420
    }

    private val manager = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var root: FrameLayout? = null
    private var content: Content? = null
    private var shownAt = 0L

    /** The app it covers now; null — not on screen. */
    val pkg: String? get() = if (root == null) null else content?.pkg

    /** false — the system refused to show it. */
    fun show(next: Content): Boolean {
        val old = content
        val view = root
        content = next
        if (view != null) {
            if (old?.key != next.key) draw(view, next)
            return true
        }
        val fresh = FrameLayout(service)
        fresh.setBackgroundColor(service.getColor(R.color.lifeos_focus_scrim))
        fresh.setOnApplyWindowInsetsListener { v, insets ->
            val gap = dp(16)
            if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                v.setPadding(i.left + gap, i.top + gap, i.right + gap, i.bottom + gap)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(
                    insets.systemWindowInsetLeft + gap,
                    insets.systemWindowInsetTop + gap,
                    insets.systemWindowInsetRight + gap,
                    insets.systemWindowInsetBottom + gap,
                )
            }
            insets
        }
        draw(fresh, next)
        return try {
            manager.addView(fresh, params())
            root = fresh
            shownAt = SystemClock.uptimeMillis()
            true
        } catch (e: RuntimeException) {
            // BadTokenException / SecurityException: «Display over other apps» was taken back.
            Log.w(TAG, "the window was not shown: ${e.javaClass.simpleName}")
            content = null
            false
        }
    }

    fun hide() {
        val view = root ?: return
        root = null
        content = null
        try {
            manager.removeViewImmediate(view)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "the window was already gone")
        }
    }

    /** Rotation, font size, split screen. */
    fun rebuild() {
        val view = root ?: return
        content?.let { draw(view, it) }
    }

    private fun params(): WindowManager.LayoutParams {
        @Suppress("DEPRECATION")
        val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE
        return WindowManager.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            // The dim goes under the bars; the content keeps clear of them by insets.
            if (Build.VERSION.SDK_INT >= 30) {
                fitInsetsTypes = 0
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
            }
            title = "Workspace plan"
        }
    }

    // ---------- content ----------

    private fun draw(root: FrameLayout, c: Content) {
        root.removeAllViews()
        val card = LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(20))
            background = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(service.getColor(R.color.lifeos_focus_bg))
            }
        }
        val list = LinearLayout(service).apply { orientation = LinearLayout.VERTICAL }
        val now = c.task.time?.let { label("now").fill("time" to it) } ?: label("nowTimer")
        list.addView(text(now, 15f, R.color.lifeos_focus_accent_text, bold = true))
        list.addView(text(c.task.name, 24f, R.color.lifeos_focus_text, bold = true), margins(top = 4))
        list.addView(text(label("opened").fill("app" to appLabel(service, c.pkg)), 14f, R.color.lifeos_focus_text_variant), margins(top = 4))
        if (c.rows.isNotEmpty()) {
            list.addView(text(label("plan"), 14f, R.color.lifeos_focus_text_variant, bold = true), margins(top = 18))
            for (row in c.rows) list.addView(row(row), margins(top = 10))
        }
        // The list gives way (and scrolls) when the screen is low; the buttons always stay.
        card.addView(
            ScrollView(service).apply { addView(list) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        val start = button(label(if (c.timerOn) "openTask" else "start"), primary = true) { service.onOpen(c.task, !c.timerOn) }
        card.addView(pair(start, button(label("complete")) { service.onComplete(c.task) }), margins(top = 18))
        val close = button(label("close")) { service.onClose(c.pkg, c.task) }
        val extra = if (c.task.extraLeft > 0) button(label("extra").fill("n" to c.task.extraLeft)) { service.onExtra(c.task) } else null
        card.addView(if (extra == null) pair(close) else pair(extra, close), margins(top = 8))

        val width = minOf(dp(WIDTH_DP), service.resources.displayMetrics.widthPixels - dp(32))
        root.addView(card, FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    }

    private fun row(r: FocusRule.Row): View {
        val color = when {
            r.current -> R.color.lifeos_focus_accent_text
            r.done -> R.color.lifeos_focus_text_variant
            else -> R.color.lifeos_focus_text
        }
        return LinearLayout(service).apply {
            orientation = LinearLayout.HORIZONTAL
            // One phrase for a screen reader: the strike-through is not read out.
            contentDescription = listOf(r.time, r.name, if (r.done) label("done") else "").filter { it.isNotEmpty() }.joinToString(", ")
            addView(
                text(if (r.done) "✓" else r.time, 15f, color),
                LinearLayout.LayoutParams(dp(64), ViewGroup.LayoutParams.WRAP_CONTENT),
            )
            addView(
                text(r.name, 15f, color, bold = r.current).apply {
                    if (r.done) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
                },
                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
            )
        }
    }

    private fun pair(vararg buttons: Button) = LinearLayout(service).apply {
        orientation = LinearLayout.HORIZONTAL
        buttons.forEachIndexed { i, b ->
            // MATCH_PARENT: when one label wraps, both buttons stay the same height.
            addView(b, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { if (i > 0) marginStart = dp(8) })
        }
    }

    private fun label(key: String) = FocusStore.label(service, key)

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), service.resources.displayMetrics).toInt()

    private fun margins(top: Int) =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            .apply { topMargin = dp(top) }

    private fun text(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(service).apply {
        text = value
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        setTextColor(service.getColor(color))
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun button(value: String, primary: Boolean = false, onClick: () -> Unit) = Button(service).apply {
        text = value
        isAllCaps = false
        stateListAnimator = null
        minHeight = dp(52)
        minimumHeight = dp(52)
        setPadding(dp(8), dp(6), dp(8), dp(6))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        setTextColor(service.getColor(if (primary) R.color.lifeos_focus_on_accent else R.color.lifeos_focus_text))
        val shape = GradientDrawable().apply {
            cornerRadius = dp(26).toFloat()
            setColor(service.getColor(if (primary) R.color.lifeos_focus_accent else R.color.lifeos_focus_surface))
        }
        background = RippleDrawable(ColorStateList.valueOf(service.getColor(R.color.lifeos_focus_text_variant)), shape, null)
        setOnClickListener { if (SystemClock.uptimeMillis() - shownAt >= GUARD_MS) onClick() }
    }
}

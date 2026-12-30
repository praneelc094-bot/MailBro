package com.praneelstg.heymail.wakeword

import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/** The card that says "Unlock to talk" on a locked phone, and "Listening…" once it's unlocked. */
class WakePopupActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private lateinit var keyguard: KeyguardManager
  private lateinit var title: TextView
  private lateinit var text: TextView
  private var ready = false
  private var visible = false
  private var watching = false

  /** Also hears about a fingerprint or face, which don't go through [askToUnlock]. */
  private val unlocked = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = carryOn()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!WakePopup.opened(this)) {
      finish()
      return
    }
    keyguard = getSystemService(KeyguardManager::class.java)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
          WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
      )
    }
    setContentView(card())

    val filter = IntentFilter(Intent.ACTION_USER_PRESENT)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(unlocked, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(unlocked, filter)
    }
    watching = true

    if (locked()) {
      show("Hey Mail", "Unlock your phone to talk.")
      // First a moment to see why the phone lit up. Then Android asks for the PIN or password.
      main.postDelayed({ askToUnlock() }, READ_FIRST_MS)
      main.postDelayed({ if (!ready) leave() }, UNLOCK_TIMEOUT_MS)
    } else {
      carryOn()
    }
  }

  override fun onStart() {
    super.onStart()
    visible = true
  }

  override fun onResume() {
    super.onResume()
    if (watching && !locked()) carryOn()
  }

  override fun onStop() {
    super.onStop()
    visible = false
    // Locked again, or another app was opened. Unlocking can also hide it for an instant, so wait and see.
    if (ready) main.postDelayed({ if (!visible) leave() }, HIDDEN_MS)
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    if (watching) unregisterReceiver(unlocked)
    WakePopup.left(this)
    super.onDestroy()
  }

  @Deprecated("Still called for the back button, as long as nothing else handles it")
  override fun onBackPressed() = leave()

  fun show(newTitle: String, newText: String) {
    title.text = newTitle
    text.text = newText
  }

  private fun leave() {
    WakePopup.left(this)
    finish()
  }

  private fun locked() = keyguard.isKeyguardLocked || keyguard.isDeviceLocked

  /** The phone is unlocked: on to listening. */
  private fun carryOn() {
    if (ready || isFinishing) return
    ready = true
    show("One moment…", "")
    WakePopup.unlocked(this)
  }

  private fun askToUnlock() {
    if (ready || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    keyguard.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
      override fun onDismissSucceeded() = carryOn()
    })
  }

  private fun card(): View {
    fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    title = TextView(this).apply {
      textSize = 20f
      setTextColor(Color.rgb(17, 17, 17))
    }
    text = TextView(this).apply {
      textSize = 16f
      setTextColor(Color.rgb(68, 68, 68))
      setPadding(0, dp(6), 0, 0)
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_NONE // a screen reader would talk into the microphone
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24), dp(20), dp(24), dp(24))
      background = GradientDrawable().apply {
        setColor(Color.WHITE)
        cornerRadius = dp(24).toFloat()
      }
      addView(title)
      addView(text)
      // On a locked phone, a tap goes straight to the PIN or password.
      setOnClickListener { askToUnlock() }
    }
    val holder = FrameLayout(this).apply {
      setPadding(dp(16), dp(16), dp(16), dp(16))
      addView(card, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
    }
    return FrameLayout(this).apply {
      fitsSystemWindows = true // keeps the card clear of the navigation bar
      addView(holder, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
      setOnClickListener { leave() }
    }
  }

  private companion object {
    const val READ_FIRST_MS = 1200L
    const val UNLOCK_TIMEOUT_MS = 30_000L
    const val HIDDEN_MS = 800L
  }
}

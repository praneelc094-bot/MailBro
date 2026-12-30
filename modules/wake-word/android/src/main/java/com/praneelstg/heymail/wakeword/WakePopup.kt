package com.praneelstg.heymail.wakeword

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log

/**
 * The popup that appears on "Hey Mail" while the app is off the screen. On a locked phone it
 * asks to unlock first. Everything here runs on the main thread.
 */
internal object WakePopup {
  /** The phone is unlocked and the popup is showing. */
  const val READY = "ready"
  /** Closed, or not unlocked in time. */
  const val DISMISSED = "dismissed"
  /** "Display over other apps" is off. */
  const val NOT_ALLOWED = "notAllowed"
  /** Android didn't open it, although it's allowed. Some phone makers have a switch of their own. */
  const val BLOCKED = "blocked"

  private const val TAG = "HeyMailWakePopup"
  private const val OPEN_TIMEOUT_MS = 5000L

  private val main = Handler(Looper.getMainLooper())
  private var activity: WakePopupActivity? = null
  private var answer: ((String) -> Unit)? = null
  private val giveUp = Runnable { settle(BLOCKED) }

  /** The user closed the popup after it was ready. */
  var onClosed: (() -> Unit)? = null

  fun allowed(context: Context): Boolean = Settings.canDrawOverlays(context)

  /** Show the popup. [done] is called once: when the phone is unlocked, or when that won't happen. */
  fun open(context: Context, done: (String) -> Unit) {
    close()
    if (!allowed(context)) return done(NOT_ALLOWED)
    answer = done
    main.postDelayed(giveUp, OPEN_TIMEOUT_MS)
    try {
      context.startActivity(Intent(context, WakePopupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (error: RuntimeException) {
      Log.w(TAG, "Couldn't open", error)
      settle(BLOCKED)
    }
  }

  fun update(title: String, text: String) {
    activity?.show(title, text)
  }

  /** Bring the app itself to the front, in place of the popup. */
  fun openApp(context: Context) {
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { (activity ?: context).startActivity(it) }
    close()
  }

  /** Take the popup away, without telling anyone: whoever calls this knows. */
  fun close() {
    val old = activity
    activity = null
    settle(DISMISSED)
    old?.finish()
  }

  /** False if nobody is waiting for the popup any more. */
  fun opened(by: WakePopupActivity): Boolean {
    if (answer == null) return false
    main.removeCallbacks(giveUp)
    activity = by
    return true
  }

  fun unlocked(by: WakePopupActivity) {
    if (activity !== by) return
    WakeWord.service?.chime()
    settle(READY)
  }

  /** Closed by the user, by locking the phone, or because it took too long. */
  fun left(by: WakePopupActivity) {
    if (activity !== by) return
    activity = null
    if (answer != null) settle(DISMISSED) else onClosed?.invoke()
  }

  private fun settle(result: String) {
    main.removeCallbacks(giveUp)
    val done = answer
    answer = null
    done?.invoke(result)
  }
}

package com.praneelstg.heymail.wakeword

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.json.JSONObject

private class WakeWordException(message: String) : CodedException(message)

/** Turns listening for "Hey Mail" on and off. Used by src/voice/wake.ts. */
class WakeWordModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw WakeWordException("The app isn't ready yet.")

  override fun definition() = ModuleDefinition {
    Name("HeyMailWakeWord")

    Events("onStopped", "onPopupClosed")

    OnCreate {
      WakeWord.paused = false
      WakeWord.onWake = { runWakeTask() }
      WakeWord.onStopped = { error -> sendEvent("onStopped", mapOf("error" to error)) }
      WakePopup.onClosed = { sendEvent("onPopupClosed", emptyMap<String, Any?>()) }
    }

    OnDestroy {
      // The JavaScript that answers is gone (closed or reloaded), so listening would be pointless.
      WakeWord.onWake = null
      WakeWord.onStopped = null
      WakePopup.onClosed = null
      Handler(Looper.getMainLooper()).post { WakePopup.close() }
      appContext.reactContext?.let { it.stopService(Intent(it, WakeWordService::class.java)) }
    }

    Function("isRunning") {
      WakeWord.service != null
    }

    // Only works while the app is on screen: an Android rule for using the microphone.
    AsyncFunction("start") {
      if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        throw WakeWordException("Hey Mail isn't allowed to use the microphone.")
      }
      val intent = Intent(context, WakeWordService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      Unit
    }

    AsyncFunction("stop") {
      context.stopService(Intent(context, WakeWordService::class.java))
      Unit
    }

    // Resolves when the microphone is free.
    AsyncFunction("pause") {
      WakeWord.paused = true
      WakeWord.service?.hush()
      Unit
    }

    AsyncFunction("resume") {
      WakeWord.paused = false
      WakeWord.service?.listen()
      Unit
    }

    Function("canShowPopup") {
      WakePopup.allowed(context)
    }

    // Android's switch for "Display over other apps".
    AsyncFunction("openPopupSettings") {
      context.startActivity(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
      Unit
    }

    // Resolves once the phone is unlocked, or when that won't happen; see WakePopup for the answers.
    AsyncFunction("openPopup") { promise: Promise ->
      WakePopup.open(context) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("updatePopup") { title: String, text: String ->
      WakePopup.update(title, text)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openApp") {
      WakePopup.openApp(context)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("closePopup") {
      WakePopup.close()
    }.runOnQueue(Queues.MAIN)

    // How far this phone's scores for a test recording are from those in training. Should be nearly 0.
    AsyncFunction("selfTest") {
      selfTest()
    }
  }

  /**
   * Run the conversation as a background task: without one, JavaScript timers stand still
   * while the app is off the screen.
   */
  private fun runWakeTask(): Boolean {
    val react = appContext.reactContext as? ReactContext ?: return false
    if (!react.hasActiveReactInstance()) return false
    HeadlessJsTaskContext.getInstance(react)
      .startTask(HeadlessJsTaskConfig("HeyMailWake", Arguments.createMap(), 0, true))
    return true
  }

  private fun selfTest(): Double {
    val read = { name: String -> context.assets.open("${Detector.ASSETS}/$name").use { it.readBytes() } }
    val expected = JSONObject(String(read("selftest.json"))).getJSONArray("scores")
    val wav = read("selftest.wav")
    val sound = ByteBuffer.wrap(wav, WAV_HEADER, wav.size - WAV_HEADER).slice().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    val chunk = ShortArray(Detector.CHUNK)
    return Detector(context).use { detector ->
      (0 until expected.length()).maxOf { i ->
        sound.get(chunk)
        abs(detector.score(chunk) - expected.getDouble(i))
      }
    }
  }

  private companion object {
    const val WAV_HEADER = 44
  }
}

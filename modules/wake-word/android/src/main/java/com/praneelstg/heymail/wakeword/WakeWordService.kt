package com.praneelstg.heymail.wakeword

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log

/**
 * Listens for "Hey Mail" while the app is in the background or the screen is off, with a
 * notification that shows it and can stop it. Sound is checked in memory and then forgotten:
 * it is never stored or sent anywhere.
 */
class WakeWordService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private var wakeLock: PowerManager.WakeLock? = null
  private var ears: Ears? = null

  override fun onBind(intent: Intent?): IBinder? = null

  @SuppressLint("WakelockTimeout") // held for exactly as long as the user wants it to listen
  override fun onCreate() {
    super.onCreate()
    WakeWord.service = this
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HeyMail:WakeWord")
      .apply { acquire() }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      end(null)
      return START_NOT_STICKY
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        startForeground(NOTIFICATION_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      } else {
        startForeground(NOTIFICATION_ID, notification())
      }
    } catch (error: Exception) {
      Log.w(TAG, "Couldn't start", error)
      end("Android didn't allow listening in the background.")
      return START_NOT_STICKY
    }
    if (!WakeWord.paused) listen()
    // Android only lets an app that is on screen start using the microphone, so it can't restart this by itself.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    ears?.finish()
    ears = null
    wakeLock?.release()
    wakeLock = null
    if (WakeWord.service === this) WakeWord.service = null
    super.onDestroy()
  }

  /** The app was swiped out of the recent apps, which should end this. The popup going away should not. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (rootIntent?.component?.className != WakePopupActivity::class.java.name) stopSelf()
  }

  /** Start listening, unless it already is. */
  @Synchronized
  fun listen() {
    if (ears == null) ears = Ears().also { it.start() }
  }

  /** Stop listening, and wait until the microphone is free. The notification stays. */
  fun hush() {
    val old = synchronized(this) { ears.also { ears = null } } ?: return
    old.finish()
    old.join(RELEASE_TIMEOUT_MS)
  }

  private fun end(error: String?) {
    WakeWord.onStopped?.invoke(error)
    stopSelf()
  }

  private fun heard(by: Ears) {
    // Paused, stopped or restarted in the meantime.
    if (WakeWord.service !== this || !synchronized(this) { (ears === by).also { if (it) ears = null } }) return
    WakeWord.paused = true
    // A locked phone stays quiet: the popup lights up the screen instead, and chimes once it's unlocked.
    if (!getSystemService(KeyguardManager::class.java).isKeyguardLocked) chime()
    if (WakeWord.onWake?.invoke() != true) {
      WakeWord.paused = false
      listen()
    }
  }

  /** A short sound that says "I'm listening". */
  fun chime() {
    try {
      val tone = ToneGenerator(AudioManager.STREAM_MUSIC, CHIME_VOLUME)
      tone.startTone(ToneGenerator.TONE_PROP_ACK)
      main.postDelayed({ tone.release() }, CHIME_MS)
    } catch (error: RuntimeException) {
      Log.w(TAG, "No chime", error) // the phone has no free audio track; carry on without it
    }
  }

  /** One stretch of listening. It owns the microphone and the models, and frees both when it ends. */
  private inner class Ears : Thread("HeyMailWakeWord") {
    @Volatile
    private var active = true

    fun finish() {
      active = false
      interrupt()
    }

    override fun run() {
      try {
        val woken = Detector(this@WakeWordService).use { waitForWakeWord(it) }
        if (woken) main.post { heard(this) }
      } catch (error: InterruptedException) {
        // Asked to stop.
      } catch (error: Throwable) {
        // Also errors, such as a missing native library: this must never take the app down.
        Log.e(TAG, "Listening failed", error)
        if (active) main.post { end("Listening for “Hey Mail” stopped working: ${error.message}") }
      }
    }

    /** True once "Hey Mail" is heard, false when asked to stop. */
    private fun waitForWakeWord(detector: Detector): Boolean {
      val chunk = ShortArray(Detector.CHUNK)
      while (active) {
        val microphone = openMicrophone()
        if (microphone != null) {
          try {
            detector.reset()
            while (active && microphone.fill(chunk)) {
              if (detector.score(chunk) >= detector.threshold) return active
            }
          } finally {
            microphone.release()
          }
        }
        // Another app has the microphone, or took it. Try again shortly.
        if (active) sleep(RETRY_MS)
      }
      return false
    }

    @SuppressLint("MissingPermission") // checked before the service is started
    private fun openMicrophone(): AudioRecord? {
      val smallest = AudioRecord.getMinBufferSize(
        Detector.SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
      )
      // Room for half a second, so a busy moment doesn't lose sound.
      val bytes = maxOf(smallest, Detector.SAMPLE_RATE)
      val microphone = AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION, Detector.SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bytes
      )
      if (microphone.state == AudioRecord.STATE_INITIALIZED) {
        try {
          microphone.startRecording()
          if (microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING) return microphone
        } catch (error: IllegalStateException) {
          Log.w(TAG, "The microphone is busy", error)
        }
      }
      microphone.release()
      return null
    }

    /** Read until [chunk] is full. False if the microphone was lost. */
    private fun AudioRecord.fill(chunk: ShortArray): Boolean {
      var filled = 0
      while (filled < chunk.size) {
        val count = read(chunk, filled, chunk.size - filled)
        if (count <= 0) return false
        filled += count
      }
      return true
    }
  }

  private fun notification(): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Listening for “Hey Mail”", NotificationManager.IMPORTANCE_LOW)
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    val stop = PendingIntent.getService(
      this, 0, Intent(this, WakeWordService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE
    )
    return builder
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle("Listening for “Hey Mail”")
      .setContentText("What it hears never leaves this phone.")
      .setContentIntent(open)
      .setOngoing(true)
      .addAction(Notification.Action.Builder(null, "Stop listening", stop).build())
      .build()
  }

  private companion object {
    const val TAG = "HeyMailWakeWord"
    const val ACTION_STOP = "com.praneelstg.heymail.wakeword.STOP"
    const val CHANNEL_ID = "wake-word"
    const val NOTIFICATION_ID = 4629
    const val RETRY_MS = 3000L
    const val RELEASE_TIMEOUT_MS = 2000L
    const val CHIME_VOLUME = 70
    const val CHIME_MS = 500L
  }
}

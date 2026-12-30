package com.praneelstg.heymail.wakeword

import android.annotation.TargetApi
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.ModelDownloadListener
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.io.IOException

/** What the phone's speech engine can do now. [state] is ready, downloading, downloadable or missing. */
internal class PhoneSpeechStatus(val state: String, val language: String?, val downloadable: String?)

/**
 * Android's own speech to text. Only ever the on-device recogniser, which works without a
 * connection: the other one may send the sound to a server.
 *
 * Everything here has to be called on the main thread, and calls back there.
 */
internal object PhoneSpeech {
  private const val WANTED = "en-IN"
  /** A pause shorter than this doesn't end the sentence. */
  private const val PAUSE_MS = 1500
  /** The engine normally answers at once; don't wait for one that never does. */
  private const val ANSWER_TIMEOUT_MS = 3000L

  private val main = Handler(Looper.getMainLooper())
  private var session: Session? = null

  // Older versions can't report on downloading a language.
  fun available(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
      SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

  fun status(context: Context, done: (PhoneSpeechStatus) -> Unit) {
    if (!available(context)) return done(PhoneSpeechStatus("missing", null, null))
    val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    var over = false
    fun end(status: PhoneSpeechStatus) {
      if (over) return
      over = true
      recognizer.destroy()
      done(status)
    }
    // Some engines can't tell. Then just try: a missing language shows up when listening.
    val unknown = PhoneSpeechStatus("ready", WANTED, null)
    main.postDelayed({ end(unknown) }, ANSWER_TIMEOUT_MS)
    recognizer.checkRecognitionSupport(intent(WANTED), { main.post(it) }, object : RecognitionSupportCallback {
      override fun onSupportResult(support: RecognitionSupport) = end(describe(support))
      override fun onError(error: Int) = end(unknown)
    })
  }

  @TargetApi(Build.VERSION_CODES.TIRAMISU)
  private fun describe(support: RecognitionSupport): PhoneSpeechStatus {
    val installed = support.installedOnDeviceLanguages.english()
    val pending = support.pendingOnDeviceLanguages.english()
    val offered = support.supportedOnDeviceLanguages.english()
    val downloadable = if (installed.hasWanted() || pending.hasWanted()) null else offered.best()?.takeIf {
      installed.isEmpty() || offered.hasWanted()
    }
    return when {
      installed.isNotEmpty() -> PhoneSpeechStatus("ready", installed.best(), downloadable)
      pending.isNotEmpty() -> PhoneSpeechStatus("downloading", null, null)
      downloadable != null -> PhoneSpeechStatus("downloadable", null, downloadable)
      else -> PhoneSpeechStatus("missing", null, null)
    }
  }

  private fun List<String>.english() = filter { it.lowercase().startsWith("en") }
  private fun String.isWanted() = replace('_', '-').equals(WANTED, ignoreCase = true)
  private fun List<String>.hasWanted() = any { it.isWanted() }
  private fun List<String>.best() = firstOrNull { it.isWanted() } ?: firstOrNull()

  /** Let the phone fetch a language. [done] gets true if it's there now, false if it comes later. */
  @TargetApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
  fun download(context: Context, language: String, onProgress: (Int) -> Unit, done: (Result<Boolean>) -> Unit) {
    val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    var over = false
    fun end(result: Result<Boolean>) {
      if (over) return
      over = true
      recognizer.destroy()
      done(result)
    }
    recognizer.triggerModelDownload(intent(language), { main.post(it) }, object : ModelDownloadListener {
      override fun onProgress(completedPercent: Int) = onProgress(completedPercent)
      override fun onSuccess() = end(Result.success(true))
      override fun onScheduled() = end(Result.success(false))
      override fun onError(error: Int) =
        end(Result.failure(IOException("The phone couldn't download the language (error $error).")))
    })
  }

  /**
   * Listen until the speaker pauses, or [finish]. [done] is called once with what may have been
   * said, the most likely first; empty if nothing was. [hints] are words to expect.
   */
  fun listen(
    context: Context,
    language: String,
    hints: List<String>,
    onPartial: (String) -> Unit,
    done: (Result<List<String>>) -> Unit
  ) {
    session?.end(Result.success(emptyList()))
    if (!available(context)) return done(Result.failure(IOException("This phone has no offline speech engine.")))
    val request = intent(language)
      .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, PAUSE_MS)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, PAUSE_MS)
      .putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, ArrayList(hints))
    session = Session(SpeechRecognizer.createOnDeviceSpeechRecognizer(context), onPartial, done).also { it.start(request) }
  }

  /** Stop listening now, and use what was heard so far. */
  fun finish() {
    session?.finish()
  }

  private fun intent(language: String) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
    .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)

  private class Session(
    private val recognizer: SpeechRecognizer,
    private val onPartial: (String) -> Unit,
    private val done: (Result<List<String>>) -> Unit
  ) : RecognitionListener {
    private var latest = ""
    private var finishing = false
    private var over = false

    fun start(request: Intent) {
      recognizer.setRecognitionListener(this)
      recognizer.startListening(request)
    }

    fun finish() {
      if (over || finishing) return
      finishing = true
      recognizer.stopListening()
      main.postDelayed({ end(soFar()) }, ANSWER_TIMEOUT_MS)
    }

    fun end(result: Result<List<String>>) {
      if (over) return
      over = true
      if (session === this) session = null
      recognizer.destroy()
      done(result)
    }

    private fun soFar() = Result.success(listOf(latest).filter { it.isNotEmpty() })

    override fun onPartialResults(partialResults: Bundle?) {
      val text = partialResults.texts().firstOrNull() ?: return
      if (over || text == latest) return
      latest = text
      onPartial(text)
    }

    override fun onResults(results: Bundle?) {
      val said = results.texts()
      end(if (said.isEmpty()) soFar() else Result.success(said))
    }

    override fun onError(error: Int) {
      val nothingHeard = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
      if (nothingHeard || finishing) return end(soFar())
      end(Result.failure(IOException("The phone's speech engine stopped (error $error).")))
    }

    private fun Bundle?.texts(): List<String> =
      this?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty().map { it.trim() }.filter { it.isNotEmpty() }

    override fun onReadyForSpeech(params: Bundle?) = Unit
    override fun onBeginningOfSpeech() = Unit
    override fun onRmsChanged(rmsdB: Float) = Unit
    override fun onBufferReceived(buffer: ByteArray?) = Unit
    override fun onEndOfSpeech() = Unit
    override fun onEvent(eventType: Int, params: Bundle?) = Unit
  }
}

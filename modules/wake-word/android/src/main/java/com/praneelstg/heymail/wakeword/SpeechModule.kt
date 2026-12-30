package com.praneelstg.heymail.wakeword

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private class SpeechException(cause: Throwable) : CodedException(cause.message ?: "Listening failed.", cause)

/** The phone's own offline speech to text. Used by src/voice/listen.ts. */
class SpeechModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("HeyMailPhoneSpeech")

    Events("onPartial", "onDownload")

    OnDestroy {
      main.post { PhoneSpeech.finish() }
    }

    AsyncFunction("status") { promise: Promise ->
      onMain(promise) { context ->
        PhoneSpeech.status(context) {
          promise.resolve(mapOf("state" to it.state, "language" to it.language, "downloadable" to it.downloadable))
        }
      }
    }

    // Resolves with true once the language is there, or false if the phone fetches it later.
    AsyncFunction("download") { language: String, promise: Promise ->
      onMain(promise) { context ->
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) throw UnsupportedOperationException()
        PhoneSpeech.download(context, language, { sendEvent("onDownload", mapOf("percent" to it)) }) { result ->
          result.fold({ promise.resolve(it) }, { promise.reject(SpeechException(it)) })
        }
      }
    }

    // Resolves with what may have been said, once the speaker pauses or `finish` is called.
    AsyncFunction("listen") { language: String, hints: List<String>, promise: Promise ->
      onMain(promise) { context ->
        PhoneSpeech.listen(context, language, hints, { sendEvent("onPartial", mapOf("text" to it)) }) { result ->
          result.fold({ promise.resolve(it) }, { promise.reject(SpeechException(it)) })
        }
      }
    }

    Function("finish") {
      main.post { PhoneSpeech.finish() }
      Unit
    }
  }

  private fun onMain(promise: Promise, work: (Context) -> Unit) {
    main.post {
      try {
        work(requireNotNull(appContext.reactContext))
      } catch (error: Throwable) {
        promise.reject(SpeechException(error))
      }
    }
  }
}

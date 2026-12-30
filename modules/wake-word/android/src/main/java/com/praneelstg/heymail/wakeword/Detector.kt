package com.praneelstg.heymail.wakeword

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import java.nio.FloatBuffer

/**
 * Scores live sound for "Hey Mail" with openWakeWord's three small models, entirely on the phone:
 * sound -> spectrogram -> speech features -> score. Give it 80 ms at a time.
 *
 * Follows `listen` in training/hey_mail_wakeword.ipynb exactly. If one changes, so must the other.
 */
internal class Detector(context: Context) : AutoCloseable {
  private val environment = OrtEnvironment.getEnvironment()
  private val sessions = mutableListOf<OrtSession>()

  private val spectrogram = open(context, "melspectrogram.onnx")
  private val embedding = open(context, "embedding_model.onnx")
  private val classifier = open(context, "hey_mail.onnx")

  /** The score from which it counts as "Hey Mail". Chosen in training and stored inside the model. */
  val threshold: Float = checkNotNull(classifier.metadata.customMetadata["threshold"]) { "The model has no threshold" }.toFloat()

  /** The end of the previous piece of sound, because the spectrogram looks slightly back. */
  private val sound = FloatArray(OVERLAP + CHUNK)
  private val spectrum = FloatArray(SPECTRUM_ROWS * SPECTRUM_BINS)
  private val features = FloatArray(FEATURE_ROWS * FEATURE_BINS)
  private var heard = 0

  init {
    reset()
  }

  /** Forget everything heard so far. */
  fun reset() {
    sound.fill(0f)
    spectrum.fill(1f)
    features.fill(0f)
    heard = 0
  }

  /** How much the last 2 seconds sound like "Hey Mail", from 0 to 1, after [CHUNK] more samples. */
  fun score(chunk: ShortArray): Float {
    sound.copyInto(sound, 0, CHUNK, CHUNK + OVERLAP)
    for (i in 0 until CHUNK) sound[OVERLAP + i] = chunk[i].toFloat()

    val rows = run(spectrogram, sound, 1, sound.size.toLong())
    for (i in rows.indices) rows[i] = rows[i] / 10 + 2
    push(spectrum, rows)
    push(features, run(embedding, spectrum, 1, SPECTRUM_ROWS.toLong(), SPECTRUM_BINS.toLong(), 1))
    val score = run(classifier, features, 1, FEATURE_ROWS.toLong(), FEATURE_BINS.toLong())[0]

    // Until 2 seconds have been heard, the score means nothing.
    if (heard < WARM_UP) {
      heard++
      return 0f
    }
    return score
  }

  override fun close() {
    sessions.forEach { it.close() }
    sessions.clear()
  }

  private fun open(context: Context, name: String): OrtSession {
    try {
      val model = context.assets.open("$ASSETS/$name").use { it.readBytes() }
      return OrtSession.SessionOptions().use { options ->
        // One thread is fast enough, and saves battery.
        options.setIntraOpNumThreads(1)
        environment.createSession(model, options)
      }.also { sessions.add(it) }
    } catch (error: Throwable) {
      close()
      throw error
    }
  }

  private fun run(session: OrtSession, input: FloatArray, vararg shape: Long): FloatArray =
    OnnxTensor.createTensor(environment, FloatBuffer.wrap(input), shape).use { tensor ->
      session.run(mapOf(session.inputNames.first() to tensor)).use { result ->
        val output = (result.get(0) as OnnxTensor).floatBuffer
        FloatArray(output.remaining()).also { output.get(it) }
      }
    }

  /** Add new values at the end, dropping as many old ones from the start. */
  private fun push(buffer: FloatArray, added: FloatArray) {
    buffer.copyInto(buffer, 0, added.size, buffer.size)
    added.copyInto(buffer, buffer.size - added.size)
  }

  companion object {
    const val ASSETS = "wake-word"
    const val SAMPLE_RATE = 16000
    /** 80 ms. */
    const val CHUNK = 1280
    private const val OVERLAP = 480
    private const val SPECTRUM_ROWS = 76
    private const val SPECTRUM_BINS = 32
    private const val FEATURE_ROWS = 16
    private const val FEATURE_BINS = 96
    private const val WARM_UP = 25
  }
}

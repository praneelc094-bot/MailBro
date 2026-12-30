package com.praneelstg.heymail.wakeword

/** Connects the listening service with the app's JavaScript, which run in the same process. */
internal object WakeWord {
  /** The service, while it runs. Only changed on the main thread. */
  @Volatile
  var service: WakeWordService? = null

  /** The microphone is needed for something else, such as the conversation itself. */
  @Volatile
  var paused = false

  /** "Hey Mail" was heard. False if the app can't answer. Called on the main thread. */
  var onWake: (() -> Boolean)? = null

  /** Listening ended without the app asking for it; with an error if something went wrong. */
  var onStopped: ((error: String?) -> Unit)? = null
}

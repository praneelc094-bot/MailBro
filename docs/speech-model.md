# Speech model (Phase 4)

On Android 14 and newer, Hey Mail uses the phone's own offline speech engine
(`PhoneSpeech.kt`), which understands free speech. Only the on-device one: the ordinary
one may send audio to a server. The phone may need to download English (India) once.

The backup, for when that engine is missing or fails, is Vosk's small Indian English model.
It only listens for fixed commands: in free speech it gets about half the words wrong.
It isn't in git because of its size, so a fresh copy of the project needs it once
before building the app:

1. Download `vosk-model-small-en-in-0.4.zip` (36 MB, Apache 2.0) from
   <https://alphacephei.com/vosk/models>.
2. Unzip it and rename the folder to `model-en-in`.
3. Move it into `assets`, so that `assets/model-en-in/conf/model.conf` exists.

4. In that file, set `rule2.min-trailing-silence` to 1.2 and `rule3.min-trailing-silence`
   to 1.5, or it takes a half-second pause for the end of the sentence.

The build copies the model into the app. Without it the app still builds, but the
mic button says the speech model couldn't be loaded.

## Names it doesn't know

The model only hears words from its own list, and "Flipkart", "HDFC" or "Priya" aren't on it.
For those, `src/voice/names.ts` listens for words that sound the same ("flip cart"). The list
is in `src/voice/vocabulary.json`. After changing the model, make it again with
`node scripts/make-vocabulary.mjs`.

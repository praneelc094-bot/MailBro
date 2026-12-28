# Speech model (Phase 4)

Hey Mail recognises speech on the phone with Vosk's small Indian English model.
It isn't in git because of its size, so a fresh copy of the project needs it once
before building the app:

1. Download `vosk-model-small-en-in-0.4.zip` (36 MB, Apache 2.0) from
   <https://alphacephei.com/vosk/models>.
2. Unzip it and rename the folder to `model-en-in`.
3. Move it into `assets`, so that `assets/model-en-in/conf/model.conf` exists.

The build copies the model into the app. Without it the app still builds, but the
mic button says the speech model couldn't be loaded.

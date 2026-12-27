# Hey Mail — offline voice mail manager (Android)

## What we're building
An Android app that reads out new Gmail and Outlook mails by voice and lets me
sort them by speaking: delete, archive, keep, mark as read. I start it by saying
"Hey Mail". It works in groups ("9 promotions — delete all except Amazon?"),
not one mail at a time.

## Hard rules
- **Fully offline and free.** No paid AI APIs, no cloud AI, no backend server.
  Voice audio and mail text must never leave the phone.
- The only network use allowed: Google/Microsoft sign-in, and syncing mail with
  the Gmail API and Microsoft Graph.
- **Never permanently delete mail.** "Delete" = move to Trash. Every batch action
  is read back aloud and needs a spoken "yes" first. Keep an undo log.
- Actions taken while offline are applied locally at once and queued, then sent
  to Gmail/Outlook when the phone is back online.

## Stack
- React Native + Expo (development build, not Expo Go), TypeScript, Android first.
- Sign-in: expo-auth-session (OAuth 2.0 + PKCE); tokens in expo-secure-store.
- Gmail API (`gmail.modify`) and Microsoft Graph (`Mail.ReadWrite`, `offline_access`).
- Local database: expo-sqlite (mail cache, action queue, undo log, learned rules).
- Wake word: openWakeWord (custom "Hey Mail" model, run on-device via ONNX Runtime).
- Speech to text: Vosk (offline, en-IN model; Hindi model later).
- Text to speech: expo-speech with the phone's offline en-IN voice.
- Language model: small open model on-device (Gemma or Llama, 1–3B) via
  llama.rn or Google AI Edge / MediaPipe — used only for one-line summaries,
  deadline extraction and commands the rules can't parse.
- Background listening: Android foreground service with a persistent notification.

## Design principles
- Rules first, model second: group with Gmail categories / Outlook Focused-Other
  and my own sender rules; match common commands ("delete these", "next", "undo",
  "read the second one") with simple keyword matching. Call the on-device model
  only when rules can't decide.
- One `MailProvider` interface (`list`, `trash`, `archive`, `markRead`) with a
  Gmail and an Outlook implementation.
- Keep summaries short and close to the mail's own words.

## Build order (do one phase at a time, test on my phone before moving on)
0. Setup: Expo TypeScript app, development build running on my Android phone.
1. Mail access: Google + Microsoft sign-in; list unread mails from both in one list.
2. Mail actions: trash / archive / mark read via buttons; offline action queue + sync.
3. Grouping + summaries: categories from rules, then on-device model summaries; cache in SQLite.
4. Voice in/out: mic button, Vosk speech to text, offline text to speech.
5. Voice triage: full spoken group-by-group flow with confirmation and undo.
6. Wake word: openWakeWord "Hey Mail" in a foreground service.
7. Polish: settings, error handling, battery, daily use.

## Git
- Do not add Claude co-author or attribution lines to commits or PRs.
- Never push to git/GitHub without asking me first.

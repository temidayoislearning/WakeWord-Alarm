# WakeWord Alarm: project guide for Claude Code

WakeWord is a mobile alarm app (Expo / React Native) that wakes the user by repeating a spoken custom phrase or a recording of their own voice until they press Stop or Snooze (5 min). Android is the primary platform.

Repo: temidayoislearning/WakeWord-Alarm. `main` is the old app and does NOT contain the native alarm module.
- PR #1 (draft): `feat/wakeword-voice-loop` (head 58eb970) has the native Android/iOS alarm code.
- `fix/android-reliability` is based on that PR branch and holds the reliability fixes below. It is not compiled or device-tested yet. Open a PR into `feat/wakeword-voice-loop` once CI passes.

## Where things are (all under `artifacts/wakeword`)
- `app/index.tsx`: main screen, ring screen, snooze/stop logic.
- `lib/alarmNotifications.ts`: scheduling bridge, falls back to JS notifications when native is unavailable.
- `lib/voiceModes.ts`, `components/VoiceModePicker.tsx`, `components/MyVoiceRecorder.tsx`: voices, energy modes, recording.
- `modules/wakeword-alarms/`: local Expo module. Android Kotlin: `WakeWordAlarmsModule.kt` (JS API), `WakeWordAlarmReceiver.kt` (alarm, boot, snooze, missed-alarm), `WakeWordAlarmAudioService.kt` (foreground service: TTS or recording loop, fallback tone). iOS Swift uses AlarmKit (iOS 26.1+).
- `plugins/withWakeWordNativeAlarms.js`: manifest permissions, service and receivers. `NATIVE_ALARMS.md`: platform notes.
- `.github/workflows/wakeword-apk.yml`: builds the preview APK and runs an emulator startup check.

## How the Android alarm works
`AlarmManager.setAlarmClock` fires the receiver, which starts a foreground service. A recording overrides the selected voice; otherwise Android TTS speaks the phrase with the saved voice and mode, repeating. If TTS fails or has not started within 8 seconds, the default alarm tone loops. Alarms are restored after boot, time change, and exact-alarm permission change.

## Changes on `fix/android-reliability` (untested)
- Android `getDismissedOneTimeAlarms` / `acknowledgeDismissedOneTimeAlarms` so fired one-time alarms switch off in the UI.
- `USE_EXACT_ALARM` added, `SCHEDULE_EXACT_ALARM` capped at API 32 (verify Play policy before release).
- Wake lock (30 min safety timeout) and audio focus while ringing.
- Snoozes persisted across reboot; missed one-time alarms and snoozes post a "Missed alarm" notice instead of moving to tomorrow.
- Warning when alarm volume is zero; CI versionCode = 100 + run number.

## Known limits and open risks
- Nothing above has been compiled. Run `pnpm install`, `pnpm run typecheck`, then build the APK (CI or local Gradle).
- Confirmed on a real phone only on 8 Nov: a background alarm was audible. Everything else is untested on hardware: lock-screen repeat, snooze, recording, offline, online-voice failure, repeat days, reboot, battery-optimization on Samsung/Xiaomi/Oppo.
- APK signing: CI uses Expo's default debug key. Check it matches the user's installed build before promising in-place updates; otherwise move to one stable keystore in GitHub secrets.
- Alarms will not ring after a reboot until the phone is unlocked once (Android storage encryption).
- Voices come from the device's Android TTS engine, English only. Quality and availability vary. The online-voice disclosure (phrase may be sent to the speech provider) must stay.
- iOS: AlarmKit cannot speak a phrase or play a recording as the alarm sound. The voice only plays once the app is open. Older iOS uses notifications. Never claim Android-equivalent reliability on iOS.

## Next work
1. Get CI green, then run the full real-device test list above and report tested vs untested separately.
2. Voice and language: language picker before voice picker, show availability, never auto-translate the phrase. For more natural voices, consider pre-rendering cloud TTS audio cached on the device so the alarm still works offline; state privacy and cost clearly.
3. Replace the placeholder `replit.md` with real project notes.

## Working style
Explain tradeoffs, challenge weak assumptions, separate confirmed behavior from plans, and keep the existing design and features. Do not rebuild the app from scratch.

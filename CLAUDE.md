# WakeWord Alarm: project guide for Claude Code

WakeWord is a mobile alarm app (Expo / React Native) that wakes the user by repeating a spoken custom phrase, or a recording of their own voice, until they hold Stop or tap Snooze. Android is the primary platform.

Repo: temidayoislearning/WakeWord-Alarm. `main` is the old app and does NOT contain the native alarm module. The current app is a stack of draft PRs, to be merged in this order:
1. PR #1 `feat/wakeword-voice-loop`: native Android and iOS alarms.
2. PR #2 `fix/android-reliability`: reliability fixes and the phone checklist.
3. PR #3 `feat/voice-language`: language picker.
4. PR #4 `feat/layout-themes`: everything since. **The newest code, and where test APKs come from.**

## Where things are (all under `artifacts/wakeword`)
- `app/index.tsx`: scheduling, ringing, stop and snooze logic, the ring screen, and which tab or overlay shows.
- Screens in `components/`: `AlarmsTab` (home), `AlarmEditor` (one alarm: `TimeWheel`, words, days) with its pages `VoiceModePicker` and `MoreOptions`, `SleepTab` (night clock, nap, `WindDownCard`, `BedtimeRoutineCard`, reminder), `SleepStats` (Mornings tab), `NightClock`.
- Shared pieces in `components/`: `ExpandRow` (one line per feature), `Choices` (chips, switches, help text), `Buttons`, `ConfirmSheet`, `HoldToStopButton`.
- Natural voices: `lib/naturalVoices.ts` (the voices, and when clips are made), `lib/speakable.ts` (shorthand to words), `hooks/useVoicePreview.ts` (Listen), `NaturalVoice.kt` (makes clips), `natural-voice.gradle` (downloads engine and model at build time), `NOTICE.md` (licences).
- `lib/alarm.ts`: the alarm type, defaults for a new alarm, and how alarms are described in words.
- `lib/alarmNotifications.ts`: schedules an alarm and all its hidden parts; falls back to JS notifications when native alarms are unavailable.
- `lib/`: `sleepIn` (later weekends), `sunriseGlow` (gradual wake), `earlyRing` (rain or snow), `nap`, `weather`, `windDown`, `routine`, `sleepLog` (stats), `bedtimeReminders`, `voiceModes`.
- `modules/wakeword-alarms/`: local Expo module. Android Kotlin: `WakeWordAlarmsModule.kt` (JS API), `WakeWordAlarmReceiver.kt` (alarm fires, restore after restart), `WakeWordAlarmAudioService.kt` (foreground service that sounds), `Ringing.kt` (what is sounding now), `WakeWordAlarmsPackage.kt` (ring screen over the lock screen), `SunriseGlowActivity.kt`, `SoftSurf.kt`, `WeatherLine.kt`. iOS Swift uses AlarmKit (iOS 26.1+).
- `components/SettingsPanel.tsx` (behind the gear on home): colours, privacy policy, version. `lib/about.ts` holds the links. `PRIVACY.md` is the policy Google Play and the app link to: change it whenever the app sends or keeps something new.
- `plugins/withWakeWordNativeAlarms.js`: manifest permissions, service, receivers, glow screen. `NATIVE_ALARMS.md`: platform notes.
- `scripts/ring_check.py`: rings real alarms on an emulator. `DEVICE_TESTING.md`: what has and hasn't been tested on a real phone.

## How the Android alarm works
`AlarmManager.setAlarmClock` fires the receiver, which starts a foreground service. What sounds, in order: the user's recording; the natural voice's clip; the phone's own voice (TTS), when there is no clip or the user chose it; and the default alarm tone, if TTS fails or has not started within 8 seconds. Alarms are restored after a restart, a clock change, an update, and whenever the app opens (a force stop deletes them).

One alarm can be several native alarms, told apart by id: `<id>~weekend`, `<id>~glow` (silent), `<id>~early` (extra ring for rain or snow). A nap is `wakeword-nap`; a test ring is `test-<id>`.

**Natural voices are never made while an alarm rings**, because that takes seconds and about 200 MB of memory. The clip is made while the alarm is being edited or saved, and filled in a few seconds after the app opens if it is missing. Ringing only plays the file. The weather is therefore read by the phone's own voice, in a pause of the looping clip.

## Rules that protect the alarm
- **Stop exists only on the ring screen.** So whenever the phone is sounding, the ring screen must be up with Stop fully visible. The app asks the phone what is sounding (`getRingingAlarm`). Never decide it from the saved alarms (a one-time alarm is already off when the app opens) or from the launch link (Android replays old ones).
- The offline alarm is the guaranteed layer. Weather, glow, surf and stats are extras: they may never delay, move, skip or cancel a normal alarm.
- Changing the ring, stop or snooze path? The "Alarm rings and stops" CI checks must pass. Add a scenario for any new way to ring.
- Ask the user before anything that can't be undone. Uninstalling the app or changing the signing key deletes saved alarms.

## Keeping the layout calm
The first layout put every feature on one page: 76 things to tap for a single alarm, and the user reported that people found it overwhelming. The rules since then:
- Home shows alarms and one button to add another. Nothing else goes there.
- A new feature gets one line: in `MoreOptions` if it belongs to an alarm, in `SleepTab` if it belongs to the evening. Its controls and help text appear when that line is tapped.
- A new alarm must be ready to save as it opens. Every setting has a working default.
- Never use a `Modal` or an `Alert`: left open overnight, either would cover the ring screen and hide Stop. Ask with `ConfirmSheet`, and say what went wrong with `Problem`, where it happened.
- `SleepTab` is hidden behind the other tabs, never unmounted, because its wind-down sound must play on.

## Testing
- `pnpm install`, `pnpm run typecheck`. A web export with Playwright is good for layout, not for alarms.
- CI on each PR push: builds the APK and runs `ring_check.py` on Android 15 emulators (first use, app closed, PIN lock, snooze, naps, restart, force stop, small screen). It finds things by `testID`, so rename those in both places. The iOS compile is often cancelled because GitHub has no free Mac; that is not a code failure.
- An emulator can't show that the voice is audible, or how a phone maker's battery saver behaves. Only one background alarm has been heard on a real phone (8 Nov). Report tested and untested separately.

## Known limits and open risks
- Libraries add Android permissions of their own (location, camera and files once came in that way). CI compares the APK's permissions with a list in `wakeword-apk.yml`. Block an unwanted one in `app.json`.
- Notification icons must be a plain white shape (`wakeword_notification.xml`), or Android shows a white square.
- APK signing: every CI build uses Expo's public default debug key, so a new build should update an older CI build in place (not yet confirmed on the user's phone). A Play Store release needs its own private key, and switching means one uninstall.
- Alarms will not ring after a restart until the phone is unlocked once (Android storage encryption).
- If Android's full-screen permission is off, a locked phone shows only a notification; opening the app then shows the ring screen.
- Phone voices come from the phone's TTS engine. Quality and availability vary, and the phrase is never translated. The online-voice disclosure must stay.
- Natural voices add about 130 MB to the app. They read letters, not meaning: `speakable.ts` writes out shorthand for them, and 5 steps instead of 10 makes them drop words. Six of the ten voices are offered; some of the others dropped words in testing. Supertone no longer develops the model.
- Weather comes from Open-Meteo: free for non-commercial use only, and it must be credited in the app.
- iOS: AlarmKit cannot speak a phrase or play a recording as the alarm sound. Never claim Android-equivalent reliability on iOS. WakeWord does not track sleep; never imply that it does.

## Next work
1. Run `DEVICE_TESTING.md` on a real phone and fix what fails.
2. Merge the PRs in order once the phone tests pass.
3. Before any public release: a private signing key, Play's declarations (full-screen alarms, foreground service), a privacy policy, 12 testers for 14 days if the Play account is a new personal one, a weather plan that allows commercial use, and the voice model in an install-time asset pack (Play limits the base app's size).
4. Replace the placeholder `replit.md` with real project notes.

## Working style
Explain tradeoffs, challenge weak assumptions, separate confirmed behavior from plans, and keep the existing design and features. Do not rebuild the app from scratch.

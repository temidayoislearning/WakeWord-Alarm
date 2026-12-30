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
- Languages: `lib/language.ts` (the list, translating, the voice that fits), `lib/phrases.ts` (the app's own suggestions, written by hand in 31 languages), `LanguagePicker`, `Translated` (Google's badge, problems), `hooks/useTranslator.ts`, `hooks/usePhoneVoices.ts`, `Translate.kt` (Google's ML Kit, on the phone).
- Natural voices: `lib/naturalVoices.ts` (the voices, and when clips are made), `lib/speakable.ts` (shorthand to words), `hooks/useVoicePreview.ts` (Listen), `NaturalVoice.kt` (makes clips), `natural-voice.gradle` (downloads engine and model at build time), `NOTICE.md` (licences).
- `lib/alarm.ts`: the alarm type, defaults for a new alarm, and how alarms are described in words.
- `lib/alarmNotifications.ts`: schedules an alarm and all its hidden parts; falls back to JS notifications when native alarms are unavailable.
- `lib/`: `sleepIn` (later weekends), `sunriseGlow` (gradual wake), `earlyRing` (rain or snow), `nap`, `weather`, `windDown`, `routine`, `sleepLog` (stats), `bedtimeReminders`, `voiceModes`.
- `modules/wakeword-alarms/`: local Expo module. Android Kotlin: `WakeWordAlarmsModule.kt` (JS API), `WakeWordAlarmReceiver.kt` (alarm fires, restore after restart), `WakeWordAlarmAudioService.kt` (foreground service that sounds), `Ringing.kt` (what is sounding now), `WakeWordAlarmsPackage.kt` (ring screen over the lock screen), `SunriseGlowActivity.kt`, `SoftSurf.kt`, `WeatherLine.kt`. iOS Swift uses AlarmKit (iOS 26.1+).
- `components/SettingsPanel.tsx` (behind the gear on home): colours, privacy policy, version with its build number (100 and up for test APKs, 1000 and up for Play). `lib/about.ts` holds the links. `PRIVACY.md` is the policy Google Play and the app link to, on `main`. Until the PRs are merged it is on both `main` and the feature branch: change it in both whenever the app sends or keeps something new.
- `plugins/withWakeWordNativeAlarms.js`: manifest permissions, service, receivers, glow screen. `NATIVE_ALARMS.md`: platform notes.
- `scripts/ring_check.py`: rings real alarms on an emulator. `scripts/store_pictures.py`: photographs the app for its Play Store page. `scripts/sign_bundle.sh`: signs a store bundle. `DEVICE_TESTING.md`: what has and hasn't been tested on a real phone.

## How the Android alarm works
`AlarmManager.setAlarmClock` fires the receiver, which starts a foreground service. What sounds, in order: the user's recording; the natural voice's clip; the phone's own voice (TTS), when there is no clip or the user chose it; the phone's alarm tone, if TTS fails or has not started within 8 seconds; and WakeWord's own tone (`res/raw/wakeword_tone.wav`), if the phone's is "None" or can't be read. Alarms are restored after a restart, a clock change, an update, and whenever the app opens (a force stop deletes them).

**Android can wipe an alarm that was set correctly, without a trace.** After a force stop, which some phones do on a swipe, its alarm service hears of it from a background message that can come more than 25 seconds late (seen on Android 14), and then drops every alarm the app has, even ones set since. So `keepAlarmsArmed` hands them over again several times after opening, saving and leaving the app. `alarmsLock` keeps that from bringing back an alarm that is being deleted, and nothing due within 3 seconds, or in the last 2 minutes, is touched. The `wiped` check covers it. "Alarm is scheduled with Android" failing in CI is never a hiccup: find out why.

One alarm can be several native alarms, told apart by id: `<id>~weekend`, `<id>~glow` (silent), `<id>~early` (extra ring for rain or snow). A nap is `wakeword-nap`; a test ring is `test-<id>`.

The service's type is `systemExempted`, which Android keeps for exact alarms. Google Play reviews `mediaPlayback` as sound that someone starts by hand, so that type is for the wind-down sounds, and for ringing only a fallback. The ring screen opens from the service's notification, which Android 12 and newer may hold back for 10 seconds, so it must keep `FOREGROUND_SERVICE_IMMEDIATE`: without it, build 165 rang for 11 seconds before the ring screen appeared on Android 14 and newer. Android 17 silences an app that sounds in the background without a foreground service, and gives no error.

**Natural voices are never made while an alarm rings**, because that takes seconds and about 200 MB of memory. The clip is made while the alarm is being edited or saved, and filled in a few seconds after the app opens if it is missing. Ringing only plays the file. If making a clip crashes the app, no more are made for a day: after two crashes in a row Android may stop starting the app for its alarms. The weather is therefore read by the phone's own voice, in a pause of the looping clip.

**Words are translated while the alarm is edited, never when it rings.** `phrase` holds the translation and `original` what was typed, until someone edits it. `language` is the alarm's language, `voiceLanguage` that of its phone voice, which is also the backup. The natural voice is told the language, and it is part of the clip's name. Google's part would start with the app, so with every alarm too: the config plugin removes its `MlKitInitProvider`, and `Translate.kt` starts it on first use.

## Rules that protect the alarm
- **Stop exists only on the ring screen.** So whenever the phone is sounding, the ring screen must be up with Stop fully visible. The app asks the phone what is sounding (`getRingingAlarm`). Never decide it from the saved alarms (a one-time alarm is already off when the app opens) or from the launch link (Android replays old ones).
- The offline alarm is the guaranteed layer. Weather, glow, surf and stats are extras: they may never delay, move, skip or cancel a normal alarm.
- Changing the ring, stop or snooze path? The "Alarm rings and stops" CI checks must pass. Add a scenario for any new way to ring.
- Ask the user before anything that can't be undone. Uninstalling the app or changing the signing key deletes saved alarms.

## Keeping the layout calm
The first layout put every feature on one page: 76 things to tap for a single alarm, and the user reported that people found it overwhelming. The rules since then:
- Home shows alarms and one button to add another. Nothing else goes there.
- A new feature gets one line: in `MoreOptions` if it belongs to an alarm, in `SleepTab` if it belongs to the evening. Its controls and help text appear when that line is tapped.
- A new alarm must be ready to save as it opens. Every setting has a working default. It rings once unless the user picks days: weekdays confused people who tried the app at a weekend.
- Ocean, a soft blue, is what a new user sees: the user asked for something calmer than the original purple, which is still there as Lavender. The default is `DEFAULT_THEME` in `constants/colors.ts`. The startup screen and notification colour in `app.json`, and `STOP_COLOUR` in `ring_check.py`, which finds Stop by its colour, must match it.
- Never use a `Modal` or an `Alert`: left open overnight, either would cover the ring screen and hide Stop. Ask with `ConfirmSheet`, and say what went wrong with `Problem`, where it happened.
- `SleepTab` is hidden behind the other tabs, never unmounted, because its wind-down sound must play on.

## Testing
- `pnpm install`, `pnpm run typecheck`. A web export with Playwright is good for layout, not for alarms.
- CI on each PR push: builds the APK and runs `ring_check.py`, mostly on Android 15 emulators (first use, app closed, PIN lock, snooze, naps, another language, restart, force stop, small screen), and a few alarms on Android 9 to 17. Only one check runs the phone's file; the others run the same app built for emulators. It finds things by `testID`, so rename those in both places. The iOS compile is often cancelled because GitHub has no free Mac; that is not a code failure.
- The label `play-store` on a PR builds the store bundle (`wakeword-store.yml`), tests it as Play delivers it, and takes the store pictures. Remove the label and add it again to repeat.
- An emulator can't show that the voice is audible, or how a phone maker's battery saver behaves. Only one background alarm has been heard on a real phone (8 Nov). Report tested and untested separately.

## Known limits and open risks
- Libraries add Android permissions of their own (location, camera and files once came in that way). CI compares the APK's permissions with a list in `wakeword-apk.yml`. Block an unwanted one in `app.json`.
- Notification icons must be a plain white shape (`wakeword_notification.xml`), or Android shows a white square.
- The app icon is the user's face-and-clock drawing in "Blue dawn" colours. Edit the SVGs in `assets/icon-source/` and export them at 1024 px to `assets/images/`. Android shows only the middle two thirds of the adaptive layers. The startup screen's version is dimmer on purpose: it can light up a dark bedroom.
- APK signing: every CI test build uses Expo's public default debug key, so a new one should update an older one in place (not yet confirmed on the user's phone). The Play Store version is signed with a private upload key that only the user has, so moving to it means uninstalling the test version once, which deletes its alarms.
- Alarms will not ring after a restart until the phone is unlocked once (Android storage encryption).
- If Android's full-screen permission is off, a locked phone shows only a notification; opening the app then shows the ring screen.
- Android 11 and older can leave the screen dark when an alarm opens the ring screen, so `lightScreen` switches it on. Never light the screen before the ring screen is open: with the screen on and no PIN, Android shows an alarm only as a small notification (that is also why the sunrise glow opens the ring screen itself).
- Phone voices come from the phone's TTS engine. Quality and availability vary. The online-voice disclosure must stay.
- Translations are for simple phrases, and nobody who speaks the languages has checked them. Google's translator trips over fragments ("Wake up!" was "Hit yourself!" in Russian) and sometimes leaves a sentence in English: `lib/language.ts` makes whole sentences, asks again, and says so if some is left. After changing that, add a `translations-…` scenario from `ring_check.py` to `wakeword-apk.yml` for one build and read what it prints. Each language is a download of 30 to 50 MB. Google sets rules for showing them, and ML Kit sends Google technical details: see `NOTICE.md` before changing the badge, the wording or the privacy texts.
- Natural voices add about 130 MB to the app. They read letters, not meaning: `speakable.ts` writes out shorthand for them, and 5 steps instead of 10 makes them drop words. Six of the ten voices are offered; some of the others dropped words in testing. Supertone no longer develops the model.
- Six of the eight wind-down sounds are real recordings from Freesound, all CC0 (`assets/sounds/recordings.py`, `NOTICE.md`); the gradual wake plays the same waves. The user found computer-made ones unreal. Freesound's robots.txt rules out its search, so find recordings through web search and read each one's page for its licence. A phone's speaker plays almost nothing below about 450 Hz, and even noise turns into static within minutes. Nobody but the user can hear the sounds here: sound-recognition models judge them. They take 15 MB, and Google Play's limit for a download is 200 MB.
- A natural voice has a pace, `relaxed` unless the alarm says `normal`: slower, with a longer pause. It is part of the clip's name, and the other pace stands in until a clip is made.
- Weather comes from Open-Meteo: free for non-commercial use only, and it must be credited in the app.
- iOS: AlarmKit cannot speak a phrase or play a recording as the alarm sound. Never claim Android-equivalent reliability on iOS. WakeWord does not track sleep; never imply that it does.

## Next work
1. Run `DEVICE_TESTING.md` on a real phone and fix what fails.
2. Merge the PRs in order once the phone tests pass.
3. Publish: the user has a launch kit (store texts, pictures, answers to Play's questions). Still needed: a public contact address (then set `SUPPORT_EMAIL` in `lib/about.ts`), and 12 testers for 14 days if the Play account is a new personal one. Ads, subscriptions or a price would need a paid weather plan.
4. Replace the placeholder `replit.md` with real project notes.

## Working style
Explain tradeoffs, challenge weak assumptions, separate confirmed behavior from plans, and keep the existing design and features. Do not rebuild the app from scratch.

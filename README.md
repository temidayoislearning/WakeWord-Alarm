<p align="center">
  <img src="docs/images/banner.png" width="830" alt="WakeWord: wake up to your own words. A speech bubble says: 7:00 AM, Good morning, Sam! Time to get up.">
</p>

# WakeWord

**An alarm clock that says whatever you want, in the voice, accent and language you pick.**

Most alarms beep. WakeWord talks. Type "Good morning, Sam! Time to get up", choose who says it, and it repeats your words until you hold the button to say you're up.

<p align="center">
  <img src="docs/images/tell-it-what-to-say.jpg" width="32%" alt="Setting an alarm for 7:00 AM that says: Good morning, Sam! Time to get up. Next to it, the page with six natural voices.">
  <img src="docs/images/languages.jpg" width="32%" alt="Five phones ringing at 7:00 AM, in Japanese, French, Spanish, Hindi and Arabic.">
  <img src="docs/images/sunrise.jpg" width="32%" alt="A phone glowing orange like a sunrise, ten minutes before the alarm.">
  <img src="docs/images/good-night.jpg" width="32%" alt="The Sleep page with a bedtime routine, and a dim red night clock showing 10:47 PM.">
  <img src="docs/images/mornings.jpg" width="32%" alt="The Mornings page with a chart of how long it took to get up each day, and the list of alarms.">
  <img src="docs/images/colors.jpg" width="32%" alt="The list of alarms in four colour themes: purple, blue, orange and green.">
</p>

<sub>The screens show the real app with made-up alarms. The phones and the scenery are computer-made.</sub>

## What it does

- **Your words, out loud.** Every alarm has its own, such as "Gym time, let's go!" or "Take your medicine."
- **The voice you pick.** Six natural voices that work without internet, the voices on your phone (British, Australian, Indian, Nigerian and more, depending on the phone), or a recording of your own.
- **Another language.** Type your words, pick Spanish, French, Arabic, Hindi, Japanese or 25 others, and WakeWord translates them and says them.
- **Gentle mornings.** The screen glows like a sunrise, soft waves fade in, then the voice starts. Weekend alarms can ring later.
- **Weather.** Hear today's forecast as you wake up, or get an extra early ring when rain or snow is expected.
- **Hard to ignore.** You hold the button to stop it, so a sleepy tap won't. Snooze for 5, 10 or 15 minutes.
- **Better evenings.** A dim night clock, naps, a bedtime routine, and real recordings of rain, thunder, waves, a stream, a campfire and crickets.
- **Your mornings.** See when you get up and how often you snooze.

There's no account and there are no ads. Your words and recordings stay on your phone, unless you pick one of your phone's voices marked "Online". Read the [privacy policy](PRIVACY.md).

## Where it stands

WakeWord is an early test version. It isn't on Google Play yet, and there is no public download.

- **Android** is the version to try. Every change to the app rings real alarms on simulated phones with Android 9 to 17: locked, snoozed, restarted and offline. Testing on real phones has only just begun, so keep a backup alarm.
- **iPhone** isn't ready. The code compiles but has never run on an iPhone, and the iPhone's system alarm can't say your words.

Found a bug or have an idea? [Open an issue](https://github.com/temidayoislearning/WakeWord-Alarm/issues).

## How it works

- **Ringing** uses Android's own alarm clock function, so it works with the app closed and the phone locked.
- **Natural voices** are made on the phone by a speech model inside the app. Your words are spoken once, when you save the alarm, and ringing only plays that recording. If it's missing, your phone's own voice takes over, then a tone.
- **Translation** also happens on the phone, while you edit an alarm and never while it rings.
- **Extras can't get in the way.** Weather, the sunrise glow and everything else may add to an alarm, but never delay or cancel it.

## Build it

WakeWord is an [Expo](https://expo.dev) (React Native) app with its own Android code for alarms and voices. You need Node 22, pnpm 10, Java 17 and the Android SDK.

```bash
pnpm install
pnpm run typecheck
cd artifacts/wakeword
pnpm exec expo prebuild --clean --platform android --no-install
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a -Pexpo.useLegacyPackaging=true
```

The app is then in `artifacts/wakeword/android/app/build/outputs/apk/release/`. The first build downloads about 130 MB of voices.

| Where | What |
|---|---|
| [`artifacts/wakeword`](artifacts/wakeword) | The app. The other folders come from the template the project started with. |
| [`CLAUDE.md`](CLAUDE.md) | A guide to the code, and the rules that protect the alarm |
| [`ring_check.py`](artifacts/wakeword/scripts/ring_check.py) | Rings real alarms on an Android emulator |
| [`DEVICE_TESTING.md`](artifacts/wakeword/DEVICE_TESTING.md) | What has and hasn't been tested on a real phone |

## Thanks

- **Natural voices:** Supertonic 3 by Supertone Inc., run by [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). They are computer-made.
- **Translation:** Google's ML Kit.
- **Weather:** [Open-Meteo](https://open-meteo.com).
- **Sleep sounds:** recorded by rasunter255, yammerhant, ralph.whitehead, gluckose, HECKFRICKER, Defelozedd94 and ellie.vanderlip, and shared on [Freesound](https://freesound.org).

Licences and links are in [`NOTICE.md`](artifacts/wakeword/modules/wakeword-alarms/NOTICE.md).

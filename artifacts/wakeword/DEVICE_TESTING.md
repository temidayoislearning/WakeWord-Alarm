# Real-phone test log

CI can compile WakeWord and confirm it opens in an emulator. It cannot show that
an alarm actually wakes someone up, so check that on a real phone. Record every
run here, including failures. A result counts only if it was heard or seen on a
real phone.

## Before you start
1. Compare the "Show signing certificate" SHA-256 from CI with the app already on the
   phone. If they differ, the new APK will not install over the old one. Uninstalling
   to make it fit **deletes your saved alarms and recordings**, so note them first.
2. Alarm volume above zero, notifications allowed, phone charged.
3. Write down the phone model, Android version and build (CI run number).

## Checklist
Result: ✅ worked · ❌ failed (say what happened) · ⬜ not tested

| # | Test | How | Result | Date / phone / build |
|---|------|-----|--------|----------------------|
| 1 | Background alarm audible | Set an alarm 2 min ahead, close the app | ✅ | 8 Nov 2026 (build before this branch) |
| 2 | Locked screen, phrase repeats | Lock the phone and let it ring for 1 min | ⬜ | |
| 3 | Ring screen over lock screen | Same as 2: does the WakeWord screen appear? | ⬜ | |
| 4 | Snooze | Snooze, wait 5 min with the phone locked, rings again | ⬜ | |
| 5 | Stop | Stop: sound ends, a one-time alarm switches off in the list | ⬜ | |
| 6 | Own recording | Record your voice, set an alarm, lock the phone | ⬜ | |
| 7 | Offline voice | Airplane mode, phrase alarm | ⬜ | |
| 8 | Online voice fails | Pick an online voice, airplane mode: tone within ~8 s | ⬜ | |
| 9 | Repeat days | Alarm for today + tomorrow, rings both days | ⬜ | |
| 10 | Reboot, pending alarm | Set alarm 10 min ahead, reboot, **unlock once**, wait | ⬜ | |
| 11 | Reboot, pending snooze | Snooze, reboot within 5 min, unlock | ⬜ | |
| 12 | Missed alarm notice | Phone off across a one-time alarm, then turn on | ⬜ | |
| 13 | Zero-volume warning | Alarm volume 0, save an alarm: warning shown | ⬜ | |
| 14 | Update keeps alarms | Install new build over old: alarms still listed and ring | ⬜ | |
| 15 | Battery optimization (Samsung/Xiaomi/Oppo) | Overnight alarm with default battery settings | ⬜ | |

## Known limits (not bugs)
- After a reboot, alarms can't ring until the phone has been unlocked once.
- iOS: the system alarm (AlarmKit, iOS 26.1+) can't speak the phrase or play the
  recording. You hear Apple's alarm sound, and the voice plays only once WakeWord is open.

# Real-phone test log

CI builds WakeWord and rings real alarms on an Android emulator. It cannot show that
an alarm actually wakes someone up, so check that on a real phone. Record every
run here, including failures. A result counts only if it was heard or seen on a
real phone.

## Already checked on an emulator, for every build
Android 15, app closed, phone locked with a PIN unless noted (`scripts/ring_check.py`):
- A weekday alarm and a one-time alarm ring on time, and the ring screen appears over the lock.
- The natural voice is made on the phone and spoken again and again, with no speech engine and no
  internet. If its clip is missing, the alarm still sounds.
- With a phone voice chosen, Google's speech engine speaks the phrase (Android 14).
- A quick tap doesn't stop the alarm. Holding Stop does, and it stays stopped.
- Snooze goes quiet, rings again 5 minutes later, and can then be stopped.
- A nap rings, snoozes and stops, with the app open in the background and with it closed.
- Gradual wake: the glow appears over the lock, the surf plays, then the alarm takes over.
- With the phone in use, opening the alarm from its notification works, and Stop or Snooze in
  the first minute holds.
- With WakeWord open: a test ring, then the alarm, snoozed and stopped.
- Opening WakeWord from its icon while an alarm rings shows the ring screen.
- Reopening WakeWord hours after an alarm doesn't ring it again.
- The extra early ring for rain sounds, and stopping it leaves the normal alarm to ring.
- The alarm still rings after a restart. After a force stop (Android 13), reopening WakeWord
  sets it again. If Android drops the alarms once more a moment later, WakeWord notices nothing
  but puts them back within a minute (Android 14 and 15).
- On a small phone with large text and the longest phrase, Stop is still on the screen.
- Every screen opens, and the time picked on the wheel is the time Android gets.

So on your phone, look for what an emulator can't show: is the voice loud and clear, does
your phone's battery saver let the alarm through overnight, and does an update keep your alarms?

## Before you start
1. Compare the "Show signing certificate" SHA-256 from CI with the app already on the
   phone. If they differ, the new APK will not install over the old one. Uninstalling
   to make it fit **deletes your saved alarms and recordings**, so note them first.
2. Alarm volume above zero, notifications allowed, phone charged.
3. Write down the phone model, Android version and build (CI run number).

## Where things are
- **Alarms** (home): your alarms. Tap one to change, test or delete it. Colours and the privacy policy: the gear.
- **Inside an alarm:** time, words and days. **Voice** has the natural voices, your phone's voices
  (language, accent, energy) and your own recording. **More options** has snooze, wake gently,
  weather and weekend sleep-in.
- **Sleep:** night clock, nap, wind-down sounds, bedtime routine and bedtime reminder.
- **Mornings:** your stats.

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

### Natural voices (PR #4)
| # | Test | How | Result | Date / phone / build |
|---|------|-----|--------|----------------------|
| N1 | Sounds natural | New alarm, tap Listen: does the voice sound like a person, and say every word? | ⬜ | |
| N2 | How long it takes | Type new words, tap Listen: note the seconds until it speaks. The phone stays usable | ⬜ | |
| N3 | Six voices | Voice: tap each one. All sound different and equally loud | ⬜ | |
| N4 | Rings on a locked phone | Alarm 3 min ahead, close WakeWord, lock the phone: the same voice wakes you, as loud as a phone voice would be | ⬜ | |
| N5 | Works offline | Airplane mode, new words, set an alarm: it is still the natural voice | ⬜ | |
| N6 | Your names and shorthand | Words with a name, "6am", "5 km" and an emoji: is it said as you would say it? | ⬜ | |
| N7 | Another language | Pick a language you speak next to the words: does the voice say it as you would? | ⬜ | |
| N8 | Weather | Weather on: the phone's voice reads it between your words, then the natural voice carries on | ⬜ | |
| N9 | Old alarms | An alarm from an earlier build still rings in its old voice, until you pick a natural one | ⬜ | |

### Other languages (PR #4)
Reported on 25 Dec: picking a language only changed the accent, and the alarm still spoke English when
it rang. (So an alarm did ring and speak, but on which phone, and whether it was locked, isn't known.)
Since then the words are translated too.

| # | Test | How | Result | Date / phone / build |
|---|------|-----|--------|----------------------|
| L1 | It really speaks the language | New alarm, tap "English" beside the words, pick Spanish: the words turn into Spanish, and Listen says them in Spanish | ⬜ | |
| L2 | The alarm rings in it | Set that alarm, close WakeWord, turn the internet off and lock the phone: it still wakes you in Spanish | ⬜ | |
| L3 | Good translations | In a language you speak, read the four suggestions (Another idea), then try words of your own. Which ones are wrong? | ⬜ | |
| L4 | Old alarms | Open an alarm that has a foreign voice and English words: it says so, and Translate with Google puts it right | ⬜ | |
| L5 | Mobile data | Without Wi-Fi, pick a new language: it asks before downloading | ⬜ | |
| L6 | Phone voices | Voice > Phone: Accent shows only voices for the alarm's language | ⬜ | |
| L7 | Old alarms unchanged | An alarm made before this build still rings in its English voice | ⬜ | |

### Layout, colours and features (PR #4)
| # | Test | How | Result | Date / phone / build |
|---|------|-----|--------|----------------------|
| T1 | Next alarm stands out | The alarm that rings next is on a dark card with the right countdown | ⬜ | |
| T2 | Time wheel | New alarm: spin the hours and minutes, tap a number beside the chosen one, switch AM/PM. It moves smoothly, stops exactly on a number, and the saved alarm shows that time | ⬜ | |
| T3 | Tap to edit | Tap an alarm: it opens with its details filled in. Change something and press Back: it asks before leaving | ⬜ | |
| T4 | Words | Another idea changes the words, Listen says them. Type your own: the keyboard doesn't cover the box | ⬜ | |
| T5 | Each theme | Gear: try Ocean (the starting one), Lavender, Sunrise, Forest. Is all text easy to read? | ⬜ | |
| T6 | Light / Dark / Auto | Try each; Auto follows the phone's dark mode setting | ⬜ | |
| T7 | Status bar readable | Clock and battery icons at the top visible in light and dark | ⬜ | |
| T8 | Theme remembered | Pick a theme, close the app fully, reopen | ⬜ | |
| T9 | Ring screen in each theme | Let an alarm ring in a dark and a light theme: Stop and Snooze easy to see | ⬜ | |
| T11 | Test ring | Open an alarm, tap Test this alarm: your voice plays, holding the button ends it, the alarm stays ON | ⬜ | |
| T12 | Ring screen readable | Real alarm: big time and phrase readable half-asleep; "Snooze … until" shows the right time | ⬜ | |
| T13 | Hold to stop | Ringing: a quick tap does nothing; holding ~1.5 s fills the bar, buzzes and stops. Letting go early resets it | ⬜ | |
| T14 | Hold with TalkBack | TalkBack on: double-tap the stop button stops the alarm (no hold needed) | ⬜ | |
| T15 | Snooze length | Set an alarm with 10 min snooze; when it rings, the button says "Snooze 10 min until …" and it rings again 10 min later (phone locked) | ⬜ | |
| T16 | Old alarms snooze 5 min | An alarm saved before this build still snoozes for 5 min | ⬜ | |
| T17 | Bedtime reminder | Sleep > Bedtime reminder, 8 h: a notification arrives 8 h before your next alarm; tapping it opens the app and does **not** start the alarm | ⬜ | |
| T18 | Bedtime follows alarms | Change or switch off an alarm: the reminder's time updates and no reminder comes for the switched-off alarm | ⬜ | |
| T19 | Weekend sleep-in rings later | Every-day 6:30 alarm with +1 h: Sat/Sun ring at 7:30, Mon–Fri still at 6:30 (on Friday night the alarm says it rings at 7:30) | ⬜ | |
| T20 | Sleep-in off removes the late ring | Set sleep-in to Off on that alarm: weekend ring goes back to 6:30, no extra 7:30 ring | ⬜ | |
| T21 | Fading in | Alarm with Wake gently > Fade the alarm in, 1 min (use Test, then a real locked-phone ring): starts quiet but clearly audible, full alarm volume by about 1 minute; phone's alarm volume slider unchanged afterwards | ⬜ | |
| T22 | Fading in with recording and fallback | Same with a recorded voice, and with Wi-Fi off and an online voice (fallback tone): both fade up too | ⬜ | |
| T23 | Sunrise glow appears on a locked phone | Alarm 15 min ahead with Wake gently > Brighten the screen first, 10 min, lock the phone, screen off: at 5 min ahead the screen turns on by itself, very dim and dark red, over the lock screen, with no sound | ⬜ | |
| T24 | Glow brightens, then hands over to the alarm | Over those minutes it moves to orange and warm light and gets brighter; when the alarm rings the glow closes and the ring screen or notification takes over | ⬜ | |
| T25 | Glow is not shown as the next alarm | While a glow is scheduled, the status bar / lock screen alarm time still shows the real alarm time, not the glow time | ⬜ | |
| T26 | Tap closes only the glow | Tap the glow: it closes and the screen can turn off, and the alarm still rings on time | ⬜ | |
| T27 | Glow off / deleted alarm | Switch the brightening to Off (or delete the alarm): no glow appears before it | ⬜ | |
| T28 | Lock screen is back after the alarm | After Stop (and after Snooze), press power and power again: the normal lock screen shows, not WakeWord. Opening WakeWord from a locked phone without an alarm still asks to unlock | ⬜ | |
| T29 | Night clock stays on, dim | Sleep > Night clock: black screen, dim red time and next alarm; the screen stays on for 15+ min and is clearly darker than normal in a dark room. Tap cycles Dim / Dimmer / Brighter | ⬜ | |
| T30 | Alarm takes over from the night clock | Leave the night clock open until an alarm rings: the ring screen appears at normal brightness; after Stop you're back on the Sleep tab, not the clock | ⬜ | |
| T31 | Night clock closes cleanly | Close with ✕ or Back: normal brightness returns and the screen times out as usual again | ⬜ | |
| T32 | Nap rings on a locked phone | Sleep > Nap, 10 min, lock the phone: it rings at the shown time with the ring screen and hold to stop | ⬜ | |
| T33 | Nap cancel and snooze | Start a nap and tap Cancel nap: nothing rings. Start another, Snooze it once: it rings again 5 min later, Stop clears it from Alarms and Sleep | ⬜ | |
| T34 | Nap survives a reboot | Start a 20-min nap, restart the phone and unlock it: the nap still rings on time | ⬜ | |
| T35 | Wind-down keeps playing when locked | Play Rain with a 15 min timer, look at the other tabs, lock the phone and wait 10 min: still playing (Android shows a media notification) | ⬜ | |
| T36 | Wind-down fades and stops on time | At the end of the timer it fades out over about a minute and stops, without the app open | ⬜ | |
| T37 | Alarm wins over wind-down | Start sounds, then let a nap or alarm ring: the sound stops and the alarm is heard; after Stop the sound doesn't resume | ⬜ | |
| T50 | Eight real, clearly different sounds | On the phone's own speaker, play each wind-down sound: Rain, Thunder, Waves, Stream, Campfire, Crickets, Soft music, Brown noise | ⬜ | On the user's phone (29 Dec): waves and brown noise sounded the same until build 183, and the computer-made sounds of build 185 weren't real enough. Now they are real recordings |
| T51 | Rain still sounds like rain after 10 minutes | Play Rain on the phone's own speaker and leave it on | ⬜ | Until build 183 it turned into static after a few minutes on the user's phone (29 Dec) |
| T52 | The voice is unhurried | Let an alarm with a natural voice ring for a minute: the words come slowly, with a pause of more than 2 seconds between them. Voice > Pace > Normal is quicker | ⬜ | The user found the video's voice more relaxing than the app's (30 Dec). Relaxed is the default now |
| T38 | A real morning is recorded | Let an alarm ring, snooze once, then Stop: the Mornings tab shows that morning with 1 snooze and the right 'Up at' time | ⬜ | |
| T39 | Time in bed appears | Open the night clock (or start wind-down) at bedtime, then stop the alarm next morning: 'In bed' shows a plausible duration | ⬜ | |
| T40 | Test rings and naps aren't counted | Use Test on an alarm and take a nap: neither appears in Recent mornings | ⬜ | |
| T41 | Bedtime routine ticks and resets | Tick some steps in the evening, close and reopen the app: ticks are kept. The next evening (after noon) all ticks are cleared, your steps are kept | ⬜ | |
| T42 | Routine edit and night clock | Edit: add and remove a step. Tick everything: Open the night clock appears and works | ⬜ | |
| T43 | Gradual wake sound fades in | Alarm 25 min ahead, Wake gently 20 min with Soft surf on, phone locked face up: glow starts at 20 min before, surf starts from silence about 10 min before and is clearly audible but soft by alarm time; no clicks | ⬜ | |
| T44 | Alarm takes over from the surf | At the alarm time the surf and glow stop and the voice alarm rings, easing in over about a minute | ⬜ | |
| T45 | Tap stops gradual wake early | Tap the glow during the surf: light and sound stop, the alarm still rings on time | ⬜ | |
| T46 | Weather is spoken | English voice, More options > Weather on, a real city chosen, phone online and locked: the phrase starts at once, a repeat within the first few adds today's weather, and it matches a weather app. The ring screen shows it too | ⬜ | |
| T47 | No internet, alarm unaffected | Same alarm in aeroplane mode: it rings on time and repeats the phrase, with no weather and no extra delay | ⬜ | |
| T48 | Extra early ring on a wet morning | With rain or snow forecast, set 'Extra early ring' to 15 min and open WakeWord before bed: the alarm says 'Rain expected'. Lock the phone: the extra ring sounds early, and after Stop the normal alarm STILL rings at its set time | ⬜ | |
| T49 | No extra ring on a dry morning | Same alarm with a dry forecast: no 'Rain expected' line, only the normal alarm rings | ⬜ | |
| T53 | Swiped away and opened again at once | Set an alarm 5 min ahead, swipe WakeWord away, open it again straight away, wait 10 seconds, lock the phone: it rings on time | ⬜ | Matters most on Xiaomi, Huawei, Oppo, Vivo and OnePlus phones, which can stop swiped-away apps |
| T10 | Alarms kept after update | Install this build over the last one: alarms and settings still there | ⬜ | |

## Known limits (not bugs)
- After a reboot, alarms can't ring until the phone has been unlocked once.
- iOS: the system alarm (AlarmKit, iOS 26.1+) can't speak the phrase or play the
  recording. You hear Apple's alarm sound, and the voice plays only once WakeWord is open.

#!/usr/bin/env python3
"""Ring checks on an Android emulator.

Fires real alarms, mostly with the app closed and the phone locked with a PIN, then checks that
the ring screen appears and that Stop and Snooze really silence the alarm. It moves the
emulator's clock instead of waiting, so it needs an emulator image that allows `adb root`.

    python3 ring_check.py <scenario>     (see SCENARIOS at the bottom)

It clears WakeWord's data and sets a PIN, so it refuses to run on anything but an emulator.
What it can't tell you: how the voice sounds, or whether a real phone's battery saver interferes.
"""
import base64
import hashlib
import json
import os
import re
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

PACKAGE = 'com.temidayoislearning.wakeword'
PIN = '1234'
MONDAY = datetime(2027, 1, 4)
WIDTH, HEIGHT = 412, 892  # a typical phone, in dp; resize() changes it
BOTTOM = HEIGHT  # where the navigation bar starts, or the screen ends; resize() measures it
QUICK = 7  # seconds from the first sound to the ring screen; Android can hold a service's notification back for 10
QUICK_ON_16 = 9  # the Android 16 emulator is slow just after it has started: 5 to 8 seconds where the others take 2
rang_at = 0.0
STOP_COLOUR = (127, 210, 234)  # the default theme's accent, which only the ring screen draws this wide
results = []


# --- Talking to the emulator -------------------------------------------------------------

def adb(*args, timeout=90):
    done = subprocess.run(['adb', *args], capture_output=True, text=True, timeout=timeout)
    return done.stdout + done.stderr


def shell(command):
    return adb('shell', command)


def screen():
    """Everything on screen now, or [] if Android can't describe it (for example mid-animation)."""
    for _ in range(4):
        if 'dumped to' in shell('uiautomator dump /sdcard/ring.xml'):
            try:
                return list(ET.fromstring(adb('exec-out', 'cat /sdcard/ring.xml')).iter('node'))
            except ET.ParseError:
                pass
        time.sleep(1)
    return []


def find(nodes, id=None, text=None):
    """Centre of a visible element, by test ID or exact text."""
    for node in nodes:
        if (id and node.get('resource-id') == id) or (text and (node.get('text') or '').lower() == text.lower()):
            left, top, right, bottom = map(int, re.findall(r'-?\d+', node.get('bounds')))
            x, y = (left + right) // 2, (top + bottom) // 2
            if bottom - top > 8 and 30 < y < BOTTOM - 4:
                return x, y
    return None


def tap(spot):
    shell(f'input tap {spot[0]} {spot[1]}')
    time.sleep(0.8)


def scroll_to(id=None, text=None, swipes=12):
    """Centre of an element, scrolling down to it if needed."""
    for _ in range(swipes):
        spot = find(screen(), id, text)
        if spot:
            return spot
        shell(f'input swipe {WIDTH // 2} {int(HEIGHT * .75)} {WIDTH // 2} {int(HEIGHT * .55)} 500')
        time.sleep(0.5)
    raise RuntimeError(f'Could not find {id or text!r} by scrolling')


def stop_button():
    """Centre of the Stop button as actually drawn, or None unless all of it can be seen.

    Reads the picture rather than the element list: the ring screen's animation can keep Android
    from describing it, and a button pushed off the bottom would still be listed.
    """
    raw = subprocess.run(['adb', 'exec-out', 'screencap'], capture_output=True, timeout=60).stdout
    if len(raw) < 16:
        return None
    width, height = struct.unpack('<II', raw[:8])
    if len(raw) < width * height * 4:
        return None  # nothing to capture while the screen is off
    pixels = raw[len(raw) - width * height * 4:]
    # Android 9 captures the emulator's own, smaller screen, with the app shrunk to fit in the middle.
    scale = min(width / WIDTH, height / HEIGHT)
    side, above = (width - WIDTH * scale) / 2, (height - HEIGHT * scale) / 2
    columns = range(int(side + 40 * scale), int(width - side - 40 * scale), 4)
    best = run = 0
    bottom = 0
    for y in range(height):
        start = y * width * 4
        hits = sum(all(abs(pixels[start + x * 4 + c] - STOP_COLOUR[c]) < 16 for c in range(3)) for x in columns)
        run = run + 1 if hits > len(columns) * 0.45 else 0  # the label covers the rest, more so with large text
        if run > best:
            best, bottom = run, y
    return (WIDTH // 2, int((bottom - best / 2 - above) / scale)) if best >= 60 * scale else None


def dark_at_the_bottom():
    """The strip under the ring screen, where the navigation buttons are, must not light up a dark bedroom."""
    raw = subprocess.run(['adb', 'exec-out', 'screencap'], capture_output=True, timeout=60).stdout
    width, height = struct.unpack('<II', raw[:8])
    pixels = raw[len(raw) - width * height * 4:]
    rows = [pixels[(y * width + x) * 4:(y * width + x) * 4 + 3] for y in (height - 6, height - 40) for x in range(4, width, 24)]
    return sorted(max(colour) for colour in rows)[len(rows) // 2] < 90


def snooze_button():
    listed = find(screen(), id='snooze-alarm')
    stop = stop_button()
    return listed or (stop and (stop[0], stop[1] - 75))  # it sits right above Stop


def wait_for(check, seconds, every=0.5):
    end = time.time() + seconds
    while time.time() < end:
        value = check()
        if value:
            return value
        time.sleep(every)
    return None


def device_time():
    return datetime.strptime(shell("date '+%Y-%m-%d %H:%M:%S'").strip(), '%Y-%m-%d %H:%M:%S')


def set_clock(when):
    shell(f'date {when:%m%d%H%M%Y.%S}')


def ringing():
    return bool(re.search(r'ServiceRecord\{[^}]*WakeWordAlarmAudioService', shell(f'dumpsys activity services {PACKAGE}')))


def armed():
    """The times at which Android itself is due to wake WakeWord, whatever the app's list says."""
    due = re.findall(r'Alarm\{\w+ type \d+ (?:origWhen|when) (\d+) [^}]*' + re.escape(PACKAGE), shell('dumpsys alarm'))
    return sorted({datetime.fromtimestamp(int(when) // 1000, timezone.utc).replace(tzinfo=None) for when in due})


def playing(content, player=''):
    """Whether something of this kind (SPEECH, SONIFICATION) is sounding on the alarm channel now.

    Natural voices and recordings are played by a MediaPlayer, the phone's own voice by an AudioTrack.
    """
    return any('USAGE_ALARM' in line and 'state:started' in line and f'CONTENT_TYPE_{content}' in line and player in line
               for line in shell('dumpsys audio').splitlines() if 'AudioPlaybackConfiguration' in line)


def muted_by_android():
    """Android 17 silences sound from apps it thinks have no business making any, and only says so here."""
    said = shell('dumpsys audio') + adb('logcat', '-d')
    # "Would be" is only a warning about a stricter rule for apps made for newer Android versions.
    return sorted({line.strip()[-200:] for line in said.splitlines() if 'AudioHardening' in line and 'would be' not in line})


def clips():
    """The natural voice's finished clips."""
    listed = shell(f'ls /data/data/{PACKAGE}/files/natural-voice/')
    return [name for name in listed.split() if name.endswith('.wav')]


def wait_for_clip():
    started = time.time()
    made = wait_for(clips, 120, every=1)
    said = re.findall(r'made \d+ ms of speech in \d+ ms', adb('logcat', '-d', '-s', 'WakeWordVoice:V'))
    report('the natural voice is made', made, f"{said[-1] if said else 'no word from the app'}, ready {time.time() - started:.0f} s after saving")
    if not made:
        print('\n'.join(adb('logcat', '-d', '-s', 'WakeWordVoice:V', 'AndroidRuntime:E', 'libc:F', 'DEBUG:F', 'sherpa-onnx:V').splitlines()[-30:]))
    return made


def top_activity():
    found = re.search(r'(?:topResumedActivity=|mResumedActivity: |ResumedActivity: )(.*)', shell('dumpsys activity activities'))
    return found.group(1) if found else ''


# --- Reporting ---------------------------------------------------------------------------

def report(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{f'  [{detail}]' if detail else ''}", flush=True)
    return bool(ok)


def photo(name):
    png = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout
    with open(f'ring-{name}.png', 'wb') as file:
        file.write(png)
    if os.environ.get('RING_PHOTOS_IN_LOG'):
        text = base64.b64encode(png).decode()
        for start in range(0, len(text), 3000):
            print(f'PHOTO {name} {text[start:start + 3000]}')


def diagnose():
    print('--- on top:', top_activity())
    print('--- screen:', re.findall(r'mWakefulness=\w+|Display Power: state=\w+', shell('dumpsys power; dumpsys display')),
          re.findall(r'mCurrentFocus=.*|mShowingLockscreen=\w+|isKeyguardShowing=\w+|mKeyguardOccluded=\w+|KeyguardShowing=\w+', shell('dumpsys window'))[:6])
    print('--- full-screen alert:', [line[-220:] for line in adb('logcat', '-d').splitlines()
                                    if re.search(r'full.?screen.?intent|FullScreenIntent|FSI|device wake-up', line, re.I)][-8:])
    print('--- on screen:', [node.get('text') for node in screen() if node.get('text')][:30])
    print('--- app log:')
    print('\n'.join(adb('logcat', '-d', '-v', 'brief', '-s', 'ReactNativeJS', 'AndroidRuntime:E', 'ActivityManager:W').splitlines()[-25:]))


# --- Steps shared by the scenarios ---------------------------------------------------------

def prepare():
    adb('root')
    adb('wait-for-device')
    time.sleep(2)
    if 'ranchu' not in shell('getprop ro.hardware') and 'goldfish' not in shell('getprop ro.hardware'):
        sys.exit('This is not an emulator. Refusing to clear data or set a PIN.')
    shell('cmd uimode night no')  # the dark theme uses the Stop colour outside the ring screen too
    for setting in ('global auto_time 0', 'global auto_time_zone 0', 'system screen_off_timeout 1800000'):
        shell(f'settings put {setting}')
    shell(f'pm clear {PACKAGE}')
    shell(f'pm grant {PACKAGE} android.permission.POST_NOTIFICATIONS')
    shell(f'appops set {PACKAGE} USE_FULL_SCREEN_INTENT allow')
    resize(WIDTH, HEIGHT)


def resize(width, height, font_scale=1.0, density=160):
    global WIDTH, HEIGHT, BOTTOM
    WIDTH, HEIGHT = width, height
    shell(f'wm size {width}x{height}')
    shell(f'wm density {density}')  # at 160 one pixel is one dp, which keeps the arithmetic simple
    shell(f'settings put system font_scale {font_scale}')
    time.sleep(2)
    windows = shell('dumpsys window')
    bars = re.findall(r'type=(?:ITYPE_NAVIGATION_BAR|navigationBars) frame=\[\d+,(\d+)\]\[\d+,\d+\] visible=true', windows)
    bars += re.findall(r'NavigationBar\w*\}:.*?[ (]m?[fF]rame=\[\d+,(\d+)\]\[\d+,\d+\]', windows, re.S)[:1] if not bars else []
    BOTTOM = min([height] + [int(top) for top in bars if height * .7 < int(top)])
    print(f'screen {width}x{height}, usable down to {BOTTOM}')


def open_app():
    shell(f'monkey -p {PACKAGE} -c android.intent.category.LAUNCHER 1')


def start_app(at):
    set_clock(at)
    for attempt in (1, 2):  # a phone that has only just started can put its home screen back on top
        open_app()
        if wait_for(lambda: find(screen(), id='new-alarm'), 60):
            return
        print('the app is not showing; on top:', top_activity(), '; running:', shell(f'pidof {PACKAGE}').strip() or 'no')
        print('\n'.join(adb('logcat', '-d', '-s', 'AndroidRuntime:E', 'DEBUG:F', 'libc:F').splitlines()[-20:]))
    raise RuntimeError('The app did not open')


def make_alarm(once=False, glow=None, early=None, phrase=None):
    """Create a 7:00 AM alarm in the app itself, weekdays unless `once`."""
    start_app(MONDAY.replace(hour=6, minute=30))
    tap(scroll_to(id='new-alarm'))
    if phrase:
        type_words(phrase, picture='keyboard')
    tap(scroll_to(id='once' if once else 'weekdays'))
    if glow or early:
        tap(scroll_to(id='more-row'))
        for row, choice in (('option-gentle', glow and f'glow-{glow}'), ('option-weather', early and f'early-{early}')):
            if choice:
                tap(scroll_to(id=row))
                tap(scroll_to(id=choice))
        tap(scroll_to(id='page-done'))
    save_alarm()


def type_words(phrase, picture=None):
    """Replace what the alarm in the editor says."""
    tap(scroll_to(id='phrase-input'))
    shell('input keyevent' + ' 112' * 50 + ' 67' * 50)  # deletes the old words, on both sides of the cursor
    shell(f"input text '{phrase.replace(' ', '%s')}'")
    time.sleep(1)
    if picture:
        photo(picture)
    if 'mInputShown=true' in shell('dumpsys input_method'):
        shell('input keyevent 4')
        time.sleep(1)


def save_alarm(button='set-alarm'):
    tap(scroll_to(id=button))
    # A busy emulator can take a while: saving is over when home is back, or a warning is shown.
    wait_for(lambda: find(screen(), id='next-alarm') or find(screen(), text='Later'), 30)
    later = find(screen(), text='Later')
    if later:
        print('the app warned:', [node.get('text') for node in screen() if node.get('text')][-4:])
        tap(later)
    since = time.time()
    # Clearing the app's data before the test also stops it. If Android's alarm service only hears of that now,
    # it wipes the new alarm (see `wiped`), and the app puts it back within a minute.
    due = wait_for(armed, 70)
    if time.time() - since > 4:
        print(f'Android had the alarm only after {time.time() - since:.0f} seconds')
        print_stop_messages()
    if not report('alarm is scheduled with Android', due, ', '.join(f'{time_due:%a %H:%M}' for time_due in due or [])):
        said = shell('dumpsys alarm')  # a very busy emulator can fail to answer in time, and says so at the end
        print('Android said', len(said), 'characters about its alarms, ending:', said[-300:], '\nWakeWord in it:', said.count(PACKAGE), 'times')


def print_stop_messages():
    """When Android sent its message that WakeWord was stopped, and when that arrived."""
    lines = shell('dumpsys activity broadcasts history').splitlines()
    for number, line in enumerate(lines):
        if 'PACKAGE_RESTARTED' in line and PACKAGE in ' '.join(lines[max(0, number - 3):number + 4]):
            print('  ', ' | '.join(part.strip() for part in lines[number:number + 4])[:400])


def wipe_alarms():
    """What Android tells its own services after stopping an app. On hearing it, the alarm service drops all the app's alarms."""
    uid = re.search(r'uid:(\d+)', shell(f'pm list packages -U {PACKAGE}')).group(1)
    for _ in range(2):  # the app may put them back before this can see them gone
        shell(f'am broadcast -a android.intent.action.PACKAGE_RESTARTED -d package:{PACKAGE} --ei android.intent.extra.UID {uid}')
        if wait_for(lambda: not armed(), 10, every=0.2):
            return True
    return False


def start_nap():
    for step in ('tab-sleep', 'sleep-nap', 'nap-10'):
        tap(scroll_to(id=step))


def edit_saved_data(change):
    """Change what the closed app has saved. `change` gets the saved values and returns new ones."""
    folder = f'/data/data/{PACKAGE}/databases'
    with tempfile.TemporaryDirectory() as local:
        for part in ('RKStorage', 'RKStorage-wal', 'RKStorage-shm'):
            adb('pull', f'{folder}/{part}', f'{local}/{part}')
        store = sqlite3.connect(f'{local}/RKStorage')
        saved = dict(store.execute('SELECT key, value FROM catalystLocalStorage'))
        store.executemany('INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES (?, ?)', change(saved).items())
        store.commit()
        store.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        store.close()
        owner = shell(f'stat -c %u:%g {folder}/RKStorage').strip()
        adb('push', f'{local}/RKStorage', f'{folder}/RKStorage')
        shell(f'rm -f {folder}/RKStorage-wal {folder}/RKStorage-shm; chown {owner} {folder}/RKStorage; restorecon {folder}/RKStorage')


def leave_app(kill, swipe_away=True):
    """Go home. With `kill`, also close the app, so an alarm has to start it from nothing.

    It is closed as if swiped away from Recents, or, without `swipe_away`, as when Android
    closes it to free memory: then Recents still lists it and can reopen it.
    """
    shell('input keyevent 3')
    time.sleep(3)
    if kill:
        if swipe_away:
            for task in re.findall(r'taskId=(\d+): ' + re.escape(PACKAGE), shell('am stack list')):
                shell(f'am stack remove {task}')
            time.sleep(1)
        for pid in shell(f'pidof {PACKAGE}').split():
            shell(f'kill -9 {pid}')
        time.sleep(1)
        report('app is closed', not shell(f'pidof {PACKAGE}').strip())


def screen_off(pin=True):
    if pin:
        shell(f'locksettings set-pin {PIN}')
    shell('input keyevent 26')
    time.sleep(3)
    report('screen is off' + (' and locked with a PIN' if pin else ''), 'mWakefulness=Awake' not in shell('dumpsys power'))


def ring_at(when, name='alarm rings on time'):
    global rang_at
    set_clock(when - timedelta(seconds=8))
    rang = report(name, wait_for(ringing, 40), f'phone clock {device_time():%H:%M:%S}')
    rang_at = time.time()
    if rang and int(shell('getprop ro.build.version.sdk').strip() or 0) >= 34:
        types = re.findall(r'isForeground=true.*? types=(?:0x)?0*([0-9a-fA-F]+)', shell(f'dumpsys activity services {PACKAGE}'))
        if types:
            report("Android accepts it as an alarm's service", '400' in types, f'types {types}')
    return rang


def open_from_notification():
    shell('cmd statusbar expand-notifications')
    time.sleep(2)
    spot = wait_for(lambda: find(screen(), text='WakeWord alarm'), 15)
    if report('the alarm notification is there', spot):
        tap(spot)


def expect_ring_screen(name, seconds=30):
    """The ring screen is up and its Stop button is fully visible. Straight after a ring, it must be quick too."""
    global rang_at
    straight_after = time.time() - rang_at < 3
    spot = wait_for(stop_button, seconds)
    waited, rang_at = time.time() - rang_at, 0.0
    report(name, spot, f'phone clock {device_time():%H:%M:%S}')
    if spot and straight_after:
        limit = QUICK_ON_16 if shell('getprop ro.build.version.sdk').strip() == '36' else QUICK
        report(f'it takes less than {limit} seconds', waited < limit, f'{waited:.1f} s')
    if not spot:
        photo('no-stop-button')
        diagnose()
    return spot


def quiet_for(seconds):
    end = time.time() + seconds
    while time.time() < end:
        if ringing():
            return False
        time.sleep(1)
    return True


def hold_to_stop(spot):
    for attempt in ('first try', 'second try'):  # a busy phone can miss the start of a hold
        shell(f'input swipe {spot[0]} {spot[1]} {spot[0]} {spot[1]} 3000')
        if wait_for(lambda: not ringing(), 4):
            break
    if not report('holding Stop silences it', not ringing(), attempt):
        photo('would-not-stop')
        diagnose()
    report('it stays silent', quiet_for(15), f'phone clock {device_time():%H:%M:%S}')


def snooze_then_stop(first_minute):
    """Snooze in the very first minute, wait out the five minutes, then stop for good."""
    spot = snooze_button()
    set_clock(first_minute + timedelta(seconds=5))
    if not report('Snooze button is there', spot):
        return
    tap(spot)
    snoozed_at = device_time()
    time.sleep(2)
    report('Snooze silences it', not ringing())
    report('it stays silent while snoozed', quiet_for(15), f'phone clock {device_time():%H:%M:%S}')
    set_clock(snoozed_at + timedelta(minutes=5, seconds=-6))
    report('it rings again after 5 minutes', wait_for(ringing, 30), f'phone clock {device_time():%H:%M:%S}')
    again = expect_ring_screen('ring screen is back after the snooze')
    if again:
        hold_to_stop(again)


# --- Scenarios -----------------------------------------------------------------------------

def sleep_sounds():
    """Every wind-down sound plays, and the last one goes on with the phone locked."""
    def sounding():
        return sum('USAGE_MEDIA' in line and 'state:started' in line for line in shell('dumpsys audio').splitlines() if 'AudioPlaybackConfiguration' in line)

    start_app(MONDAY.replace(hour=22, minute=0))
    tap(find(screen(), id='tab-sleep'))
    tap(scroll_to(id='sleep-sounds'))
    ids = sorted({node.get('resource-id') for node in screen() if re.fullmatch(r'wind-down-[a-z-]*[a-z]', node.get('resource-id') or '')} - {'wind-down-play'})
    report('there are eight sounds', len(ids) == 8, str(ids))
    photo('sounds')
    for number, sound in enumerate(ids):
        tap(scroll_to(id=sound))
        if not number:
            tap(scroll_to(id='wind-down-play'))
        time.sleep(2)
        report(f'{sound} plays, and nothing else does', wait_for(lambda: sounding() == 1, 10), f'{sounding()} playing')
    screen_off()
    time.sleep(45)
    report('it plays on with the phone locked', sounding() == 1)
    report('nothing crashed', not find(screen(), text='Something went wrong') and 'FATAL EXCEPTION' not in adb('logcat', '-d', '-s', 'AndroidRuntime:E'))


def opens():
    """First use: every screen opens, and the time picked on the wheel is the time Android gets."""
    def shows(name, **what):
        if not report(name, wait_for(lambda: find(screen(), **what), 12)):
            photo('missing')
            diagnose()

    start_app(MONDAY.replace(hour=6, minute=30))
    shows('home invites a first alarm', id='no-alarms')
    photo('home-empty')
    tap(scroll_to(id='new-alarm'))
    shows('the editor opens', id='wheel-hour')
    photo('editor')
    for wheel in ('wheel-hour', 'wheel-minute'):
        x, y = find(screen(), id=wheel)
        shell(f'input swipe {x} {y + 45} {x} {y - 45} 250')
        time.sleep(1.5)
    photo('wheel')
    tap(scroll_to(id='voice-row'))
    shows('the natural voices are offered', id='natural-6')
    photo('voice')
    tap(scroll_to(id='voice-phone'))
    tap(scroll_to(id='accent-selector'))
    shows('the accents open', id='accent-panel')
    tap(scroll_to(id='voice-natural'))
    shell('input keyevent 4')
    time.sleep(1)
    shows('Back returns to the alarm', id='wheel-hour')
    shell('input keyevent 4')
    time.sleep(1)
    shows('Back again asks before leaving', id='confirm-sheet')
    photo('question')
    save_alarm(button='confirm-yes')
    shown = next((node.get('text') for node in screen() if re.fullmatch(r'\d+:\d\d [AP]M', node.get('text') or '')), 'no time')
    due = [f'{when:%I:%M %p}'.lstrip('0') for when in armed()]
    report('the wheel changed the time, and Android has the time shown', shown != '7:00 AM' and set(due) == {shown}, f'{shown} on the card, {sorted(set(due))} in Android')
    photo('home')
    tap(find(screen(), id='settings-button'))
    build = re.search(r'versionCode=(\d+)', shell(f'dumpsys package {PACKAGE}')).group(1)
    seen = [node.get('text') for node in screen() if (node.get('text') or '').startswith('Version')]
    report('the settings show which version this is', any(f'({build})' in text for text in seen), f'{seen}, build {build}')
    tap(find(screen(), id='settings-button'))
    shell('cmd uimode night yes')
    time.sleep(3)
    photo('home-dark')
    shell('cmd uimode night no')
    time.sleep(3)
    tap(find(screen(), id='tab-sleep'))
    shows('Sleep opens', id='sleep-nap')
    photo('sleep')
    tap(find(screen(), id='tab-mornings'))
    shows('Mornings opens', id='stats-empty')
    tap(find(screen(), id='tab-sleep'))
    tap(scroll_to(id='night-clock-button'))
    time.sleep(3)
    photo('night-clock')
    report('the night clock is dark right down to the edge', dark_at_the_bottom())
    tap(find(screen(), id='night-clock-close') or (WIDTH - 40, 60))
    shows('closing it leads back to Sleep', id='night-clock-button')
    shell('input keyevent 4')
    time.sleep(1)
    shows('Back leads home', id='new-alarm')
    report('no error screen', not find(screen(), text='Something went wrong'))
    shell('input keyevent 3')
    time.sleep(2)
    shell(f'input swipe {WIDTH // 2} {int(HEIGHT * .8)} {WIDTH // 2} {int(HEIGHT * .2)} 300')  # every app, with its icon
    time.sleep(3)
    photo('app-icon')


def repeating():
    """Weekday alarm, app closed, PIN lock."""
    make_alarm()
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    report('it is dark right down to the edge', dark_at_the_bottom())
    photo('repeating')
    if not spot:
        return
    tap(spot)
    time.sleep(1.5)
    report('a quick tap does not stop it', ringing())
    # Stop within the first minute: the app must not start the same alarm again.
    set_clock(MONDAY.replace(hour=7, second=5))
    hold_to_stop(spot)
    report('the lock screen is back', not any(node.get('package') == PACKAGE for node in screen()))


def one_time_no_pin():
    """'Once' alarm, app closed, screen off, no PIN."""
    one_time(pin=False)


def one_time(pin=True):
    """'Once' alarm, app closed, PIN lock."""
    make_alarm(once=True)
    leave_app(kill=True)
    screen_off(pin)
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen shows for a one-time alarm')
    photo('one-time')
    if spot:
        hold_to_stop(spot)


def snooze_repeating():
    """Phone in use: open a weekday alarm from its notification and snooze it straight away."""
    make_alarm()
    leave_app(kill=True)
    ring_at(MONDAY.replace(hour=7))
    open_from_notification()
    if expect_ring_screen('tapping the notification shows the ring screen'):
        snooze_then_stop(MONDAY.replace(hour=7))


def phone_in_use():
    """Phone in use: open a weekday alarm from its notification and stop it straight away."""
    make_alarm()
    leave_app(kill=True)
    ring_at(MONDAY.replace(hour=7))
    open_from_notification()
    spot = expect_ring_screen('tapping the notification shows the ring screen')
    if spot:
        # WakeWord stays open after this, so its own clock must not start the same alarm again.
        set_clock(MONDAY.replace(hour=7, second=5))
        hold_to_stop(spot)


def snooze_one_time():
    """Snooze a 'Once' alarm that rang with the app still open in the background."""
    make_alarm(once=True)
    leave_app(kill=False)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    if expect_ring_screen('ring screen shows over the PIN lock'):
        snooze_then_stop(MONDAY.replace(hour=7))


def opened_late():
    """Pop-up not allowed: the user opens WakeWord from its icon two minutes into the ring."""
    make_alarm()
    leave_app(kill=True)
    shell(f'appops set {PACKAGE} USE_FULL_SCREEN_INTENT deny')
    ring_at(MONDAY.replace(hour=7))
    set_clock(MONDAY.replace(hour=7, minute=2, second=10))
    open_app()
    spot = expect_ring_screen('opening the app from its icon shows the ring screen')
    if spot:
        hold_to_stop(spot)


def reopened_later():
    """A ring opened the app; hours later it is reopened from Recents and must stay silent."""
    make_alarm()
    leave_app(kill=True)
    screen_off(pin=False)
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen shows with the screen off')
    if not spot:
        return
    hold_to_stop(spot)
    shell('wm dismiss-keyguard')
    time.sleep(1)
    leave_app(kill=True, swipe_away=False)
    set_clock(MONDAY.replace(hour=14))
    shell('input keyevent 187')
    time.sleep(3)
    tap((WIDTH // 2, HEIGHT // 2 - 40))
    if not wait_for(lambda: PACKAGE in top_activity(), 15):
        print('Recents did not reopen it; using the icon instead')
        open_app()
    report('app is open again', wait_for(lambda: PACKAGE in top_activity(), 20))
    report('reopening it at 2 PM does not ring', quiet_for(20), f'phone clock {device_time():%H:%M:%S}')


def reopened_at_once():
    """Stopped, closed and opened again, all within the minute it was set for: it must not ring twice."""
    make_alarm()
    leave_app(kill=True)
    screen_off(pin=False)
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen shows with the screen off')
    if not spot:
        return
    hold_to_stop(spot)
    shell('wm dismiss-keyguard')
    leave_app(kill=True)
    set_clock(MONDAY.replace(hour=7, second=25))
    open_app()
    report('the app is open again', wait_for(lambda: PACKAGE in top_activity(), 20))
    report('and does not ring again', quiet_for(25) and not stop_button(), f'phone clock {device_time():%H:%M:%S}')


def nap():
    """Nap, snoozed once, with the app open in the background."""
    start_app(MONDAY.replace(hour=13))
    start_nap()
    started = device_time()
    time.sleep(2)
    leave_app(kill=False)
    screen_off()
    ring_at(started + timedelta(minutes=10), 'nap rings after 10 minutes')
    if expect_ring_screen('ring screen shows for the nap'):
        snooze_then_stop(device_time().replace(second=0))


def nap_closed():
    """Nap with the app closed."""
    start_app(MONDAY.replace(hour=13))
    start_nap()
    started = device_time()
    time.sleep(2)
    leave_app(kill=True)
    screen_off()
    ring_at(started + timedelta(minutes=10), 'nap rings after 10 minutes')
    spot = expect_ring_screen('ring screen shows for the nap')
    if spot:
        hold_to_stop(spot)


def gradual_wake_no_pin():
    """Glow, then surf, then the alarm, on a phone without a PIN. With the screen on, Android won't open the ring screen."""
    gradual_wake(pin=False)


def gradual_wake(pin=True):
    """Glow, then surf, then the alarm, over the PIN lock."""
    make_alarm(glow=10)
    leave_app(kill=True)
    screen_off(pin)
    set_clock(MONDAY.replace(hour=6, minute=49, second=52))
    report('glow shows over the lock screen', wait_for(lambda: 'SunriseGlowActivity' in top_activity(), 40), top_activity())
    report('the glow does not ring', not ringing())
    set_clock(MONDAY.replace(hour=6, minute=58))
    time.sleep(4)
    photo('glow')
    report('soft surf is playing on the alarm channel', playing('SONIFICATION'))
    report('it is the real ocean waves', 'plays the ocean waves' in adb('logcat', '-d', '-s', 'WakeWordSurf:V'))
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen replaces the glow')
    photo('after-glow')
    report('glow is closed', 'SunriseGlowActivity' not in shell('dumpsys activity activities'))
    if spot:
        hold_to_stop(spot)


def reboot():
    """Restart the phone, unlock it once, and the alarm still rings."""
    make_alarm()
    adb('reboot')
    adb('wait-for-device', timeout=180)
    booted = wait_for(lambda: shell('getprop sys.boot_completed').strip() == '1', 180, every=2)
    adb('root')
    adb('wait-for-device')
    report('phone restarted', booted)
    time.sleep(20)  # let Android deliver its "boot completed" message
    shell('wm dismiss-keyguard')
    now = device_time()
    due = now.replace(hour=7, minute=0, second=0)
    while due <= now + timedelta(minutes=1) or due.weekday() > 4:
        due += timedelta(days=1)
    screen_off(pin=False)
    ring_at(due, 'alarm rings after a restart')
    spot = expect_ring_screen('ring screen shows after a restart')
    if spot:
        hold_to_stop(spot)


def app_open():
    """WakeWord is open on an alarm being edited: a test ring, then the real alarm, snoozed and stopped."""
    make_alarm()
    tap(scroll_to(id='next-alarm'))
    tap(scroll_to(id='test-alarm'))
    spot = expect_ring_screen('Test shows the ring screen')
    if spot:
        hold_to_stop(spot)
    report('the alarm is still set after the test', MONDAY.replace(hour=7) in armed())
    tap(scroll_to(id='delete-alarm'))
    report('a question is open', find(screen(), id='confirm-no'))
    ring_at(MONDAY.replace(hour=7))
    if expect_ring_screen('the ring screen covers the editor and the question'):
        snooze_then_stop(MONDAY.replace(hour=7))


def early_ring():
    """Extra ring for rain: it sounds first, and stopping it leaves the normal alarm to ring."""
    normal = MONDAY.replace(hour=7)
    early = normal - timedelta(minutes=15)
    make_alarm(early=15)
    leave_app(kill=True)

    def rain_expected(saved):
        def ms(when):
            return int(when.replace(tzinfo=timezone.utc).timestamp() * 1000)
        alarm = json.loads(saved['wakeword.alarms.v1'])[0]
        return {
            'wakeword.weather.v1': json.dumps({'name': 'London', 'latitude': 51.51, 'longitude': -0.13}),
            'wakeword.early.v1': json.dumps([{'alarmId': alarm['id'], 'at': ms(early), 'alarmAt': ms(normal), 'reason': 'rain'}]),
        }

    # Real weather can't be relied on for a test. Offline, the app keeps the decision it saved.
    edit_saved_data(rain_expected)
    shell('svc wifi disable; svc data disable')
    open_app()
    report('the extra ring is planned', wait_for(lambda: early in armed(), 25, every=2))
    report('the normal alarm is still set', normal in armed())
    leave_app(kill=True)
    screen_off()
    ring_at(early, 'the extra ring sounds 15 minutes early')
    spot = expect_ring_screen('ring screen shows for the extra ring')
    photo('early-ring')
    if not spot:
        return
    hold_to_stop(spot)
    report('the normal alarm is still set after stopping it', normal in armed())
    ring_at(normal, 'the normal alarm rings too')
    spot = expect_ring_screen('ring screen shows for the normal alarm')
    if spot:
        hold_to_stop(spot)


def natural_voice():
    """No speech engine on this phone, so speech can only be the natural voice. It is made once, then played."""
    make_alarm()
    if not wait_for_clip():
        return
    data = subprocess.run(['adb', 'exec-out', f'cat /data/data/{PACKAGE}/files/natural-voice/{clips()[0]}'], capture_output=True, timeout=60).stdout
    if os.environ.get('RING_PHOTOS_IN_LOG'):  # to check afterwards that it says the right words
        text = base64.b64encode(data).decode()
        for start in range(0, len(text), 3000):
            print(f'CLIP phrase {text[start:start + 3000]}')
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the natural voice is speaking', wait_for(lambda: playing('SPEECH', 'MediaPlayer'), 10))
    time.sleep(8)
    report('it keeps repeating', wait_for(lambda: playing('SPEECH', 'MediaPlayer'), 5))
    report('no fallback tone', not playing('SONIFICATION'))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    photo('natural-voice')
    if spot:
        hold_to_stop(spot)


def phone_file():
    """The very file people install. This emulator translates its code, which is slow, so the alarm says very little."""
    make_alarm(phrase='Wake up')
    # The app also made a clip of the words it suggested, so look for this one: see file() in NaturalVoice.kt.
    clip = hashlib.sha256(b'1|0|Wake up|relaxed').hexdigest()[:32] + '.wav'
    made = wait_for(lambda: clip in clips(), 480, every=3)
    print('the natural voice', 'was made' if made else f'was still being made after 8 minutes, so the phone speaks instead (clips so far: {len(clips())})')
    report('the app is still running', shell(f'pidof {PACKAGE}').strip())
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the alarm speaks', wait_for(lambda: playing('SPEECH', 'MediaPlayer' if made else ''), 30))
    spot = expect_ring_screen('ring screen shows over the PIN lock', seconds=90)
    if spot:
        hold_to_stop(spot)


def natural_voice_missing():
    """The clip is gone, and this phone has no speech engine: the alarm must still sound, as a tone."""
    make_alarm()
    wait_for_clip()
    leave_app(kill=True)
    shell(f'rm -rf /data/data/{PACKAGE}/files/natural-voice')
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the alarm tone is sounding', wait_for(lambda: playing('SONIFICATION'), 15))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def no_alarm_tone():
    """The last resort: no clip, no speech engine, and the phone's own alarm tone is set to "None"."""
    make_alarm()
    wait_for_clip()
    leave_app(kill=True)
    shell(f'rm -rf /data/data/{PACKAGE}/files/natural-voice')
    shell('settings delete system alarm_alert')
    shell('settings delete system alarm_alert_cache')
    print('the phone\'s alarm tone is now:', shell('settings get system alarm_alert').strip())
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report("WakeWord's own tone is sounding", wait_for(lambda: playing('SONIFICATION', 'MediaPlayer'), 15))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def natural_voice_crash():
    """Making speech takes the whole app down. WakeWord must not try again, must stay open, and must still ring."""
    folder = f'/data/data/{PACKAGE}/files/natural-voice'
    shell('settings put global hide_error_dialogs 1')
    make_alarm(phrase='Good morning, it is time to get up, the coffee is ready and your first class starts at nine')
    wait_for_clip()
    leave_app(kill=True)
    shell(f'rm -f {folder}/*')
    open_app()
    started = wait_for(lambda: 'unfinished' in shell(f'ls {folder}'), 40, every=0.1)
    shell(f'kill -SEGV $(pidof {PACKAGE})')
    crashed = started and wait_for(lambda: not shell(f'pidof {PACKAGE}').strip(), 15)
    if not report('the app crashed while making the clip', crashed and not clips()):
        return
    time.sleep(3)
    open_app()
    running = wait_for(lambda: shell(f'pidof {PACKAGE}').strip(), 20)
    report('opened again, it stays open', running and not wait_for(lambda: shell(f'pidof {PACKAGE}').strip() != running, 25))
    report('it did not try again', not clips())
    report('the alarm is still set', MONDAY.replace(hour=7) in armed())
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the alarm tone is sounding', wait_for(lambda: playing('SONIFICATION'), 15))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def natural_voice_weather():
    """Needs a speech engine and internet: the phone's voice reads the weather between the natural voice's words."""
    start_app(MONDAY.replace(hour=6, minute=30))
    for step in ('new-alarm', 'more-row', 'option-weather', 'weather-toggle', 'weather-query'):
        tap(scroll_to(id=step))
    shell('input text London')
    shell('input keyevent 4')
    time.sleep(1)
    tap(scroll_to(id='weather-search'))
    if not wait_for(lambda: find(screen(), id='weather-result-0'), 20):
        report('the weather service answers (nothing else can be checked without it)', False)
        return
    tap(scroll_to(id='weather-result-0'))
    tap(scroll_to(id='page-done'))
    save_alarm()
    wait_for_clip()
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the natural voice is speaking', wait_for(lambda: playing('SPEECH', 'MediaPlayer'), 10, every=0.2))
    report('the phone reads the weather', wait_for(lambda: playing('SPEECH', 'AudioTrack'), 30, every=0.2))
    report('then the natural voice carries on', wait_for(lambda: playing('SPEECH', 'MediaPlayer') and not playing('SPEECH', 'AudioTrack'), 30, every=0.2))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def voice():
    """The phone's own voice. Needs a system image with a speech engine: the phrase is spoken, not a tone."""
    print('speech engines:', shell('cmd package query-services --brief -a android.intent.action.TTS_SERVICE').split())
    make_alarm()
    for step in ('next-alarm', 'voice-row', 'voice-phone', 'language-row'):
        tap(scroll_to(id=step))
    report('the language page opens', find(screen(), id='language-en'))
    tap(scroll_to(id='page-done'))
    tap(scroll_to(id='accent-selector'))
    report('the accents open', find(screen(), id='accent-panel'))
    photo('accents')
    tap(scroll_to(id='page-done'))
    save_alarm()
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the phrase is being spoken by the phone', wait_for(lambda: playing('SPEECH', 'AudioTrack'), 20, every=0.3))
    report('it is spoken again', wait_for(lambda: not playing('SPEECH'), 20, every=0.3) and wait_for(lambda: playing('SPEECH'), 20, every=0.3))
    report('no fallback tone', not playing('SONIFICATION'))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def words():
    """What the alarm in the editor will say."""
    return next((node.get('text') or '' for node in screen() if node.get('resource-id') == 'phrase-input'), None)


def pick_language(code):
    """Pick a language next to the words, download it if the phone asks, and return the translated words."""
    tap(scroll_to(id='language-button'))
    tap(scroll_to(id=f'language-{code}', swipes=40))
    started = time.time()
    while time.time() - started < 240 and not find(screen(), id='phrase-input'):
        again = find(screen(), id='translation-retry')
        if again:
            print('the app says:', [node.get('text') for node in screen() if re.search(r'download|translated|internet|room', node.get('text') or '')])
            tap(again)
        time.sleep(1)
    said = words()
    print(f'TRANSLATED {code} in {time.time() - started:.0f} s: {said}')
    return said or ''


def language():
    """Pick another language: the words are translated on the phone, and that is what rings, without internet."""
    start_app(MONDAY.replace(hour=6, minute=30))
    tap(scroll_to(id='new-alarm'))
    english = words()
    shell('svc wifi disable; svc data disable')
    suggested = pick_language('es')
    report('the suggested words are in Spanish at once, without internet', suggested == '¡Buenos días! Es hora de levantarse', suggested)
    report('Google is not credited for those', not find(screen(), id='translated-by-google'))
    for _ in range(4):  # all four ideas, back to the first
        before = words()
        tap(scroll_to(id='phrase-idea'))
        wait_for(lambda: words() != before, 20)
        print('IDEA in Spanish:', words())
    report('so are the other ideas, and they come round again', words() == suggested, words())
    report('English brings the English words back', pick_language('en') == english, words())
    shell('svc wifi enable; svc data enable')
    wait_for(lambda: '1 received' in shell('ping -c 1 -W 2 dl.google.com'), 60, every=2)
    type_words('Good morning Sam! Time to get up')
    speaks = 'tts' in shell('cmd package query-services --brief -a android.intent.action.TTS_SERVICE').lower()
    if speaks:  # only the phone's own voice speaks Swahili, and Spanish has to go back to the natural one
        report('Swahili works too', re.search('asubuhi|kuamka|habari', pick_language('sw'), re.I), words())
    spanish = pick_language('es')
    report('your own words are in Spanish too', 'Sam' in spanish and re.search(r'd[ií]a|hora|levant|despert', spanish, re.I), spanish)
    report('Google is credited for those', wait_for(lambda: find(screen(), id='translated-by-google'), 10))
    photo('translated')
    tap(scroll_to(id='weekdays'))
    save_alarm()
    # The clip of these words, read as Spanish: see file() in NaturalVoice.kt.
    clip = hashlib.sha256(f'1|0|{spanish}|es|relaxed'.encode()).hexdigest()[:32] + '.wav'
    if report('the natural voice says it in Spanish', wait_for(lambda: clip in clips(), 180, every=2), f'{len(clips())} clips'):
        data = subprocess.run(['adb', 'exec-out', f'cat /data/data/{PACKAGE}/files/natural-voice/{clip}'], capture_output=True, timeout=60).stdout
        text = base64.b64encode(data).decode()
        for start in range(0, len(text), 3000):
            print(f'CLIP spanish {text[start:start + 3000]}')
    shell('svc wifi disable; svc data disable')
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    report('the alarm speaks, with no internet', wait_for(lambda: playing('SPEECH', 'MediaPlayer'), 10, every=0.3))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    photo('ring-spanish')
    if spot:
        hold_to_stop(spot)
    shell('input keyevent 224')
    shell('wm dismiss-keyguard')
    time.sleep(1)
    shell(f'input text {PIN}')
    shell('input keyevent 66')
    time.sleep(2)
    open_app()
    wait_for(lambda: find(screen(), id='new-alarm'), 60)
    tap(scroll_to(id='new-alarm'))
    report('the next alarm keeps the language and its words', words() == spanish, words())
    tap(scroll_to(id='language-button'))
    tap(scroll_to(id='language-de', swipes=40))
    offline = wait_for(lambda: find(screen(), id='translation-type'), 30)
    report('a new language needs internet, and it says so', offline and any('Connect to the internet' in (node.get('text') or '') for node in screen()))
    photo('no-internet')
    if offline:
        tap(offline)
        time.sleep(3)
        report('typing it yourself is possible, and it says the words are not German', wait_for(lambda: find(screen(), id='wrong-language') or find(screen(), id='translate-words'), 15))
    if not speaks:
        return
    shell('input keyevent 4')
    time.sleep(1)
    unsaved = find(screen(), id='confirm-no')
    if unsaved:
        tap(unsaved)
    shell('svc wifi enable; svc data enable')
    for step in ('next-alarm', 'voice-row', 'voice-phone', 'accent-selector'):
        tap(scroll_to(id=step))
    photo('spanish-accents')
    tap(scroll_to(id='page-done'))
    save_alarm()
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(day=5, hour=7))
    report('the phone speaks in its own voice', wait_for(lambda: playing('SPEECH', 'AudioTrack'), 20, every=0.3))
    said = re.findall(r"the phone's voice .*", adb('logcat', '-d', '-s', 'WakeWordVoice:V'))
    report('and it speaks Spanish', said and said[-1].endswith('speaks es'), said[-1:] or 'no word from the app')
    spot = expect_ring_screen('ring screen shows for that too')
    if spot:
        hold_to_stop(spot)


def translations(codes, phrases):
    """No checks: prints what Google makes of words people might type, for someone to read. Not part of
    every build, because each language is a download: add it to wakeword-apk.yml when the wording changes."""
    start_app(MONDAY.replace(hour=6, minute=30))
    tap(scroll_to(id='new-alarm'))
    for phrase in phrases:
        type_words(phrase)
        print(f'WORDS {phrase}')
        for code in codes:
            try:
                pick_language(code)
                if find(screen(), id='left-over'):
                    print('the app says a part was left as it was')
            except RuntimeError as missing:
                print(f'{code}: {missing}')
                shell('input keyevent 4')
                time.sleep(1)
        pick_language('en')


def small_phone():
    """Small phone, larger text and the longest phrase: Stop must still be on the screen."""
    resize(360, 640, font_scale=1.3)
    make_alarm(phrase='Time to get up and get dressed, your first class is at nine')
    leave_app(kill=True)
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('Stop is fully visible')
    photo('small-phone')
    if spot:
        hold_to_stop(spot)


def force_stopped():
    """Some phones force-stop swiped-away apps, which deletes their alarms. Reopening must restore them."""
    make_alarm()
    shell('input keyevent 3')
    shell(f'am force-stop {PACKAGE}')
    time.sleep(2)
    print('after the force stop Android', 'still has the alarm' if armed() else 'has deleted the alarm')
    open_app()
    # Checked before the clock is moved, because moving it also makes Android re-arm alarms.
    report('reopening the app gives the alarm back to Android', wait_for(armed, 25, every=2))
    leave_app(kill=False)
    screen_off()
    ring_at(MONDAY.replace(hour=7), 'alarm rings after a force stop, once the app was reopened')
    spot = ringing() and expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)


def wiped():
    """Android can hear late that an app was stopped, and then wipes the alarms that the reopened app has just set."""
    make_alarm()
    report('Android wipes the alarm', wipe_alarms())
    since = time.time()
    report('the open app puts it back', wait_for(armed, 70), f'after {time.time() - since:.0f} s')
    report('Android wipes it again', wipe_alarms())
    shell('input keyevent 3')
    since = time.time()
    report('leaving the app puts it back too', wait_for(armed, 15), f'after {time.time() - since:.0f} s')
    leave_app(kill=True)
    before = armed()
    report('it is still set with the app closed', before == [MONDAY.replace(day=4 + day, hour=7) for day in range(5)], ', '.join(f'{due:%a %H:%M}' for due in before))
    screen_off()
    ring_at(MONDAY.replace(hour=7))
    spot = expect_ring_screen('ring screen shows over the PIN lock')
    if spot:
        hold_to_stop(spot)
    report('next week it rings again', MONDAY.replace(day=11, hour=7) in armed(), ', '.join(f'{due:%a %d %H:%M}' for due in armed()))


SCENARIOS = {
    'natural-voice': natural_voice, 'natural-voice-missing': natural_voice_missing, 'natural-voice-weather': natural_voice_weather,
    'natural-voice-crash': natural_voice_crash, 'no-alarm-tone': no_alarm_tone, 'phone-file': phone_file,
    'opens': opens, 'sleep-sounds': sleep_sounds, 'app-open': app_open, 'early-ring': early_ring, 'voice': voice, 'language': language, 'phone-in-use': phone_in_use, 'small-phone': small_phone, 'force-stopped': force_stopped, 'wiped': wiped,
    'repeating': repeating, 'one-time': one_time, 'one-time-no-pin': one_time_no_pin, 'snooze-repeating': snooze_repeating, 'snooze-one-time': snooze_one_time,
    'opened-late': opened_late, 'reopened-later': reopened_later, 'reopened-at-once': reopened_at_once, 'nap': nap, 'nap-closed': nap_closed,
    'gradual-wake': gradual_wake, 'gradual-wake-no-pin': gradual_wake_no_pin, 'reboot': reboot,
    'translations-spanish-1': lambda: translations(['es'], ['Wake up! You will be late for school', 'You will be late for work', 'Drink some water', 'Call mom at 9', 'You have a meeting at 10', 'Do not be late', 'It is Monday. You can do this!']),
    'translations-spanish-2': lambda: translations(['es'], ['Go to work', 'Time for the gym', 'Gym time!', 'Good morning my love, breakfast is ready', 'Feed the dog and take out the trash', 'Today is a beautiful day', 'Do not forget your exam']),
    'translations-time': lambda: translations(['es', 'fr', 'de', 'ja', 'ar', 'ru'], ['Time for the gym', 'Time for school', 'Time for breakfast']),
    'translations-more': lambda: translations(['fr', 'de', 'ru', 'pt'], ['You promised. Gym time!', 'Drink some water', 'Do not forget your exam. You can do this!']),
}

if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in SCENARIOS:
        sys.exit(f"Usage: ring_check.py <{'|'.join(SCENARIOS)}>")
    scenario = SCENARIOS[sys.argv[1]]
    print(f"=== {sys.argv[1]}: {scenario.__doc__}\nAndroid {shell('getprop ro.build.version.release').strip()}, API {shell('getprop ro.build.version.sdk').strip()}, {shell('getprop ro.product.cpu.abilist').strip()}")
    prepare()
    try:
        scenario()
    except Exception as error:  # a broken step is a failed check, with the evidence printed
        report(f'scenario ran to the end ({error})', False)
        diagnose()
        photo('error')
    if int(shell('getprop ro.build.version.sdk').strip() or 0) >= 37:
        muted = muted_by_android()
        report('Android muted nothing', not muted, '; '.join(muted[:3]))
    failed = [name for name, ok in results if not ok]
    print(f"=== {sys.argv[1]}: {len(results) - len(failed)} passed, {len(failed)} failed{': ' + '; '.join(failed) if failed else ''}")
    sys.exit(1 if failed else 0)

#!/usr/bin/env python3
"""Takes the pictures for WakeWord's Google Play page, from the real app on an Android emulator.

    python3 store_pictures.py     (writes ring-<name>.png files, 864 x 1920)

The alarms and mornings in them are made up. It uses ring_check.py's helpers, and like that
script it clears WakeWord's data, so it only runs on an emulator. The accents need a system image
with Google's speech engine, and internet.
"""
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone

import ring_check as app
from ring_check import find, photo, screen, scroll_to, set_clock, shell, tap, wait_for

SUNDAY_EVENING = datetime(2027, 1, 3, 21, 41)
MONDAY = app.MONDAY
PHRASE = 'Good morning, Sam! Time to get up'


def ms(when):
    return int(when.replace(tzinfo=timezone.utc).timestamp() * 1000)


def made_up(saved):
    """Three more alarms, and two weeks of mornings that slowly get easier."""
    first = json.loads(saved['wakeword.alarms.v1'])[0]
    first.update(phrase=PHRASE, glowMinutes=20, glowSound=True, rampSeconds=60)
    more = [
        dict(id='store-weekend', hour=9, minute=0, phrase='No rush today. Coffee first', days=[5, 6], naturalVoice=9),
        dict(id='store-gym', hour=17, minute=30, phrase='Gym time, let’s go!', days=[1, 3], naturalVoice=5),
        dict(id='store-medicine', hour=21, minute=0, phrase='Take your medicine', days=[0, 1, 2, 3, 4, 5, 6], naturalVoice=4),
    ]
    alarms = [first] + [{**first, 'glowMinutes': 0, 'rampSeconds': 0, 'notificationIds': [], 'enabled': True, **item} for item in more]
    minutes = [11, 9, 12, 7, 9, 4, 6, 8, 5, 6, 3, 5, 2, 3]
    snoozes = [2, 1, 2, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]
    mornings, bedtimes = [], []
    for i, (up, snoozed) in enumerate(zip(minutes, snoozes)):
        day = datetime(2027, 1, 3) - timedelta(days=13 - i)
        rang = day.replace(hour=9 if day.weekday() > 4 else 7)
        mornings.append(dict(alarmId=first['id'], firstRingAt=ms(rang), snoozes=snoozed, stoppedAt=ms(rang + timedelta(minutes=up))))
        bedtimes.append(ms(rang - timedelta(hours=8, minutes=(i * 17) % 40)))
    return {
        'wakeword.alarms.v1': json.dumps(alarms),
        'wakeword.history.v1': json.dumps(dict(mornings=mornings, bedtimes=bedtimes)),
        'wakeword.bedtime.v1': json.dumps(dict(hours=8)),
    }


def in_spanish(saved):
    """Only the first alarm, saying the same in Spanish."""
    first = json.loads(saved['wakeword.alarms.v1'])[0]
    first.update(phrase='Buenos días, Sam. Es hora de levantarse', language='es', voiceLanguage='es', glowMinutes=0, rampSeconds=0)
    return {'wakeword.alarms.v1': json.dumps([first])}


def tidy_status_bar(clock):
    shell('settings put global sysui_demo_allowed 1')
    for command in ('enter', f'clock -e hhmm {clock}', 'battery -e level 100 -e plugged false', 'network -e wifi show -e level 4 -e fully true',
                    'network -e mobile hide', 'notifications -e visible false'):
        shell(f'am broadcast -a com.android.systemui.demo -e command {command}')
    time.sleep(1)


def take(name, clock='2141'):
    tidy_status_bar(clock)
    photo(name)
    print('took', name, flush=True)


def reopen():
    for attempt in range(3):  # Android sometimes puts its home screen back on top
        app.open_app()
        if wait_for(lambda: find(screen(), id='new-alarm'), 40):
            time.sleep(2)
            return
    raise RuntimeError('The app did not open')


def main():
    app.prepare()
    shell('cmd overlay enable com.android.internal.systemui.navbar.gestural')
    app.resize(864, 1920, density=336)  # as tall as this emulator can go, in the shape of a modern phone
    app.make_alarm(phrase=PHRASE)
    app.leave_app(kill=True)
    app.edit_saved_data(made_up)
    set_clock(SUNDAY_EVENING)
    reopen()
    take('home')

    tap(scroll_to(id='next-alarm'))
    time.sleep(1)
    take('words')
    tap(scroll_to(id='voice-row'))
    time.sleep(1)
    take('voices')
    tap(scroll_to(id='voice-phone'))
    tap(scroll_to(id='accent-selector'))
    if wait_for(lambda: find(screen(), id='accent-panel'), 20):
        time.sleep(2)
        take('accents')
    tap(scroll_to(id='voice-natural'))
    tap(scroll_to(id='page-done'))
    tap(scroll_to(id='more-row'))
    tap(scroll_to(id='option-gentle'))
    time.sleep(1)
    take('gradual-wake')
    shell('input keyevent 4')
    time.sleep(1)
    shell('input keyevent 4')
    time.sleep(1)
    unsaved = find(screen(), id='confirm-no')  # the voice was changed and changed back
    if unsaved:
        tap(unsaved)

    tap(find(screen(), id='tab-sleep'))
    tap(scroll_to(id='sleep-routine'))
    time.sleep(1)
    for step in ('Phone on the charger', 'Glass of water by the bed', 'Brush teeth'):
        tick = next((node for node in screen() if step in (node.get('text'), node.get('content-desc'))), None)
        if tick is not None:
            left, top, right, bottom = map(int, re.findall(r'-?\d+', tick.get('bounds')))
            tap(((left + right) // 2, (top + bottom) // 2))
    take('sleep')
    tap(scroll_to(id='sleep-routine'))
    tap(find(screen(), id='tab-mornings'))
    time.sleep(2)
    take('mornings')
    tap(find(screen(), id='tab-alarms'))
    shell('cmd uimode night yes')
    time.sleep(4)
    take('home-dark')
    shell('cmd uimode night no')
    time.sleep(3)

    # The glow was only written into the app's list, so set it for real by saving the alarm once.
    tap(scroll_to(id='next-alarm'))
    tap(scroll_to(id='set-alarm'))
    time.sleep(4)
    app.leave_app(kill=True)
    app.screen_off(pin=False)
    set_clock(MONDAY.replace(hour=6, minute=39, second=54))
    if app.report('the glow is up', wait_for(lambda: 'SunriseGlowActivity' in app.top_activity(), 40)):
        set_clock(MONDAY.replace(hour=6, minute=56))
        time.sleep(4)
        take('glow', '0656')
    app.ring_at(MONDAY.replace(hour=7))
    if app.expect_ring_screen('the ring screen is up'):
        app.hold_to_stop(app.stop_button())

    # The next morning, without the glow: after it, Android shows the alarm's notification on top of the ring screen.
    app.leave_app(kill=True)
    app.screen_off(pin=False)
    app.ring_at(MONDAY.replace(day=5, hour=7))
    if app.expect_ring_screen('the ring screen is up again'):
        time.sleep(2)
        take('ring', '0700')
        app.hold_to_stop(app.stop_button())

    app.leave_app(kill=True)
    app.edit_saved_data(in_spanish)
    shell('input keyevent 224')
    shell('wm dismiss-keyguard')
    reopen()
    tap(scroll_to(id='next-alarm'))
    time.sleep(1)
    take('language')
    tap(scroll_to(id='set-alarm'))
    time.sleep(8)  # long enough to make the Spanish voice too
    app.leave_app(kill=True)
    app.screen_off(pin=False)
    app.ring_at(MONDAY.replace(day=6, hour=7))
    if app.expect_ring_screen('the ring screen is up in Spanish'):
        time.sleep(2)
        take('ring-spanish', '0700')
        app.hold_to_stop(app.stop_button())


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        app.report(f'all pictures taken ({error})', False)
        app.diagnose()
        photo('error')
    sys.exit(0 if all(ok for _, ok in app.results) else 1)

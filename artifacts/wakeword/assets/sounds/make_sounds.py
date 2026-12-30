"""Synthesise WakeWord's nine wind-down sounds. No recordings, so no licensing.

    python make_sounds.py <folder> [sound ...]        (needs numpy, and ffmpeg to compress)

What the first versions taught us, on a real phone:
- A phone's speaker plays almost nothing below about 450 Hz. The first waves were brown noise that slowly grew
  louder and softer, and there the two sounded the same.
- Ears tune out what never changes. The first rain was a perfectly even 30-second loop, and after a few minutes
  it was just static. So every sound here has separate drops, crackles, chirps or waves that stand out, slow
  swells, and a loop of one to four minutes.

The recipes were tuned with two sound-recognition models (AudioSet taggers), in full and through a simulated
phone speaker, until both named the right thing. Wind was left out: it was always taken for the sea.
Everything wraps around the end, so the loops have no seam.
"""
import os, subprocess, sys, wave
import numpy as np

SR = 22050


# ---- Building blocks ----

def noise(rng, n, low, high, order=2, tilt=0.0):
    """A band of noise, exactly periodic over n samples. tilt 1 is brown, 0.5 pink, 0 white."""
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = 1.0
    gain = 1 / np.sqrt(1 + (low / f) ** (2 * order)) / np.sqrt(1 + (f / high) ** (2 * order)) / f ** tilt
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * gain, n=n)
    return x / x.std()


def drift(rng, n, fastest, depth):
    """A gentle rise and fall that never settles into a rhythm: up to depth decibels either way, no quicker than fastest Hz."""
    count = max(3, int(n / SR * fastest))
    k = np.arange(1, count + 1)
    size, phase = rng.standard_normal(count) / np.sqrt(k ** 0.6), rng.uniform(0, 2 * np.pi, count)
    t = np.arange(0, n, 64) / n
    y = sum(a * np.cos(2 * np.pi * i * t + p) for a, i, p in zip(size, k, phase))
    return 10 ** (np.interp(np.arange(n), np.arange(0, n, 64), y / np.abs(y).max() * depth, period=n) / 20)


def moments(rng, n, per_second, busy=None):
    """Random moments, more of them where busy is high."""
    count = rng.poisson(per_second * n / SR)
    if busy is None:
        return rng.integers(0, n, count)
    total = np.cumsum(busy[::64])
    return (np.searchsorted(total, rng.uniform(0, total[-1], count)) * 64 + rng.integers(0, 64, count)) % n


def add(x, at, sound):
    np.add.at(x, (at + np.arange(len(sound))) % len(x), sound)


def bubble(f, ms, rise, phase=0.0):
    """A drop falling into water: a short ring that climbs in pitch."""
    d = np.arange(int(SR * ms * 5 / 1000)) / SR
    return np.sin(2 * np.pi * f * (d + rise * d * d / (2 * ms / 1000)) + phase) * np.exp(-d * 1000 / ms) * (1 - np.exp(-d * 1000 / (0.12 * ms)))


def tick(rng, ms, low, high):
    """A drop on something hard, or a crackle: a tiny burst of noise."""
    n = int(SR * ms * 6 / 1000) + 8
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = 1
    b = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) / np.sqrt(1 + (low / f) ** 4) / np.sqrt(1 + (f / high) ** 4), n=n)
    return b / np.abs(b).max() * np.exp(-np.arange(n) / SR * 1000 / ms)


def even(x):
    return x / x.std()


def rounded(x, limit):
    """Softens peaks beyond limit times the average level. These sounds are for falling asleep."""
    return np.tanh(x / (limit * x.std()))


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


# ---- The sounds ----

def rain(seconds=240, seed=9, heavy=False):
    """Showers that come and go: a hush, the patter of separate drops, and nearby ones that plop. Heavy rain is darker."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    shower = drift(rng, n, 1 / 9, 3.09)
    hush = 0.514 * noise(rng, n, *((650, 2300) if heavy else (972, 3690)), 2, 0.709) * shower ** 1.2
    patter = np.zeros(n)
    taps = [tick(rng, rng.uniform(0.5, 1.0) * (3.2 if heavy else 1.96), *((480, 3000) if heavy else (942, 7500))) for _ in range(40)]
    for at in moments(rng, n, 480, shower ** 1.5):
        add(patter, at, taps[rng.integers(40)] * np.exp(rng.normal(0, 0.855)))
    near = np.zeros(n)
    for at in moments(rng, n, 7.6, shower):
        f = np.exp(rng.uniform(0, np.log(3.2))) * (760 if heavy else 1334)
        add(near, at, bubble(f, rng.uniform(0.5, 1.6) * 4.25, rng.uniform(0.05, 0.5)) * np.exp(rng.normal(0, 0.7)))
    return rounded(hush + 0.869 * even(patter) * shower ** 0.5 + 0.358 * even(near), 4.2)


def thunder(seconds=240, seed=11, rolls=8):
    """Heavy rain, with thunder rolling far away every half minute or so. Part of it is high enough for a phone's speaker."""
    x = even(rain(seconds, seed, heavy=True))
    n = len(x)
    rng = np.random.default_rng(seed + 1)
    sky = np.zeros(n)
    for i in range(rolls):
        long = rng.uniform(6.5, 10)
        m = int(SR * long)
        t = np.arange(m) / SR
        shape = np.zeros(m)
        for _ in range(rng.integers(6, 12)):
            c = rng.uniform(0, 0.62) * long
            rising, falling = np.exp(np.minimum(t - c, 0) / rng.uniform(0.12, 0.5)), np.exp(-np.maximum(t - c, 0) / rng.uniform(0.4, 1.5))
            shape += rng.uniform(0.3, 1) * np.exp(-c / long * 1.6) * np.where(t < c, rising, falling)
        roll = (noise(rng, m, 70, 420, 2, 0.4) + 0.5 * noise(rng, m, 380, 1300, 2, 0.8)) * shape * np.clip((long - t) / 2, 0, 1) * np.clip(t / 0.5, 0, 1)
        at = int(((i + 0.5 + rng.uniform(-0.22, 0.22)) * seconds / rolls - 3) * SR)
        add(sky, at % n, roll / np.abs(roll).max() * rng.uniform(0.55, 1.0))
    return rounded(0.42 * x + 7.5 * sky, 4)


def ocean_waves(seconds=144, waves=24):
    """Each wave gathers low, breaks bright, then hisses away as the water runs back. The next one is already on its way."""
    n = SR * seconds
    t = np.arange(n) / SR
    place = np.random.default_rng(54)
    arrives = (np.arange(waves) + place.uniform(-0.22, 0.22, waves)) * seconds / waves
    size = place.uniform(0.6, 1.0, waves)
    rng = np.random.default_rng(5)
    edges = [60, 150, 350, 700, 1400, 2600, 4800, 9500]
    x = np.zeros(n)
    for k, (low, high) in enumerate(zip(edges, edges[1:])):
        q = k / (len(edges) - 2)  # 0 for the deepest band, 1 for the brightest
        swell = np.zeros(n)
        for at, s in zip(arrives, size):
            d = (t - at - 0.997 * q + seconds / 2) % seconds - seconds / 2  # the foam comes after the swell
            swell += s * np.where(d < 0, ease(1 + d / (4.683 * (1.35 - 0.6 * q))) ** 1.609, np.exp(-np.maximum(d, 0) / (2.107 * (0.7 + 0.6 * q))))
        level = (low / 700) ** -0.30 * (1 if k > 1 else 0.838)
        ripple = np.clip(1 + 0.101 * (0.4 + 0.8 * q) * noise(rng, n, 0.25, (2, 3, 4, 5, 7, 9, 12)[k]), 0.1, None)
        x += noise(rng, n, low, high, 3) * level * (0.14 * (low / 700) ** -0.111 + swell) * ripple
    return x


def stream(seconds=120, seed=21):
    """A small brook: a steady rush, and bubbles that burble in it."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    flow = drift(rng, n, 1 / 4, 1.5)
    rush = 0.9 * noise(rng, n, 453, 4444, 2, 0.778) * drift(rng, n, 1.5, 1.05)
    burble = np.zeros(n)
    for at in moments(rng, n, 192, flow ** 2):
        f, ms = np.exp(rng.normal(np.log(995), 0.7)), np.exp(rng.normal(np.log(6), 0.4))
        add(burble, at, bubble(f, ms, rng.uniform(0.05, 0.29), rng.uniform(0, 6.28)) * np.exp(rng.normal(0, 0.7)))
    return rounded(rush + even(burble), 4.5)


def campfire(seconds=180, seed=41):
    """A low flutter of flame, a thin hiss, and crackles that come in little runs. The sharpest snaps are rounded off."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    flame = 0.194 * noise(rng, n, 70, 802, 2, 1.2) * drift(rng, n, 9, 2.14)
    hiss = 0.264 * noise(rng, n, 1500, 8000, 2, 0.3) * drift(rng, n, 14, 8.44)
    busy = drift(rng, n, 0.8, 9)
    crackle = np.zeros(n)
    for at in moments(rng, n, 33.8, busy):
        size = np.exp(rng.normal(0, 1.13))
        for j in range(1 + rng.poisson(2.04)):
            snap = tick(rng, np.exp(rng.normal(np.log(3.36), 0.6)), 1971, 9128)
            add(crackle, (at + int(j * rng.exponential(0.035) * SR)) % n, snap * size * np.exp(rng.normal(0, 0.5)))
    for at in moments(rng, n, 0.346):
        add(crackle, at, tick(rng, rng.uniform(3, 9), 1183, 9128) * np.exp(1.13 * rng.uniform(1.6, 2.4)))
    crackle = even(np.tanh(even(crackle) / 6.93))
    return rounded(flame + hiss + 1.204 * crackle, 5)


def crickets(seconds=120, seed=51):
    """A summer night: eight crickets, near and far, each at its own pace. They fall silent now and then."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    x = 0.01 * noise(rng, n, 200, 1800, 1, 0.8) * drift(rng, n, 0.3, 3)
    for _ in range(8):
        pitch, near = 3936 * rng.uniform(0.86, 1.14), np.exp(-rng.uniform(0, 2.2))
        chirps, pulses, gap = int(seconds / (0.5475 * rng.uniform(0.8, 1.25))), 4 + rng.integers(0, 2), 1 / (27.86 * rng.uniform(0.9, 1.1))
        singing = drift(rng, n, 0.1, 9) > 0.8
        song = np.zeros(n)
        d = np.arange(int(SR * gap * 0.62)) / SR
        for i in range(chirps):
            at = int((i + rng.uniform(-0.05, 0.05)) * seconds / chirps * SR) % n
            if singing[at]:
                for j in range(pulses):
                    pulse = np.sin(2 * np.pi * pitch * d * (1 - 0.01 * j)) * np.clip(np.sin(np.pi * d / d[-1]), 0, 1) ** 1.5
                    add(song, (at + int(j * gap * SR)) % n, pulse * (0.7 + 0.3 * np.sin(np.pi * (j + 0.5) / pulses)))
        x += song * near * 0.6
    return rounded(x, 7)


def purring_cat(seconds=90, seed=81):
    """Breathing in and out, each breath a quick run of soft thumps, no two breaths quite alike."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    x = np.zeros(n)
    breaths = round(seconds / 3.6)
    each = seconds / breaths
    d = np.arange(int(SR * 8.55 * 7 / 1000)) / SR
    for b in range(breaths):
        calm = rng.uniform(0.82, 1.0)
        turn = 0.561 + rng.uniform(-0.05, 0.05)
        for out, (start, end, rate, size) in enumerate(((0.02, 0.02 + turn, 30.75, calm), (0.04 + turn, 0.98, 29.5, 0.839 * calm))):
            first, last = (b + start) * each + rng.uniform(-0.02, 0.02), (b + end) * each
            at = first
            while at < last:
                q = (at - first) / (last - first)
                loudness = size * np.sin(np.pi * min(1, q * 1.02)) ** 0.45 * rng.uniform(0.75, 1.15)
                low, high = 368 * rng.uniform(0.94, 1.06) * (1 if out else 1.12), 1063 * rng.uniform(0.85, 1.15)
                thump = np.sin(2 * np.pi * low * d) * np.exp(-d * 1000 / 8.55)
                thump += 0.233 * (np.sin(2 * np.pi * high * d) * 0.6 + 0.6 * rng.standard_normal(len(d))) * np.exp(-d * 1000 / 2.99)
                add(x, int(at * SR) % n, loudness * thump * (1 - np.exp(-d / 0.0008)))
                at += 1 / (rate * rng.uniform(0.97, 1.03))
    return rounded(even(x) + 0.02 * noise(rng, n, 300, 3000, 1, 0.6), 5)


def soft_music(seconds=192, seed=71):
    """Slow chords that melt into each other, and now and then one soft bell. All in D major, so nothing can clash."""
    n = SR * seconds
    rng = np.random.default_rng(seed)
    t = np.arange(n) / SR
    chords = [[50, 57, 62, 64, 69], [47, 54, 62, 66, 69], [43, 55, 59, 66, 69], [45, 57, 61, 64, 71], [50, 57, 61, 66, 69], [52, 55, 62, 66, 71],
              [43, 55, 62, 66, 71], [45, 55, 62, 64, 69], [47, 57, 62, 66, 69], [43, 55, 59, 64, 69], [52, 59, 62, 66, 69], [45, 57, 62, 64, 69]]
    each, melt = seconds / len(chords), 9.0
    pad, bells = np.zeros(n), np.zeros(n)
    pitch = lambda note: 440 * 2 ** ((note - 69) / 12)
    for i, notes in enumerate(chords):
        away = np.abs((t - (i + 0.5) * each + seconds / 2) % seconds - seconds / 2)
        swell = np.sin(np.clip((each / 2 + melt / 2 - away) / melt, 0, 1) * np.pi / 2) ** 2
        on = np.nonzero(swell > 0)[0]
        for note in notes:
            for side in (-1, 1):
                f = pitch(note) * 2 ** (side * 3 / 1200)
                f = round(f * seconds) / seconds  # a whole number of turns, so the loop closes
                w = 2 * np.pi * f * t[on] + rng.uniform(0, 6.28)
                y = sum(np.sin(w * k + rng.uniform(0, 6.28)) / k ** 1.3 / np.sqrt(1 + (f * k / 900) ** 4) for k in range(1, 7))
                breath = round(rng.uniform(0.06, 0.16) * seconds) / seconds
                pad[on] += y * swell[on] * (1 + 0.25 * np.sin(2 * np.pi * breath * t[on] + rng.uniform(0, 6.28))) * (0.7 if note < 50 else 1.0)
    at = 3.0
    d = np.arange(int(5 * SR)) / SR
    while at < seconds - 3:
        choices = [note + 12 for note in chords[int(at / each)] if note >= 57]
        f = pitch(choices[rng.integers(len(choices))])
        bell = np.sin(2 * np.pi * f * d) + 0.18 * np.sin(4 * np.pi * f * d) * np.exp(-d / 0.5) + 0.05 * np.sin(8 * np.pi * f * d) * np.exp(-d / 0.12)
        add(bells, int(at * SR), bell * np.exp(-d / 1.5) * (1 - np.exp(-d / 0.012)) * np.clip((5 - d) / 0.5, 0, 1) * rng.uniform(0.5, 1))
        at += rng.uniform(3.6, 6.8)
    dry = even(pad) + 2.0 * bells / np.abs(bells).max()
    room = np.zeros(n)  # a large, soft room, wrapped around the loop
    m = 6 * SR
    room[:m] = np.random.default_rng(3).standard_normal(m) * np.exp(-np.arange(m) / SR * 6.9 / 4.5)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1)
    wet = np.fft.irfft(np.fft.rfft(dry) * np.fft.rfft(room) / np.sqrt(1 + (f / 2600) ** 4) / np.sqrt(1 + (180 / f) ** 4), n=n)
    return dry + 0.8 * even(wet) * dry.std()


def brown_noise(seconds=60):
    """Deep and perfectly even, for people who want exactly that. No hiss, which is what tells it from the waves."""
    return noise(np.random.default_rng(20261223), SR * seconds, 35, 1000, 2, 1.0)


# ---- Saving ----

def loudness(x):
    """Roughly how loud it is through a phone's speaker, in dB: only what such a speaker can play counts fully."""
    X = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    heard = 1 / (1 + (450 / np.maximum(f, 1)) ** 4)
    return 10 * np.log10((X * (0.25 + 0.75 * heard)).sum() * 2 / len(x) ** 2)


# name: how to make it, kilobits per second
SOUNDS = {'rain': (rain, 64), 'thunder': (thunder, 64), 'ocean-waves': (ocean_waves, 64), 'stream': (stream, 64), 'campfire': (campfire, 64),
          'crickets': (crickets, 56), 'purring-cat': (purring_cat, 48), 'soft-music': (soft_music, 48), 'brown-noise': (brown_noise, 48)}

if __name__ == '__main__':
    out, wanted = sys.argv[1], sys.argv[2:] or list(SOUNDS)
    for name in wanted:
        make, rate = SOUNDS[name]
        x = make()
        x = x * 10 ** ((-21 - loudness(x)) / 20)
        x *= min(1, 0.89 / np.abs(x).max())
        with wave.open(f'{out}/{name}.wav', 'wb') as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(SR), w.writeframes(np.int16(np.round(x * 32767)).tobytes())
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', f'{out}/{name}.wav', '-c:a', 'aac', '-b:a', f'{rate}k', '-movflags', '+faststart', f'{out}/{name}.m4a'], check=True)
        os.remove(f'{out}/{name}.wav')
        print(f'{name}: {len(x) / SR:.0f} s, loudness {loudness(x):.1f} dB, peak {np.abs(x).max():.2f}, {os.path.getsize(f"{out}/{name}.m4a") / 1e6:.2f} MB', flush=True)

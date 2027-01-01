"""Make WakeWord's two computer-made wind-down sounds: soft music and brown noise.

    python make_sounds.py <folder>        (needs numpy, and ffmpeg to compress)

The others are real recordings: see recordings.py. Both loop without a seam, because everything wraps around the end.
A phone's speaker plays almost nothing below about 450 Hz, so check changes on a real phone, not on headphones.
"""
import os, subprocess, sys, wave
import numpy as np

SR = 22050


def noise(rng, n, low, high, order=2, tilt=0.0):
    """A band of noise, exactly periodic over n samples. tilt 1 is brown, 0.5 pink, 0 white."""
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = 1.0
    gain = 1 / np.sqrt(1 + (low / f) ** (2 * order)) / np.sqrt(1 + (f / high) ** (2 * order)) / f ** tilt
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * gain, n=n)
    return x / x.std()


def add(x, at, sound):
    np.add.at(x, (at + np.arange(len(sound))) % len(x), sound)


def even(x):
    return x / x.std()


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
    """Deep and perfectly even, for people who want exactly that."""
    return noise(np.random.default_rng(20261223), SR * seconds, 35, 1000, 2, 1.0)


def loudness(x):
    """Roughly how loud it is through a phone's speaker, in dB: only what such a speaker can play counts fully."""
    X = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    heard = 1 / (1 + (450 / np.maximum(f, 1)) ** 4)
    return 10 * np.log10((X * (0.25 + 0.75 * heard)).sum() * 2 / len(x) ** 2)


if __name__ == '__main__':
    out = sys.argv[1]
    for name, make in {'soft-music': soft_music, 'brown-noise': brown_noise}.items():
        x = make()
        x = x * 10 ** ((-23 - loudness(x)) / 20)
        x *= min(1, 0.89 / np.abs(x).max())
        with wave.open(f'{out}/{name}.wav', 'wb') as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(SR), w.writeframes(np.int16(np.round(x * 32767)).tobytes())
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', f'{out}/{name}.wav', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart', f'{out}/{name}.m4a'], check=True)
        os.remove(f'{out}/{name}.wav')
        print(f'{name}: {len(x) / SR:.0f} s, peak {np.abs(x).max():.2f}, {os.path.getsize(f"{out}/{name}.m4a") / 1e6:.2f} MB', flush=True)

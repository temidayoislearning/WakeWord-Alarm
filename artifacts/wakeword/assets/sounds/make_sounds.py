"""Synthesise WakeWord's wind-down sounds: rain, ocean waves and brown noise. No recordings, so no licensing.

    python make_sounds.py <folder>

Noise is shaped in the frequency domain, and waves and drops wrap around the end, so every loop repeats
without a click. The first waves were brown noise that slowly grew louder and softer. A phone's small speaker
plays almost nothing below about 450 Hz, and there the two sounded the same. These recipes were tuned with
two sound-recognition models (AudioSet taggers), in full and through a simulated phone speaker, until both
called the waves "Waves, surf" and the rain "Rain". Check changes on a real phone's speaker, not headphones.
"""
import sys, wave
import numpy as np

SR = 22050
out = sys.argv[1]


def noise(rng, n, low, high, order, tilt=0.0):
    """A band of noise that is exactly periodic over n samples. tilt 1 is brown, 0.5 pink, 0 white."""
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = 1.0
    gain = 1 / np.sqrt(1 + (low / f) ** (2 * order)) / np.sqrt(1 + (f / high) ** (2 * order)) / f ** tilt
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * gain, n=n)
    return x / x.std()


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def ocean_waves(seconds=48, waves=8):
    """Each wave gathers low, breaks bright, then hisses away as the water runs back. The next one is already on its way."""
    n = SR * seconds
    t = np.arange(n) / SR
    place = np.random.default_rng(54)
    arrives = (np.arange(waves) + place.uniform(-0.22, 0.22, waves)) * seconds / waves
    size = place.uniform(0.6, 1.0, waves)
    rng = np.random.default_rng(5)
    edges = [60, 150, 350, 700, 1400, 2600, 4800, 9500]
    bands = [noise(rng, n, a, b, 3) for a, b in zip(edges, edges[1:])]
    ripples = [noise(rng, n, 0.25, high, 2) for high in (2, 3, 4, 5, 7, 9, 12)]
    x = np.zeros(n)
    for k, (band, ripple) in enumerate(zip(bands, ripples)):
        q = k / (len(bands) - 1)  # 0 for the deepest band, 1 for the brightest
        swell = np.zeros(n)
        for at, s in zip(arrives, size):
            d = (t - at - 0.997 * q + seconds / 2) % seconds - seconds / 2  # the foam comes after the swell
            swell += s * np.where(d < 0, ease(1 + d / (4.683 * (1.35 - 0.6 * q))) ** 1.609, np.exp(-np.maximum(d, 0) / (2.107 * (0.7 + 0.6 * q))))
        level = (edges[k] / 700) ** -0.30 * (1 if k > 1 else 0.838)
        x += band * level * (0.14 * (edges[k] / 700) ** -0.111 + swell) * np.clip(1 + 0.101 * (0.4 + 0.8 * q) * ripple, 0.1, None)
    return x


def drops(rng, n, per_second, low, high, ms, spread):
    """Drops landing at random, each a tiny ringing tap, in eight pitches."""
    x = np.zeros(n)
    for _ in range(8):
        count = int(per_second * n / SR / 8)
        lands = np.zeros(n)
        np.add.at(lands, rng.integers(0, n, count), np.exp(rng.normal(0, spread, count)) * rng.choice([-1, 1], count))
        d = np.arange(int(SR * ms * 6 / 1000)) / SR
        pitch = np.exp(rng.uniform(np.log(low), np.log(high)))
        tap = np.zeros(n)
        tap[: len(d)] = (np.sin(2 * np.pi * pitch * d) + 0.6 * rng.standard_normal(len(d))) * np.exp(-d * 1000 / ms)
        x += np.fft.irfft(np.fft.rfft(lands) * np.fft.rfft(tap), n=n)
    return x / x.std()


def rain(seconds=30):
    """Many light drops over a steady patter, and now and then a heavier one."""
    n = SR * seconds
    rng = np.random.default_rng(9)
    x = 0.978 * noise(rng, n, 827, 6103, 2, 0.279)
    x += 0.787 * drops(rng, n, 2947, 1800, 8000, 0.493, 1.0)
    x += 0.128 * drops(rng, n, 104, 350, 1700, 5.954, 1.15)
    return np.tanh(x / (3.6 * x.std()))  # rounds off the sharpest drops: this is for falling asleep


def brown_noise(seconds=30):
    """Deep and perfectly even: no swells and no hiss, which is what tells it from the waves."""
    return noise(np.random.default_rng(20261223), SR * seconds, 35, 1000, 2, 1.0)


def save(name, x, peak):
    pcm = np.int16(np.round(x / np.max(np.abs(x)) * peak * 32767))
    with wave.open(f"{out}/{name}.wav", "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    y = pcm / 32767
    print(f"{name}: {len(y) / SR:.0f} s, level {20 * np.log10(y.std()):.1f} dB, step where the loop joins {abs(y[0] - y[-1]):.4f}, largest step inside {np.abs(np.diff(y)).max():.4f}")


save("rain", rain(), 0.45)
save("ocean-waves", ocean_waves(), 0.8)
save("brown-noise", brown_noise(), 0.8)

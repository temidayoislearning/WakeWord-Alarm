"""Synthesise seamless 30 s wind-down loops for WakeWord (no recordings, no licensing).

Noise is shaped in the frequency domain, so each signal is exactly periodic over the loop:
the end joins the start with no click. Envelopes use periods that divide the loop length.
"""
import sys, wave
import numpy as np

SR, SECONDS = 22050, 30
N = SR * SECONDS
rng = np.random.default_rng(20261223)
out = sys.argv[1]

def shaped_noise(gain_fn):
    spectrum = np.fft.rfft(rng.standard_normal(N))
    freqs = np.fft.rfftfreq(N, 1 / SR)
    freqs[0] = 1.0
    signal = np.fft.irfft(spectrum * gain_fn(freqs), n=N)
    return signal / np.max(np.abs(signal))

def band(f, low, high, order=2):
    hp = 1 / np.sqrt(1 + (low / f) ** (2 * order))
    lp = 1 / np.sqrt(1 + (f / high) ** (2 * order))
    return hp * lp

def save(name, x, peak):
    x = x / np.max(np.abs(x)) * peak
    pcm = np.int16(np.clip(x, -1, 1) * 32767)
    with wave.open(f"{out}/{name}.wav", "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

t = np.arange(N) / SR

# Brown noise: deep, even rumble (power falls 6 dB/octave).
save("brown-noise", shaped_noise(lambda f: band(f, 25, 4000) / f), 0.55)

# Rain: soft pink hiss plus scattered droplets (each wrapped around the loop end).
rain = shaped_noise(lambda f: band(f, 350, 7000) / np.sqrt(f)) * 0.8
drop_len = int(0.012 * SR)
drop_t = np.arange(drop_len) / SR
for _ in range(1800):
    start = rng.integers(0, N)
    pitch = rng.uniform(1800, 5200)
    drop = np.sin(2 * np.pi * pitch * drop_t) * np.exp(-drop_t * rng.uniform(250, 600)) * rng.uniform(0.05, 0.28)
    idx = (start + np.arange(drop_len)) % N
    rain[idx] += drop
save("rain", rain, 0.5)

# Ocean waves: low surf noise rising and falling in swells of 10 s and 15 s (both divide 30 s).
surf = shaped_noise(lambda f: band(f, 60, 1800) / f ** 0.75)
def swell(period, phase):
    p = ((t / period) + phase) % 1.0
    return np.where(p < 0.4, np.sin(np.pi * p / 0.8) ** 2, np.cos(np.pi * (p - 0.4) / 1.2) ** 2)
envelope = 0.22 + 0.5 * swell(10, 0.0) + 0.28 * swell(15, 0.37)
save("ocean-waves", surf * envelope, 0.6)

for name in ("brown-noise", "rain", "ocean-waves"):
    with wave.open(f"{out}/{name}.wav") as w:
        frames = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float)
    jump = abs(frames[0] - frames[-1]) / 32767
    print(f"{name}: {len(frames)/SR:.0f} s, rms {np.sqrt(np.mean((frames/32767)**2)):.3f}, loop-seam jump {jump:.4f}")

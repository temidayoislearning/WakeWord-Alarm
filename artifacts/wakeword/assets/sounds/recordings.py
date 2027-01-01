"""Turn free recordings from Freesound into WakeWord's sleep sounds.

    python recordings.py <folder> [sound ...]        (needs numpy, scipy and ffmpeg)

Every recording is "Creative Commons 0": its maker gave up all rights, so it may be used in a free or paid app without
conditions. Each licence was read on the recording's own page in December 2026. The app and NOTICE.md thank them anyway.

They replaced sounds made by a computer (still in git history), which people didn't find real. What to look for in a recording:
no traffic, voices or handling noise, and things that stand out and change. Even noise turns into static after a few minutes.

Each one is trimmed, freed of rumble below what matters, and joined end to start with a long crossfade, so it loops without a
seam. Sharp snaps and the loudest thunder are softened, because this is for falling asleep.
"""
import os, re, subprocess, sys, wave
import numpy as np
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, lfilter, sosfiltfilt

RATE = 32000
PREVIEW = 'https://cdn.freesound.org/previews/{}/{}-hq.ogg'  # what Freesound lets everyone hear and fetch, at 192 kb/s

# name: recording, person's number, who (https://freesound.org/s/<recording>/ is its page), from, to, then what is done to it
SOUNDS = {
    'rain': dict(id=416227, person=5438412, by='rasunter255', start=1, end=170, low=70, snaps=16, fade=7),
    'thunder': dict(id=215750, person=4035005, by='yammerhant', start=22, end=229, low=25, snaps=14, ratio=3, even=0.55, rumble=1.0, fade=7),
    'ocean-waves': dict(id=470648, person=1971023, by='ralph.whitehead', start=28, end=238, low=60, snaps=16, ratio=3, fade=9),
    'stream': dict(id=333987, person=3562143, by='gluckose', start=1, end=142, low=90, snaps=16, fade=6),
    'campfire': dict(id=729396, person=12863902, by='HECKFRICKER', start=8, end=214, low=45, snaps=13, ratio=9, fade=6, loud=-22),
    'crickets': dict(id=522298, person=9084007, by='Defelozedd94', start=6, end=168, low=400, snaps=16, even=0.35, fade=7, loud=-24,
                     behind=dict(id=704381, person=8525021, by='ellie.vanderlip', start=14, end=70, low=500, quieter=13)),
}


def read(source, folder):
    path = f"{folder}/{source['id']}.ogg"
    if not os.path.exists(path):
        name = f"{source['id']}_{source['person']}"
        subprocess.run(['curl', '-sfL', '-o', path, PREVIEW.format(source['id'] // 1000, name)], check=True)
    # A file that was only partly fetched is fine, as long as it reaches the part used here.
    raw = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'quiet', '-t', str(source['end']), '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'], capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float)[source['start'] * RATE:]
    if len(x) < (source['end'] - source['start'] - 0.5) * RATE:
        raise SystemExit(f"{path} is too short")
    return sosfiltfilt(butter(3, source['low'], 'highpass', fs=RATE, output='sos'), x - x.mean(0), axis=0)


def even_out(x, strength):
    """Turns loud stretches down and quiet ones up, slowly (over about 12 seconds) and only partly."""
    every = 256
    shape = np.hanning(12 * RATE // every)
    level = np.sqrt(np.convolve((x ** 2).mean(1)[::every], shape, 'same') / np.convolve(np.ones(len(x[::every])), shape, 'same'))
    return x * np.interp(np.arange(len(x)), np.arange(0, len(x), every), (np.median(level) / level) ** strength)[:, None]


def soften_snaps(x, above, ratio):
    """Squeezes anything more than `above` decibels over the usual level, within a few thousandths of a second."""
    peak = maximum_filter1d(np.abs(x).max(1), int(0.004 * RATE))
    slow = np.exp(-1 / (0.05 * RATE))
    peak = np.maximum(peak, lfilter([1 - slow], [1, -slow], peak))
    limit = np.sqrt(np.median((x ** 2).mean(1))) * 1.48 * 10 ** (above / 20)
    gain = np.where(peak > limit, (peak / limit) ** (1 / ratio - 1), 1.0)
    shape = np.hanning(int(0.003 * RATE))
    return x * np.convolve(gain, shape / shape.sum(), 'same')[:, None]


def add_overtones(x, amount):
    """A phone's speaker can't play deep thunder. The ear hears a missing deep note in its overtones, so this adds some."""
    deep = sosfiltfilt(butter(2, [25, 150], 'bandpass', fs=RATE, output='sos'), x, axis=0)
    size = np.sqrt(np.maximum(sosfiltfilt(butter(1, 6, fs=RATE, output='sos'), deep ** 2, axis=0), 1e-10))
    shape = np.clip(deep / size, -3, 3)
    rich = np.tanh(2.5 * shape) + 0.6 * np.abs(shape)
    return x + amount * size * sosfiltfilt(butter(2, [220, 1000], 'bandpass', fs=RATE, output='sos'), rich, axis=0)


def loop(x, seconds):
    n = int(seconds * RATE)
    rising = np.sqrt(np.linspace(0, 1, n))[:, None]
    y = x[:len(x) - n].copy()
    y[:n] = x[:n] * rising + x[len(x) - n:] * rising[::-1]
    return y


def loudness(x):
    said = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-i', '-', '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'],
                          input=x.astype(np.float32).tobytes(), capture_output=True).stderr.decode()
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', said)[-1])


def make(sound, folder):
    x = read(sound, folder)
    if 'even' in sound:
        x = even_out(x, sound['even'])
    if 'rumble' in sound:
        x = add_overtones(x, sound['rumble'])
    x = loop(soften_snaps(x, sound['snaps'], sound.get('ratio', 4)), sound['fade'])
    if 'behind' in sound:  # a faint chorus far away, so the pauses between chirps sound like a night and not like silence
        far = loop(read(sound['behind'], folder), 6)
        turns = int(np.ceil(len(x) / len(far)))
        far = far[(np.arange(len(x)) * (turns * len(far) / len(x))).astype(int) % len(far)] if abs(turns * len(far) / len(x) - 1) < 0.02 else np.tile(far, (turns, 1))[:len(x)]
        ends = int(3 * RATE)  # it may stop anywhere in its own loop, so it fades to nothing where the loop joins
        far[:ends] *= np.linspace(0, 1, ends)[:, None]
        far[-ends:] *= np.linspace(1, 0, ends)[:, None]
        x = x + far * 10 ** ((loudness(x) - sound['behind']['quieter'] - loudness(far)) / 20)
    x *= 10 ** ((sound.get('loud', -21) - loudness(x)) / 20)
    return np.where(np.abs(x) > 0.7, np.sign(x) * (0.7 + 0.25 * np.tanh((np.abs(x) - 0.7) / 0.25)), x)


if __name__ == '__main__':
    out, wanted = sys.argv[1], sys.argv[2:] or list(SOUNDS)
    fetched = os.environ.get('RECORDINGS', out)
    for name in wanted:
        x = make(SOUNDS[name], fetched)
        with wave.open(f'{out}/{name}.wav', 'wb') as w:
            w.setnchannels(2), w.setsampwidth(2), w.setframerate(RATE), w.writeframes(np.int16(np.round(x * 32767)).tobytes())
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', f'{out}/{name}.wav', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', f'{out}/{name}.m4a'], check=True)
        os.remove(f'{out}/{name}.wav')
        print(f'{name}: {len(x) / RATE:.0f} s, {loudness(x):.1f} LUFS, peak {np.abs(x).max():.2f}, {os.path.getsize(f"{out}/{name}.m4a") / 1e6:.2f} MB, by {SOUNDS[name]["by"]}', flush=True)

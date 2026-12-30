/**
 * Wind-down sounds for falling asleep. The loops in assets/sounds are synthesised by
 * assets/sounds/make_sounds.py (no recordings, so no licensing), and loop with no seam.
 * They play offline from inside the app and stop on a sleep timer with a gentle fade-out.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const WIND_DOWN_SOUNDS = [
  { id: 'rain', name: 'Rain', source: require('@/assets/sounds/rain.m4a') },
  { id: 'thunder', name: 'Thunder', source: require('@/assets/sounds/thunder.m4a') },
  { id: 'ocean-waves', name: 'Waves', source: require('@/assets/sounds/ocean-waves.m4a') },
  { id: 'stream', name: 'Stream', source: require('@/assets/sounds/stream.m4a') },
  { id: 'campfire', name: 'Campfire', source: require('@/assets/sounds/campfire.m4a') },
  { id: 'crickets', name: 'Crickets', source: require('@/assets/sounds/crickets.m4a') },
  { id: 'purring-cat', name: 'Purring cat', source: require('@/assets/sounds/purring-cat.m4a') },
  { id: 'soft-music', name: 'Soft music', source: require('@/assets/sounds/soft-music.m4a') },
  { id: 'brown-noise', name: 'Brown noise', source: require('@/assets/sounds/brown-noise.m4a') },
] as const;

export type WindDownSoundId = (typeof WIND_DOWN_SOUNDS)[number]['id'];
export const WIND_DOWN_TIMERS = [15, 30, 45, 60] as const;
/** The last minute fades out so the sound never stops abruptly. */
export const FADE_OUT_MS = 60 * 1000;
const FADE_IN_MS = 4000;
export const WIND_DOWN_VOLUME = 0.7;

const STORAGE_KEY = 'wakeword.winddown.v1';
export type WindDownChoice = { sound: WindDownSoundId; minutes: number };

export async function loadWindDownChoice(): Promise<WindDownChoice> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<WindDownChoice>) : {};
    return {
      sound: WIND_DOWN_SOUNDS.some((item) => item.id === parsed.sound) ? (parsed.sound as WindDownSoundId) : 'rain',
      minutes: WIND_DOWN_TIMERS.includes(parsed.minutes as (typeof WIND_DOWN_TIMERS)[number]) ? (parsed.minutes as number) : 30,
    };
  } catch {
    return { sound: 'rain', minutes: 30 };
  }
}

export async function saveWindDownChoice(choice: WindDownChoice) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(choice)).catch(() => undefined);
}

/** Volume at a moment of playback: fade in over 4 s, fade out over the final minute. */
export function windDownVolume(startedAt: number, endsAt: number, now: number) {
  const fadeIn = Math.min(1, Math.max(0, (now - startedAt) / FADE_IN_MS));
  const fadeOut = Math.min(1, Math.max(0, (endsAt - now) / FADE_OUT_MS));
  return WIND_DOWN_VOLUME * Math.min(fadeIn, fadeOut);
}

/**
 * Nap timer: a one-off alarm N minutes from now.
 *
 * It is scheduled through the native snooze path under a fixed id, which is exact to the
 * second, survives a reboot on Android and rings with the full voice and hold-to-stop screen.
 * The nap is not an alarm in the list; it is stored on its own and cleared at Stop.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const NAP_ID = 'wakeword-nap';
export const NAP_OPTIONS = [10, 20, 30, 45, 60, 90] as const;
export const NAP_PHRASE = "Nap's over. Time to get up.";
const STORAGE_KEY = 'wakeword.nap.v1';

/** `phrase` and `language` are there if it speaks another language than English. */
export type Nap = { endsAt: number; minutes: number; phrase?: string; language?: string; notificationId?: string };

export async function loadNap(): Promise<Nap | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const nap = raw ? (JSON.parse(raw) as Nap) : null;
    // A nap more than an hour past its end is stale (it rang, or the phone was off).
    return nap && typeof nap.endsAt === 'number' && nap.endsAt > Date.now() - 60 * 60 * 1000 ? nap : null;
  } catch {
    return null;
  }
}

export async function saveNap(nap: Nap | null) {
  if (nap) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nap));
  else await AsyncStorage.removeItem(STORAGE_KEY);
}

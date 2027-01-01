/**
 * Bedtime routine: a short, editable checklist ticked off each evening. Ticks belong to a
 * "night", which runs from noon to noon, so a list finished at 11:30 PM or 12:30 AM counts
 * for the same night and starts fresh the next evening. Stored only on this phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'wakeword.routine.v1';
export const MAX_ITEMS = 10;
export const MAX_LENGTH = 40;

export type RoutineItem = { id: string; text: string };
export type Routine = { items: RoutineItem[]; night: string; done: string[] };

export const DEFAULT_ITEMS: RoutineItem[] = [
  { id: 'charger', text: 'Phone on the charger' },
  { id: 'water', text: 'Glass of water by the bed' },
  { id: 'teeth', text: 'Brush teeth' },
  { id: 'lights', text: 'Dim the lights, screens away' },
  { id: 'tomorrow', text: 'Check tomorrow’s alarm' },
];

/** The night a moment belongs to: before noon counts as the previous evening. */
export function nightKey(now = new Date()) {
  const day = new Date(now);
  if (day.getHours() < 12) day.setDate(day.getDate() - 1);
  return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
}

export async function loadRoutine(now = new Date()): Promise<Routine> {
  let stored: Partial<Routine> = {};
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    stored = raw ? (JSON.parse(raw) as Partial<Routine>) : {};
  } catch {}
  const items = Array.isArray(stored.items) ? stored.items.filter((item) => item && typeof item.text === 'string') : DEFAULT_ITEMS;
  const night = nightKey(now);
  // A new night starts with nothing ticked.
  const done = stored.night === night && Array.isArray(stored.done) ? stored.done.filter((id) => items.some((item) => item.id === id)) : [];
  return { items, night, done };
}

export async function saveRoutine(routine: Routine) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(routine)).catch(() => undefined);
}

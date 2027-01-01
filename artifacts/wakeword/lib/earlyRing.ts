/**
 * Extra early ring for rain or snow (Android).
 *
 * The one rule: this only ever ADDS a ring. The normal alarm's schedule is never moved,
 * skipped or cancelled from here, so a wrong or missing forecast can't make anyone late.
 *
 * WakeWord can only check the forecast while it is open, so the decision is as fresh as the
 * last time the app was opened. The extra ring is a hidden one-time native alarm `<id>~early`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { schedulingParts } from '@/lib/sleepIn';
import { fetchHourly, type City, type HourlyForecast } from '@/lib/weather';
import { cancelNativeAlarm, scheduleNativeAlarm } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

export const EARLY_OPTIONS = [0, 15, 30, 45] as const;
const SUFFIX = '~early';
const STORAGE_KEY = 'wakeword.early.v1';
const HOUR = 60 * 60 * 1000;

export type EarlyRing = { alarmId: string; at: number; alarmAt: number; reason: 'rain' | 'snow' };
type EarlyAlarm = { id: string; hour: number; minute: number; days: number[]; phrase: string; enabled: boolean; sleepInMinutes?: number; earlyMinutes?: number };

export const earlyId = (alarmId: string) => `${alarmId}${SUFFIX}`;
export const isEarlyId = (id: string) => id.endsWith(SUFFIX);
export const withoutEarly = (id: string) => (isEarlyId(id) ? id.slice(0, -SUFFIX.length) : id);

/** When this alarm next rings, and which part of it (weekday or weekend) that is. */
export function nextRing<T extends EarlyAlarm>(alarm: T, now: Date): { part: T; at: number } | null {
  let best: { part: T; at: number } | null = null;
  for (const part of schedulingParts(alarm)) {
    for (let offset = 0; offset <= 7; offset++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, part.hour, part.minute);
      if (at.getTime() <= now.getTime() || (part.days.length && !part.days.includes((at.getDay() + 6) % 7))) continue;
      if (!best || at.getTime() < best.at) best = { part, at: at.getTime() };
      break;
    }
  }
  return best;
}

/** Snow, or rain that is both likely and more than a sprinkle, from the early ring to 2 h after the alarm. */
export function badWeather(hours: HourlyForecast, from: number, alarmAt: number): 'rain' | 'snow' | null {
  // Each amount covers the hour before its timestamp.
  const during = hours.filter((hour) => hour.time > from && hour.time - HOUR < alarmAt + 2 * HOUR);
  if (during.some((hour) => hour.snow >= 0.1 && hour.chance >= 50)) return 'snow';
  return during.some((hour) => hour.precipitation >= 0.5 && hour.chance >= 50) ? 'rain' : null;
}

async function loadKnown(): Promise<EarlyRing[]> {
  try {
    const known = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '[]');
    return Array.isArray(known) ? known : [];
  } catch {
    return [];
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Bring the extra rings in line with the alarms and the latest forecast. Runs one at a time. */
export function refreshEarlyRings(alarms: EarlyAlarm[], city: City | null): Promise<EarlyRing[]> {
  const run = queue.then(() => refresh(alarms, city));
  queue = run.catch(() => undefined);
  return run;
}

async function refresh(alarms: EarlyAlarm[], city: City | null): Promise<EarlyRing[]> {
  if (Platform.OS === 'ios') return [];
  const now = Date.now();
  const known = await loadKnown();
  const candidates = !city ? [] : alarms.flatMap((alarm) => {
    const next = alarm.enabled && alarm.earlyMinutes ? nextRing(alarm, new Date(now)) : null;
    if (!next) return [];
    const at = next.at - (alarm.earlyMinutes as number) * 60 * 1000;
    // A native one-time alarm is set by clock time, so it must be in the future and within a day.
    return at > now + 60 * 1000 && next.at - now <= 24 * HOUR ? [{ part: next.part, alarmId: alarm.id, at, alarmAt: next.at }] : [];
  });
  const hours = city && candidates.length ? await fetchHourly(city).catch(() => null) : null;

  const active: EarlyRing[] = [];
  for (const { part, alarmId, at, alarmAt } of candidates) {
    // No forecast right now: keep the decision made last time for this same ring.
    const reason = hours ? badWeather(hours, at, alarmAt) : known.find((item) => item.alarmId === alarmId && item.at === at)?.reason ?? null;
    if (!reason) continue;
    const time = new Date(at);
    if (Platform.OS === 'android') {
      const result = await scheduleNativeAlarm({ ...part, id: earlyId(alarmId), hour: time.getHours(), minute: time.getMinutes(), days: [] }).catch(() => null);
      if (!result?.scheduled) continue;
    }
    active.push({ alarmId, at, alarmAt, reason });
  }
  for (const item of known) {
    // One that has already rung is left alone: it may be snoozed.
    if (item.at > now && !active.some((ring) => ring.alarmId === item.alarmId)) await cancelNativeAlarm(earlyId(item.alarmId)).catch(() => undefined);
  }
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(active)).catch(() => undefined);
  return active;
}

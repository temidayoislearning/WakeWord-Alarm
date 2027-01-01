/**
 * Morning history for the stats screen, kept only on this phone.
 *
 * WakeWord cannot measure sleep (no motion or health data). It records what it actually
 * sees: when an alarm first rang, how many times it was snoozed, when it was stopped, and
 * when the night clock or wind-down sounds were started the evening before. Stats are
 * derived from those events and labelled that way.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'wakeword.history.v1';
const KEEP_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;
/** A ring within this long of an unfinished morning for the same alarm is a snooze re-ring. */
const SAME_MORNING = 3 * 60 * 60 * 1000;

/** `early` marks a morning that began with the extra ring for rain or snow. */
export type Morning = { alarmId: string; firstRingAt: number; snoozes: number; stoppedAt?: number; early?: boolean };
export type History = { mornings: Morning[]; bedtimes: number[] };

let cache: History | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function read(): Promise<History> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<History>) : {};
    cache = { mornings: Array.isArray(parsed.mornings) ? parsed.mornings : [], bedtimes: Array.isArray(parsed.bedtimes) ? parsed.bedtimes : [] };
  } catch {
    cache = { mornings: [], bedtimes: [] };
  }
  return cache;
}

/** Serialise updates so quick ring/snooze/stop events never overwrite each other. */
function update(change: (history: History, now: number) => void) {
  queue = queue.then(async () => {
    const history = await read();
    const now = Date.now();
    change(history, now);
    const cutoff = now - KEEP_DAYS * DAY;
    history.mornings = history.mornings.filter((item) => item.firstRingAt >= cutoff);
    history.bedtimes = history.bedtimes.filter((time) => time >= cutoff);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(history)).catch(() => undefined);
  }).catch(() => undefined);
  return queue;
}

function openMorning(history: History, alarmId: string, now: number) {
  for (let i = history.mornings.length - 1; i >= 0; i--) {
    const item = history.mornings[i];
    if (item.alarmId === alarmId && item.stoppedAt === undefined && now - item.firstRingAt < SAME_MORNING) return item;
  }
  return undefined;
}

export const recordRing = (alarmId: string, early = false) => update((history, now) => {
  // Already got up for the extra early ring: the normal ring that follows isn't a second morning.
  const upEarly = history.mornings.some((item) => item.early && item.alarmId === alarmId && now - item.firstRingAt < SAME_MORNING);
  if (!upEarly && !openMorning(history, alarmId, now)) history.mornings.push({ alarmId, firstRingAt: now, snoozes: 0, ...(early ? { early } : {}) });
});

export const recordSnooze = (alarmId: string) => update((history, now) => {
  const item = openMorning(history, alarmId, now);
  if (item) item.snoozes += 1;
});

export const recordStop = (alarmId: string) => update((history, now) => {
  const item = openMorning(history, alarmId, now);
  if (item) item.stoppedAt = now;
});

/** The night clock or wind-down sounds were started: a rough "going to bed" moment. */
export const recordBedtime = () => update((history, now) => { history.bedtimes.push(now); });

export async function loadHistory(): Promise<History> {
  await queue;
  const history = await read();
  return { mornings: [...history.mornings], bedtimes: [...history.bedtimes] };
}

export async function clearHistory() {
  await update((history) => { history.mornings = []; history.bedtimes = []; });
}

// ---- Stats ----------------------------------------------------------------------------

const minutesOfDay = (time: number) => { const d = new Date(time); return d.getHours() * 60 + d.getMinutes(); };

/** Average clock time, treating times as points on a 24-hour circle (so 23:50 and 00:10 average to midnight). */
export function averageClockMinutes(times: number[]) {
  if (!times.length) return null;
  let x = 0, y = 0;
  for (const time of times) {
    const angle = (minutesOfDay(time) / 1440) * 2 * Math.PI;
    x += Math.cos(angle); y += Math.sin(angle);
  }
  const angle = Math.atan2(y, x);
  return Math.round((((angle / (2 * Math.PI)) * 1440) + 1440) % 1440);
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The last bedtime event 1–16 hours before this morning's first ring, if any. */
function bedtimeFor(morning: Morning, bedtimes: number[]) {
  let best: number | undefined;
  for (const time of bedtimes) {
    const before = morning.firstRingAt - time;
    if (before >= 60 * 60 * 1000 && before <= 16 * 60 * 60 * 1000 && (best === undefined || time > best)) best = time;
  }
  return best;
}

export type DayPoint = { date: Date; getUpMinutes: number | null; snoozes: number | null };
export type Stats = {
  mornings: number;
  usualWake: number | null;
  snoozesPerMorning: number | null;
  noSnoozeMornings: number;
  medianGetUpMinutes: number | null;
  averageInBedMinutes: number | null;
  inBedNights: number;
  days: DayPoint[];
  recent: (Morning & { getUpMinutes: number; inBedMinutes: number | null })[];
};

export function computeStats(history: History, windowDays: number, now = Date.now(), chartDays = 14): Stats {
  const done = history.mornings
    .filter((item) => item.stoppedAt !== undefined && item.firstRingAt >= now - windowDays * DAY)
    .sort((a, b) => b.firstRingAt - a.firstRingAt);
  const getUp = (item: Morning) => Math.max(0, Math.round(((item.stoppedAt as number) - item.firstRingAt) / 60000));
  const inBed = done
    .map((item) => { const bed = bedtimeFor(item, history.bedtimes); return bed === undefined ? null : Math.round(((item.stoppedAt as number) - bed) / 60000); })
    .filter((value): value is number => value !== null);

  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const days: DayPoint[] = [];
  for (let i = chartDays - 1; i >= 0; i--) {
    const date = new Date(today); date.setDate(today.getDate() - i);
    const next = new Date(date); next.setDate(date.getDate() + 1);
    const that = history.mornings.filter((item) => item.stoppedAt !== undefined && item.firstRingAt >= date.getTime() && item.firstRingAt < next.getTime());
    // Several alarms on one day: show the first morning alarm, the one that got you up.
    const first = that.sort((a, b) => a.firstRingAt - b.firstRingAt)[0];
    days.push({ date, getUpMinutes: first ? getUp(first) : null, snoozes: first ? first.snoozes : null });
  }

  return {
    mornings: done.length,
    usualWake: averageClockMinutes(done.map((item) => item.stoppedAt as number)),
    snoozesPerMorning: done.length ? done.reduce((sum, item) => sum + item.snoozes, 0) / done.length : null,
    noSnoozeMornings: done.filter((item) => item.snoozes === 0).length,
    medianGetUpMinutes: median(done.map(getUp)),
    averageInBedMinutes: inBed.length ? Math.round(inBed.reduce((a, b) => a + b, 0) / inBed.length) : null,
    inBedNights: inBed.length,
    days,
    recent: done.slice(0, 10).map((item) => {
      const bed = bedtimeFor(item, history.bedtimes);
      return { ...item, getUpMinutes: getUp(item), inBedMinutes: bed === undefined ? null : Math.round(((item.stoppedAt as number) - bed) / 60000) };
    }),
  };
}

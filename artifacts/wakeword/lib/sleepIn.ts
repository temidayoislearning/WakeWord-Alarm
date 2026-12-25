/**
 * Weekend sleep-in: a repeating alarm can ring later on Saturday and Sunday.
 *
 * Native alarms (Android AlarmManager, iOS AlarmKit) are scheduled with one time per alarm,
 * so an alarm with sleep-in is scheduled as two parts: the weekday part keeps the alarm's id,
 * and a hidden weekend companion uses `<id>~weekend` at the later time. The alarm list still
 * shows one alarm. Days are Monday-first (0 = Monday … 5 = Saturday, 6 = Sunday).
 */

export const WEEKEND_DAYS = [5, 6];
export const SLEEP_IN_OPTIONS = [30, 60, 120] as const;
const SUFFIX = '~weekend';

type TimedAlarm = { id: string; hour: number; minute: number; days: number[]; sleepInMinutes?: number };

export function weekendCompanionId(id: string) {
  return `${id}${SUFFIX}`;
}

export function baseAlarmId(id: string) {
  return id.endsWith(SUFFIX) ? id.slice(0, -SUFFIX.length) : id;
}

export function hasWeekend(days: number[]) {
  return days.some((day) => WEEKEND_DAYS.includes(day));
}

/** The alarm as it is actually scheduled: one part, or a weekday part plus a weekend part. */
export function schedulingParts<T extends TimedAlarm>(alarm: T): T[] {
  const sleepIn = alarm.sleepInMinutes ?? 0;
  if (!sleepIn || alarm.days.length === 0 || !hasWeekend(alarm.days)) return [alarm];

  const weekdayDays = alarm.days.filter((day) => !WEEKEND_DAYS.includes(day));
  let total = alarm.hour * 60 + alarm.minute + sleepIn;
  // A late alarm pushed past midnight rings early the next day.
  const nextDay = total >= 1440;
  if (nextDay) total -= 1440;
  const weekendDays = alarm.days
    .filter((day) => WEEKEND_DAYS.includes(day))
    .map((day) => (nextDay ? (day + 1) % 7 : day))
    .sort();

  const weekend = { ...alarm, id: weekendCompanionId(alarm.id), hour: Math.floor(total / 60), minute: total % 60, days: weekendDays };
  // Never leave an empty weekday part: an alarm with no days is a one-time alarm.
  return weekdayDays.length ? [{ ...alarm, days: weekdayDays }, weekend] : [weekend];
}

/** The part of `alarm` that has the given scheduled id, e.g. its weekend companion. */
export function partForId<T extends TimedAlarm>(alarm: T, id: string): T | undefined {
  return schedulingParts(alarm).find((part) => part.id === id);
}

export function formatSleepIn(minutes: number) {
  return minutes % 60 === 0 ? `+${minutes / 60} h` : minutes > 60 ? `+${Math.floor(minutes / 60)} h ${minutes % 60} min` : `+${minutes} min`;
}

/**
 * Sunrise glow: a silent screen that fades from black to warm light in the minutes before an
 * alarm (Android only). Each scheduled part of an alarm (see sleepIn.ts) gets a hidden glow
 * companion `<partId>~glow`, scheduled N minutes earlier. The native receiver shows the glow
 * instead of ringing for these ids, and they never appear in the alarm list, the next-alarm
 * card, bedtime reminders or the in-app ringing ticker.
 */
import { schedulingParts, weekendCompanionId } from '@/lib/sleepIn';

export const GLOW_OPTIONS = [0, 10, 20, 30] as const;
const SUFFIX = '~glow';

type GlowAlarm = { id: string; hour: number; minute: number; days: number[]; sleepInMinutes?: number; glowMinutes?: number };

export function glowId(partId: string) {
  return `${partId}${SUFFIX}`;
}

/** Every glow id an alarm could have had, so switching the glow off cancels all of them. */
export function allGlowIds(alarmId: string) {
  return [glowId(alarmId), glowId(weekendCompanionId(alarmId))];
}

/** The glow companions to schedule for an alarm: one per part, `glowMinutes` earlier. */
export function glowParts<T extends GlowAlarm>(alarm: T): (T & { glowMinutes: number })[] {
  const glow = alarm.glowMinutes ?? 0;
  if (!glow) return [];
  return schedulingParts(alarm).map((part) => {
    let total = part.hour * 60 + part.minute - glow;
    // An alarm just after midnight glows on the evening before.
    const previousDay = total < 0;
    if (previousDay) total += 1440;
    const days = part.days.map((day) => (previousDay ? (day + 6) % 7 : day)).sort();
    return { ...part, id: glowId(part.id), hour: Math.floor(total / 60), minute: total % 60, days, glowMinutes: glow };
  });
}

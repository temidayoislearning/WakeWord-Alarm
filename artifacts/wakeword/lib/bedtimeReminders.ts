import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

/**
 * Bedtime reminders: an ordinary notification a set number of hours before the next alarm.
 * They are not alarms (no alarm sound, no full-screen), so battery savers may delay them.
 * They deliberately carry no `alarmId`, so receiving or tapping one never starts ringing.
 */

export const BEDTIME_CHANNEL_ID = 'wakeword-bedtime';
export const BEDTIME_OPTIONS = [7, 8, 9] as const;
const SOURCE = 'wakeword-bedtime';

type ReminderAlarm = { id: string; hour: number; minute: number; days: number[]; enabled: boolean; phrase: string };

function clock(hour: number, minute: number) {
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function content(alarm: ReminderAlarm, hoursBefore: number): Notifications.NotificationContentInput {
  return {
    title: 'Time to head to bed',
    body: `Your ${clock(alarm.hour, alarm.minute)} alarm is in ${hoursBefore} hours. Sleep well.`,
    data: { source: SOURCE },
  };
}

/** Monday-first day (0 = Monday) to expo-notifications weekday (1 = Sunday … 7 = Saturday). */
function toExpoWeekday(mondayFirst: number) {
  return ((mondayFirst + 1) % 7) + 1;
}

export async function cancelBedtimeReminders() {
  if (Platform.OS === 'web') return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((item) => item.content.data?.source === SOURCE)
      .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => undefined)),
  );
}

/**
 * Replaces all bedtime reminders to match the current alarms. Call whenever alarms or the
 * setting change. Returns false if notifications are not allowed.
 */
export async function rescheduleBedtimeReminders(alarms: ReminderAlarm[], hoursBefore: number | null, now = new Date()) {
  if (Platform.OS === 'web') return true;
  await cancelBedtimeReminders();
  const active = alarms.filter((alarm) => alarm.enabled);
  if (!hoursBefore || active.length === 0) return true;

  const permission = await Notifications.getPermissionsAsync();
  const allowed = permission.granted ? permission : await Notifications.requestPermissionsAsync();
  if (!allowed.granted) return false;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(BEDTIME_CHANNEL_ID, {
      name: 'Bedtime reminders',
      description: 'A gentle nudge to go to bed before your alarm',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const channel = Platform.OS === 'android' ? { channelId: BEDTIME_CHANNEL_ID } : {};
  const offset = hoursBefore * 60;

  // Repeating alarms: one weekly reminder per weekday, counted from that day's earliest alarm.
  for (let day = 0; day < 7; day++) {
    const earliest = active
      .filter((alarm) => alarm.days.includes(day))
      .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))[0];
    if (!earliest) continue;
    let at = earliest.hour * 60 + earliest.minute - offset;
    let reminderDay = day;
    if (at < 0) {
      at += 1440;
      reminderDay = (day + 6) % 7; // the evening before
    }
    await Notifications.scheduleNotificationAsync({
      content: content(earliest, hoursBefore),
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: toExpoWeekday(reminderDay),
        hour: Math.floor(at / 60),
        minute: at % 60,
        ...channel,
      },
    }).catch(() => undefined);
  }

  // One-time alarms: a single reminder before their next ring, if that is still ahead.
  for (const alarm of active.filter((item) => item.days.length === 0)) {
    const ring = new Date(now);
    ring.setHours(alarm.hour, alarm.minute, 0, 0);
    if (ring.getTime() <= now.getTime()) ring.setDate(ring.getDate() + 1);
    const remindAt = new Date(ring.getTime() - offset * 60000);
    if (remindAt.getTime() <= now.getTime() + 60000) continue;
    await Notifications.scheduleNotificationAsync({
      content: content(alarm, hoursBefore),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: remindAt, ...channel },
    }).catch(() => undefined);
  }
  return true;
}

/** When the next reminder will fire, for showing in the UI. */
export function nextBedtime(alarms: ReminderAlarm[], hoursBefore: number, now = new Date()) {
  let best: Date | null = null;
  for (const alarm of alarms.filter((item) => item.enabled)) {
    for (let offsetDays = 0; offsetDays <= 8; offsetDays++) {
      const ring = new Date(now);
      ring.setDate(ring.getDate() + offsetDays);
      ring.setHours(alarm.hour, alarm.minute, 0, 0);
      const weekday = (ring.getDay() + 6) % 7;
      if (alarm.days.length && !alarm.days.includes(weekday)) continue;
      if (ring.getTime() <= now.getTime()) continue;
      const remind = new Date(ring.getTime() - hoursBefore * 3600000);
      if (remind.getTime() <= now.getTime()) continue; // tonight's bedtime has passed; try the next ring
      if (!best || remind < best) best = remind;
      break;
    }
  }
  return best;
}

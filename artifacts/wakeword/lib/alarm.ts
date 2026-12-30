import { formatSleepIn, hasWeekend } from '@/lib/sleepIn';
import { DEFAULT_NATURAL_VOICE, DEFAULT_PACE, NATURAL_VOICES_AVAILABLE, naturalVoiceName, naturalVoiceOf, type Pace } from '@/lib/naturalVoices';
import { PHRASE_IDEAS } from '@/lib/phrases';
import { getVoiceMode, type VoiceModeId } from '@/lib/voiceModes';

export type WakeAlarm = {
  id: string;
  hour: number;
  minute: number;
  /** What the alarm says, in the language it says it in. */
  phrase: string;
  /** The words as they were typed, if `phrase` is an unchanged translation of them. */
  original?: string;
  /** The language picked for this alarm (lib/language.ts). Missing: English, or whatever was typed. */
  language?: string;
  /** A natural voice (lib/naturalVoices.ts). Null: the user prefers a phone voice. Missing: saved
      before natural voices existed, and still rings in its phone voice. */
  naturalVoice?: number | null;
  /** How a natural voice speaks. Missing: relaxed. */
  pace?: Pace;
  /** The phone voice: used when there is no natural voice, and as the backup when there is. */
  voiceMode: VoiceModeId;
  recordingUri?: string;
  voiceId?: string;
  voiceLanguage?: string;
  days: number[];
  /** 5, 10 or 15. Older saved alarms have none and use 5. */
  snoozeMinutes?: number;
  /** Seconds to fade from quiet to full volume; 0 or missing = full volume at once. */
  rampSeconds?: number;
  /** Minutes of silent sunrise glow before the alarm (Android); 0 or missing = off. */
  glowMinutes?: number;
  /** Gradual wake: soft surf fades in during the last part of the glow (Android). */
  glowSound?: boolean;
  /** Add today's weather to the wake-up. */
  sayWeather?: boolean;
  /** Extra ring this many minutes early when rain or snow is expected (Android); 0 or missing = off. */
  earlyMinutes?: number;
  /** Ring this many minutes later on Saturday and Sunday. 0 or missing = off. */
  sleepInMinutes?: number;
  enabled: boolean;
  notificationIds: string[];
};

/** What the alarm editor works on: everything the user chooses, nothing the app keeps track of. */
export type AlarmDraft = Omit<WakeAlarm, 'id' | 'enabled' | 'notificationIds'>;

export const WEEKDAYS = [
  { letter: 'M', short: 'Mon', name: 'Monday', day: 0 },
  { letter: 'T', short: 'Tue', name: 'Tuesday', day: 1 },
  { letter: 'W', short: 'Wed', name: 'Wednesday', day: 2 },
  { letter: 'T', short: 'Thu', name: 'Thursday', day: 3 },
  { letter: 'F', short: 'Fri', name: 'Friday', day: 4 },
  { letter: 'S', short: 'Sat', name: 'Saturday', day: 5 },
  { letter: 'S', short: 'Sun', name: 'Sunday', day: 6 },
];

export const DEFAULT_VOICE: VoiceModeId = 'focused';
export const PHRASE_LIMIT = 60;
export const RAMP_OPTIONS = [0, 30, 60, 120];
export const SNOOZE_OPTIONS = [5, 10, 15];

/** The natural voice for something new, going by the voice used last. */
export function nextNaturalVoice(last?: Pick<WakeAlarm, 'naturalVoice' | 'voiceLanguage'>) {
  if (!NATURAL_VOICES_AVAILABLE) return null;
  if (last?.naturalVoice !== undefined) return last.naturalVoice;
  // The last alarm is from before natural voices. If it speaks another language, that was chosen.
  return !last?.voiceLanguage || last.voiceLanguage.toLowerCase().startsWith('en') ? DEFAULT_NATURAL_VOICE : null;
}

/**
 * A new alarm is ready to save as it is: once, at 7:00. It keeps the voice of the alarm made before
 * it. In another language it keeps the words too, because the ideas are in English.
 */
export function newDraft(voice?: Pick<WakeAlarm, 'phrase' | 'original' | 'language' | 'naturalVoice' | 'pace' | 'voiceMode' | 'voiceId' | 'voiceLanguage'>): AlarmDraft {
  return {
    hour: 7, minute: 0, days: [], naturalVoice: nextNaturalVoice(voice), pace: voice?.pace ?? DEFAULT_PACE,
    ...(voice?.language ? { phrase: voice.phrase, original: voice.original, language: voice.language } : { phrase: PHRASE_IDEAS[0] }),
    voiceMode: voice?.voiceMode ?? DEFAULT_VOICE, voiceId: voice?.voiceId, voiceLanguage: voice?.voiceLanguage,
    snoozeMinutes: 5, rampSeconds: 0, glowMinutes: 0, glowSound: true, sayWeather: false, earlyMinutes: 0, sleepInMinutes: 0,
  };
}

/** A saved alarm, ready to edit. Fields that older versions didn't save get the value they behave as. */
export function draftOf({ id: _id, enabled: _enabled, notificationIds: _notifications, ...alarm }: WakeAlarm): AlarmDraft {
  return {
    ...alarm,
    days: [...alarm.days],
    pace: alarm.pace ?? DEFAULT_PACE,
    snoozeMinutes: alarm.snoozeMinutes ?? 5,
    rampSeconds: alarm.rampSeconds ?? 0,
    glowMinutes: alarm.glowMinutes ?? 0,
    glowSound: alarm.glowSound ?? false,
    sayWeather: alarm.sayWeather ?? false,
    earlyMinutes: alarm.earlyMinutes ?? 0,
    sleepInMinutes: alarm.sleepInMinutes ?? 0,
  };
}

export function formatClock(hour: number, minute: number) {
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`;
}

export function period(hour: number) {
  return hour >= 12 ? 'PM' : 'AM';
}

export function clockLabel(hour: number, minute: number) {
  return `${formatClock(hour, minute)} ${period(hour)}`;
}

export function timeGreeting(hour: number) {
  if (hour < 5) return 'Up late?';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Minutes until this alarm next rings, or null if it never will. Days are Monday-first (0 = Monday). */
export function minutesUntil(alarm: { hour: number; minute: number; days: number[] }, now: Date) {
  const today = (now.getDay() + 6) % 7;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const at = alarm.hour * 60 + alarm.minute;
  for (let offset = 0; offset <= 7; offset++) {
    if (alarm.days.length && !alarm.days.includes((today + offset) % 7)) continue;
    const diff = offset * 1440 + at - nowMinutes;
    if (diff > 0) return diff;
  }
  return null;
}

export function formatCountdown(minutes: number) {
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `in ${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return hours ? `in ${hours} h ${minutes % 60} min` : `in ${minutes} min`;
}

export function rampLabel(seconds: number) {
  if (seconds <= 0) return 'Off';
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;
}

const sameDays = (days: number[], other: number[]) => days.length === other.length && other.every((day) => days.includes(day));

export type RepeatChoice = 'once' | 'weekdays' | 'every-day' | 'custom';
export const REPEAT_DAYS = { once: [], weekdays: [0, 1, 2, 3, 4], 'every-day': [0, 1, 2, 3, 4, 5, 6] } as const;

export function repeatChoice(days: number[]): RepeatChoice {
  if (days.length === 0) return 'once';
  if (days.length === 7) return 'every-day';
  return sameDays(days, [0, 1, 2, 3, 4]) ? 'weekdays' : 'custom';
}

export function formatDays(days: number[]) {
  const choice = repeatChoice(days);
  if (choice === 'once') return 'Once';
  if (choice === 'every-day') return 'Every day';
  if (choice === 'weekdays') return 'Weekdays';
  if (sameDays(days, [5, 6])) return 'Weekends';
  return WEEKDAYS.filter(({ day }) => days.includes(day)).map(({ short }) => short).join(', ');
}

/** Who speaks, for the ring screen: "Calm woman", "Focused voice" or "Your recording". */
export function speakerOf(alarm: Pick<WakeAlarm, 'phrase' | 'naturalVoice' | 'recordingUri' | 'voiceMode'>) {
  if (alarm.recordingUri) return 'Your recording';
  const natural = naturalVoiceOf(alarm);
  return natural === null ? `${getVoiceMode(alarm.voiceMode).label} voice` : naturalVoiceName(natural);
}

/** The extras someone has switched on, in a few words. Nothing is listed when nothing was changed. */
export function extrasOf(alarm: AlarmDraft, android: boolean) {
  return [
    alarm.sleepInMinutes && hasWeekend(alarm.days) ? `weekends ${formatSleepIn(alarm.sleepInMinutes)}` : null,
    android && alarm.glowMinutes ? 'gentle wake' : alarm.rampSeconds ? 'fades in' : null,
    alarm.sayWeather || (android && alarm.earlyMinutes) ? 'weather' : null,
  ].filter((item): item is string => item !== null);
}

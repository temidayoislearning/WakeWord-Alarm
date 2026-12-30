/**
 * Natural voices: speech made on the phone by a model inside the app, so the words never leave it
 * and no internet is needed (NaturalVoice.kt; sources and licence in modules/wakeword-alarms/NOTICE.md).
 *
 * Each alarm's words are spoken once, ahead of time, and kept as a clip. Ringing only plays the
 * clip. If there is none, the alarm uses the phone's own voice, so nothing here can stop a ring.
 */
import { Platform } from 'react-native';

import { speakable } from '@/lib/speakable';
import { keepNaturalVoices, makeNaturalVoice } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/** On an iPhone the alarm sound is Apple's, so there would be nothing to use these for. */
export const NATURAL_VOICES_AVAILABLE = Platform.OS !== 'ios';

/**
 * `id` is the voice's number in the model, which has ten. These six said every test phrase in full.
 * Some of the others dropped a word now and then.
 */
export const NATURAL_VOICES = [
  { id: 0, name: 'Calm woman' },
  { id: 6, name: 'Deep man' },
  { id: 4, name: 'Gentle woman' },
  { id: 5, name: 'Upbeat man' },
  { id: 3, name: 'Confident woman' },
  { id: 9, name: 'Warm man' },
] as const;
export const DEFAULT_NATURAL_VOICE = 0;

export function naturalVoiceName(id: number) {
  return NATURAL_VOICES.find((voice) => voice.id === id)?.name ?? 'Natural';
}

/** What the voices speak, by the codes the model knows. A speech recogniser understood each one, Hindi only in part. */
export const NATURAL_LANGUAGES = new Set(NATURAL_VOICES_AVAILABLE ? [
  'en', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi',
] : []);

/** Relaxed is a little slower, with a longer pause before the words come again (NaturalVoice.kt). */
export type Pace = 'relaxed' | 'normal';
export const DEFAULT_PACE: Pace = 'relaxed';

type Speaks = { phrase: string; naturalVoice?: number | null; recordingUri?: string; language?: string; pace?: Pace };

/** The natural voice this alarm really uses, or null for a phone voice or a recording. */
export function naturalVoiceOf(alarm: Pick<Speaks, 'naturalVoice' | 'recordingUri'>) {
  return NATURAL_VOICES_AVAILABLE && !alarm.recordingUri && typeof alarm.naturalVoice === 'number' ? alarm.naturalVoice : null;
}

function phoneIsEnglish() {
  return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('en');
}

/** Makes the clip for this alarm's words unless the phone has it already. Null if it can't be made. */
export async function prepareNaturalVoice(alarm: Speaks): Promise<string | null> {
  const voice = naturalVoiceOf(alarm);
  const spoken = speakable(alarm.phrase, !alarm.language && phoneIsEnglish());
  if (voice === null || !spoken) return null;
  return makeNaturalVoice(alarm.phrase.trim(), spoken, voice, alarm.language, alarm.pace ?? DEFAULT_PACE).catch(() => null);
}

/** Makes any clip that is missing, one at a time, then clears out clips no alarm needs any more. */
export async function refreshNaturalVoices(alarms: Speaks[]) {
  const wanted = alarms.filter((alarm) => naturalVoiceOf(alarm) !== null);
  for (const alarm of wanted) await prepareNaturalVoice(alarm);
  await keepNaturalVoices(wanted.map((alarm) => ({ phrase: alarm.phrase, voice: alarm.naturalVoice as number, language: alarm.language, pace: alarm.pace ?? DEFAULT_PACE }))).catch(() => undefined);
}

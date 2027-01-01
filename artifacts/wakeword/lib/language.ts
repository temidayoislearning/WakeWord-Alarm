/**
 * An alarm in another language: its words are translated on the phone by Google's translator
 * (Translate.kt), and a voice that speaks the language says them. The app's own suggestions come
 * translated already (phrases.ts).
 *
 * All of this happens while the alarm is being edited. A ringing alarm only says what was saved.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AlarmDraft, WakeAlarm } from '@/lib/alarm';
import { DEFAULT_NATURAL_VOICE, NATURAL_LANGUAGES, naturalVoiceOf } from '@/lib/naturalVoices';
import { isOwnPhrase, NAP_PHRASE, ownPhrase } from '@/lib/phrases';
import { canTranslate, translate, type DeviceVoice, type TranslationProblem } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/** Every language Google can translate, by the code Google uses, with its own name for itself. */
export const LANGUAGES: Record<string, [name: string, own?: string]> = {
  en: ['English'], af: ['Afrikaans'], sq: ['Albanian', 'Shqip'], ar: ['Arabic', 'العربية'], be: ['Belarusian', 'Беларуская'], bn: ['Bengali', 'বাংলা'],
  bg: ['Bulgarian', 'Български'], ca: ['Catalan', 'Català'], zh: ['Chinese', '中文'], hr: ['Croatian', 'Hrvatski'], cs: ['Czech', 'Čeština'], da: ['Danish', 'Dansk'],
  nl: ['Dutch', 'Nederlands'], eo: ['Esperanto'], et: ['Estonian', 'Eesti'], tl: ['Filipino'], fi: ['Finnish', 'Suomi'], fr: ['French', 'Français'],
  gl: ['Galician', 'Galego'], ka: ['Georgian', 'ქართული'], de: ['German', 'Deutsch'], el: ['Greek', 'Ελληνικά'], gu: ['Gujarati', 'ગુજરાતી'], ht: ['Haitian Creole', 'Kreyòl ayisyen'],
  he: ['Hebrew', 'עברית'], hi: ['Hindi', 'हिन्दी'], hu: ['Hungarian', 'Magyar'], is: ['Icelandic', 'Íslenska'], id: ['Indonesian', 'Bahasa Indonesia'], ga: ['Irish', 'Gaeilge'],
  it: ['Italian', 'Italiano'], ja: ['Japanese', '日本語'], kn: ['Kannada', 'ಕನ್ನಡ'], ko: ['Korean', '한국어'], lv: ['Latvian', 'Latviešu'], lt: ['Lithuanian', 'Lietuvių'],
  mk: ['Macedonian', 'Македонски'], ms: ['Malay', 'Bahasa Melayu'], mt: ['Maltese', 'Malti'], mr: ['Marathi', 'मराठी'], no: ['Norwegian', 'Norsk'], fa: ['Persian', 'فارسی'],
  pl: ['Polish', 'Polski'], pt: ['Portuguese', 'Português'], ro: ['Romanian', 'Română'], ru: ['Russian', 'Русский'], sk: ['Slovak', 'Slovenčina'], sl: ['Slovenian', 'Slovenščina'],
  es: ['Spanish', 'Español'], sw: ['Swahili', 'Kiswahili'], sv: ['Swedish', 'Svenska'], ta: ['Tamil', 'தமிழ்'], te: ['Telugu', 'తెలుగు'], th: ['Thai', 'ไทย'],
  tr: ['Turkish', 'Türkçe'], uk: ['Ukrainian', 'Українська'], ur: ['Urdu', 'اردو'], vi: ['Vietnamese', 'Tiếng Việt'], cy: ['Welsh', 'Cymraeg'],
};
/** Phones use another code than Google for a few languages. */
const SAME_LANGUAGE: Record<string, string> = { nb: 'no', nn: 'no', fil: 'tl', iw: 'he', in: 'id', cmn: 'zh' };

const baseOf = (tag: string) => tag.split(/[-_]/)[0].toLowerCase();

/** "pt" for "pt-BR", and Google's code where the phone's is different. */
export function languageCode(tag?: string) {
  const base = baseOf(tag || 'en');
  return SAME_LANGUAGE[base] ?? base;
}

export function languageName(code: string, voices: DeviceVoice[] = []) {
  return LANGUAGES[code]?.[0] ?? voices.find((voice) => languageCode(voice.language) === code && voice.languageName)?.languageName ?? code.toUpperCase();
}

export const canTranslateInto = (code: string) => canTranslate() && code in LANGUAGES;

/** The language an alarm speaks. Older alarms never chose one, but their phone voice may have. */
export function languageOf(alarm: Pick<WakeAlarm, 'language' | 'voiceLanguage' | 'naturalVoice' | 'recordingUri'>) {
  return alarm.language ?? (naturalVoiceOf(alarm) === null ? languageCode(alarm.voiceLanguage) : 'en');
}

/**
 * A voice for this alarm that speaks `code`: a natural one wherever there is one. The phone's own
 * stays only if it was chosen over a natural voice and can speak this language without internet.
 */
export function voiceIn(draft: AlarmDraft, code: string, voices: DeviceVoice[]): Partial<AlarmDraft> {
  const phoneVoices = voices.filter((voice) => languageCode(voice.language) === code);
  const onPhone = phoneVoices.find((voice) => voice.requiresNetwork !== true) ?? phoneVoices[0];
  const now = naturalVoiceOf(draft);
  const keepsPhone = now === null && NATURAL_LANGUAGES.has(languageOf(draft)) && (code === 'en' || (!!onPhone && onPhone.requiresNetwork !== true));
  return {
    language: code === 'en' ? undefined : code,
    naturalVoice: NATURAL_LANGUAGES.has(code) && !keepsPhone ? now ?? DEFAULT_NATURAL_VOICE : null,
    // The phone's voice for this language, which is also the backup for a natural voice. An accent stays if it still fits.
    ...(languageCode(draft.voiceLanguage) === code ? {} : { voiceId: undefined, voiceLanguage: code === 'en' ? undefined : onPhone ? baseOf(onPhone.language) : code }),
  };
}

/** Whether an alarm's words are Google's translation, which has to be said wherever they can be changed. */
export const byGoogle = (draft: AlarmDraft) => draft.original !== undefined && !isOwnPhrase(draft.phrase, languageOf(draft));

/**
 * The translator stumbles over the short things alarms say. "Time to get up" came back in Arabic as
 * "time to get what arrives", and "Wake up!" in Russian as "Hit yourself!". Whole sentences go better.
 */
export function wholeSentences(words: string) {
  return words
    .replace(/(^|[.!?,;:]\s*)time to\b/gi, '$1It is time to') // not "time for": "It is time for the gym" made broken Spanish
    .replace(/(^|[.!?;:]\s*)(?:please )?(?:rise and shine|(wake|get) up)(?=\s*(?:now\b|[.!?,;:]|$))/gi, (_, before: string, verb?: string) => `${before}It is time to ${verb?.toLowerCase() ?? 'wake'} up`);
}

const bare = (sentence: string) => sentence.trim().replace(/[.!?]+$/, '');

/** Sentences that came back from the translator just as they went in, which happens now and then. */
export function leftOver(before: string, after: string) {
  const seen = after.toLowerCase();
  return (before.match(/[^.!?]+[.!?]*/g) ?? []).map((sentence) => sentence.trim()).filter((sentence) => /\s/.test(sentence) && seen.includes(bare(sentence).toLowerCase()));
}

/** Translates words the phone has the language for, and asks again, a little differently, for any sentence that was left as it was. */
async function insist(words: string, translated: string, code: string, inUse: string[]) {
  let result = translated;
  for (const sentence of leftOver(words, translated)) {
    const plain = bare(sentence);
    const others = [`${plain}.`, `${plain}!`, plain, plain.replace(/\b(I|you|he|she|it|we|they) will\b/i, "$1'll"), plain.replace(/\b(I|you|he|she|it|we|they)[’']ll\b/i, '$1 will')];
    for (const other of others.filter((each, at) => each !== sentence && others.indexOf(each) === at)) {
      const again = await translate(other, code, 'never', inUse).catch(() => null);
      if (!again || again.problem || leftOver(plain, again.text).length) continue;
      const at = result.toLowerCase().indexOf(plain.toLowerCase());
      const [, mark, rest] = /^([.!?]*)([^]*)$/.exec(result.slice(at + plain.length)) as RegExpExecArray;
      const said = again.text.trim();
      result = `${result.slice(0, at)}${said}${/[.!?。！？।]$/.test(said) ? '' : mark}${rest}`;
      break;
    }
  }
  return result;
}

export type InLanguage = { change: Partial<AlarmDraft>; problem?: undefined } | { change?: undefined; problem: TranslationProblem };

/** What has to change for an alarm to speak `code`: the voice, and its words if they are in another language. */
export async function inLanguage(draft: AlarmDraft, code: string, voices: DeviceVoice[], { mobileData = false, inUse = [] as string[] } = {}): Promise<InLanguage> {
  const voice = voiceIn(draft, code, voices);
  // Always from the words someone typed, never a translation of a translation.
  const words = draft.original ?? draft.phrase;
  const own = ownPhrase(words, code);
  if (own) return { change: { ...voice, phrase: own, original: own === words ? undefined : words } };
  if (!words.trim() || !canTranslateInto(code)) return { change: { ...voice, phrase: words, original: undefined } };
  const asked = wholeSentences(words.trim());
  const result = await translate(asked, code, mobileData ? 'always' : 'wifi', inUse);
  if (result.problem) return { problem: result.problem };
  if (code !== 'en') void prepareNapWords(code, inUse);
  // They may have been in that language all along.
  if (result.from === code) return { change: { ...voice, phrase: words, original: undefined } };
  return { change: { ...voice, phrase: await insist(asked, result.text.trim(), code, inUse), original: words } };
}

const NAP_WORDS_KEY = 'wakeword.nap-words.v1';

/** What a nap says in the language of your alarms. */
export async function napWords(code: string): Promise<string | null> {
  const own = ownPhrase(NAP_PHRASE, code);
  if (own) return own;
  try {
    return (JSON.parse((await AsyncStorage.getItem(NAP_WORDS_KEY)) ?? '{}') as Record<string, string>)[code] ?? null;
  } catch {
    return null;
  }
}

/** Kept from the moment a language is picked, so starting a nap never waits for a translation. */
async function prepareNapWords(code: string, inUse: string[]) {
  if (await napWords(code)) return;
  const result = await translate(NAP_PHRASE, code, 'never', inUse).catch(() => null);
  if (!result || result.problem) return;
  const known = JSON.parse((await AsyncStorage.getItem(NAP_WORDS_KEY).catch(() => null)) ?? '{}') as Record<string, string>;
  await AsyncStorage.setItem(NAP_WORDS_KEY, JSON.stringify({ ...known, [code]: result.text.trim() })).catch(() => undefined);
}

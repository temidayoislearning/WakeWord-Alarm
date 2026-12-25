/**
 * What a natural voice should read for the words someone typed. What they typed stays on screen
 * and is what the phone's own voice says.
 *
 * The natural voices read letters, not meaning, so shorthand trips them up: without this, "Run 5 km"
 * loses its ending and "WAKE UP NOW" turns to mush. The rules for units, times and numbers are
 * English, so they are left out where the phone isn't set to English.
 */

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const UNITS: Record<string, [one: string, many: string]> = {
  km: ['kilometer', 'kilometers'], kg: ['kilogram', 'kilograms'], lb: ['pound', 'pounds'], lbs: ['pound', 'pounds'], mi: ['mile', 'miles'],
  min: ['minute', 'minutes'], mins: ['minute', 'minutes'], hr: ['hour', 'hours'], hrs: ['hour', 'hours'], sec: ['second', 'seconds'], secs: ['second', 'seconds'],
};
/** "a 10 minute walk", but "walk for 10 minutes". */
const THINGS = /^\s+(walk|run|jog|ride|drive|swim|workout|nap|break|class|meeting|call|race|warning|timer)\b/i;
const DIGITS = ['oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function speakable(phrase: string, english: boolean): string {
  let text = phrase.replace(EMOJI, ' ').replace(/([!?.,…-])\1+/g, '$1').replace(/(\p{L})\1{2,}/giu, '$1$1');
  // All capitals is shouting, unless it's one short word, like DMV.
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (letters.length > 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) text = text.toLowerCase();

  if (english) {
    text = text
      .replace(/\basap\b/gi, 'as soon as possible')
      .replace(/\bw\/\s*/gi, 'with ')
      .replace(/#\s?(\d)/g, 'number $1')
      .replace(/\s*&\s*/g, ' and ')
      .replace(/(^|\s)@\s*(?=[\w])/g, '$1at ')
      .replace(/(\d)\s*([ap])\.?m\b\.?/gi, (_, digit: string, half: string) => `${digit} ${half.toUpperCase()}M`)
      .replace(/\b(\d{1,2}):00\b(?=\s*[AP]M)/g, '$1')
      .replace(/\b(\d{1,2}):00\b/g, '$1 o’clock')
      .replace(/\b(\d{1,2}):0(\d)\b/g, (_, hour: string, minute: string) => `${hour} oh ${DIGITS[Number(minute)]}`)
      .replace(/\b(\d{1,2}):(\d\d)\b/g, '$1 $2')
      .replace(/(\d+(?:\.\d+)?)\s*(km|kg|lbs?|mi|mins?|hrs?|secs?)\b\.?/gi, (match: string, amount: string, unit: string, at: number, all: string) => {
        const [one, many] = UNITS[unit.toLowerCase()];
        return `${amount} ${amount === '1' || THINGS.test(all.slice(at + match.length)) ? one : many}`;
      })
      // "CS 101" is "one oh one", "400" is "four hundred".
      .replace(/(^|[^\d.,$])([1-9])(\d)(\d)(?![\d.,]*\d)/g, (_, before: string, hundreds: string, tens: string, ones: string) => {
        const first = `${before}${DIGITS[Number(hundreds)]}`;
        return tens === '0' ? (ones === '0' ? `${first} hundred` : `${first} oh ${DIGITS[Number(ones)]}`) : `${first} ${tens}${ones}`;
      });
  }
  text = text.replace(/\s+/g, ' ').trim();
  // Nothing left to say: only emoji or punctuation.
  return /[\p{L}\p{N}]/u.test(text) ? text : '';
}

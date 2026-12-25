import * as Speech from 'expo-speech';

import { speakWithVoiceMode, type VoiceModeId } from '@/lib/voiceModes';

export const isEnglish = (language?: string) => !language || language.toLowerCase().startsWith('en');

/** Says the phrase once, exactly as typed: it is never translated. `onProblem` gets a message, or null while all is well. */
export async function previewVoice(phrase: string, mode: VoiceModeId, voice: { id?: string; language?: string; requiresNetwork?: boolean }, onProblem: (message: string | null) => void) {
  const problem = () => onProblem(voice.requiresNetwork
    ? 'This voice needs internet. Check your connection or try another.'
    : 'Your phone couldn’t play this voice. Try another, or check its text-to-speech settings.');
  onProblem(null);
  try {
    await Speech.stop();
    await speakWithVoiceMode(phrase, mode, { onError: problem }, voice.id, voice.language);
  } catch {
    problem();
  }
}

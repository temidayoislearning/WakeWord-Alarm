import * as Speech from 'expo-speech';
import { Alert } from 'react-native';

import { speakWithVoiceMode, type VoiceModeId } from '@/lib/voiceModes';

export const isEnglish = (language?: string) => !language || language.toLowerCase().startsWith('en');

/** Says the phrase once, exactly as typed: it is never translated. */
export async function previewVoice(phrase: string, mode: VoiceModeId, voice: { id?: string; language?: string; requiresNetwork?: boolean }) {
  const showError = () => Alert.alert('Voice unavailable', voice.requiresNetwork
    ? 'Check your internet connection or try another voice.'
    : 'Try another voice or check your phone’s text-to-speech settings.');
  try {
    await Speech.stop();
    await speakWithVoiceMode(phrase, mode, { onError: showError }, voice.id, voice.language);
  } catch {
    showError();
  }
}

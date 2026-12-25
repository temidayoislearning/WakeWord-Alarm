import { useAudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { AlarmDraft } from '@/lib/alarm';
import { naturalVoiceOf, prepareNaturalVoice } from '@/lib/naturalVoices';
import { isEnglish, previewVoice } from '@/lib/previewVoice';

/** Plays an alarm's words once, in the voice it will use. */
export function useVoicePreview() {
  const player = useAudioPlayer(null);
  /** True while a natural voice is being made, which takes a few seconds the first time. */
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const latest = useRef(0);

  const listen = async (draft: AlarmDraft) => {
    const turn = ++latest.current;
    setProblem(null);
    player.pause();
    await Speech.stop().catch(() => undefined);

    let clip = draft.recordingUri ?? null;
    if (naturalVoiceOf(draft) !== null) {
      setPreparing(true);
      clip = await prepareNaturalVoice(draft);
      if (turn !== latest.current) return; // something else was picked meanwhile
      setPreparing(false);
      if (!clip && Platform.OS === 'android') setProblem('Your phone couldn’t make this voice, so the alarm will use the phone’s own.');
    }
    if (clip) {
      player.replace(clip);
      player.play();
      return;
    }
    const language = isEnglish(draft.voiceLanguage) && !draft.voiceId ? undefined : draft.voiceLanguage;
    await previewVoice(draft.phrase.trim() || 'Good morning! Time to get up', draft.voiceMode, { id: draft.voiceId, language }, (message) => { if (message) setProblem(message); });
  };

  return { listen, preparing, problem };
}

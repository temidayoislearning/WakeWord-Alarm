import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { getAccentVoices, type DeviceVoice } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/** The voices this phone has, in every language. `refresh` looks again, after more were installed. */
export function usePhoneVoices() {
  const [voices, setVoices] = useState<DeviceVoice[]>([]);
  const [loading, setLoading] = useState(true);
  const search = useRef<Promise<DeviceVoice[]>>(Promise.resolve([]));

  const refresh = useCallback(() => {
    setLoading(true);
    const found = (Platform.OS === 'android'
      ? getAccentVoices()
      : Speech.getAvailableVoicesAsync().then((all) => all.map((voice): DeviceVoice => ({ id: voice.identifier, language: voice.language })))
    ).catch(() => []);
    search.current = found;
    void found.then((all) => { if (search.current === found) { setVoices(all); setLoading(false); } });
  }, []);
  useEffect(refresh, [refresh]);
  /** The voices, once the phone has answered. It can take a second or two. */
  const found = useCallback(() => search.current, []);

  return { voices, loading, refresh, found };
}

export type PhoneVoices = ReturnType<typeof usePhoneVoices>;

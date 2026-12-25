import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { TextButton } from '@/components/Buttons';
import { Help, Problem } from '@/components/Choices';
import { useColors } from '@/hooks/useColors';
import type { Translator } from '@/hooks/useTranslator';
import { languageName } from '@/lib/language';
import type { DeviceVoice, TranslationProblem } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/** Google asks for this badge, unchanged, beside anything it translated: https://docs.cloud.google.com/translate/attribution */
export function TranslatedByGoogle() {
  const { isDark } = useColors();
  return (
    <Image accessibilityLabel="Translated by Google" accessible resizeMode="contain" style={styles.badge} testID="translated-by-google"
      source={isDark ? require('@/assets/images/translated-by-google-white.png') : require('@/assets/images/translated-by-google.png')} />
  );
}

const PROBLEMS: Record<TranslationProblem, (language: string) => string> = {
  metered: (language) => `${language} is a download of 30 to 50 MB, and you’re not on Wi-Fi.`,
  offline: (language) => `${language} has to be downloaded once. Connect to the internet and try again.`,
  slow: (language) => `${language} is taking a while to download. Try again in a minute.`,
  full: (language) => `There’s no room on your phone for ${language}. It needs about 60 MB.`,
  failed: (language) => `Your words couldn’t be translated into ${language}. Try again, or type them yourself.`,
  'not-ready': (language) => `Your words couldn’t be translated into ${language}. Try again, or type them yourself.`,
};

type StatusProps = {
  translator: Translator;
  voices: DeviceVoice[];
  /** Trying again worked. */
  onDone?: () => void;
  /** Speak the language without a translation. Leave out where the alarm already does. */
  onType?: (code: string) => void;
};

/** Why a translation takes a moment, or what went wrong and what to do about it. */
export function TranslationStatus({ translator: { busy, problem, retry }, voices, onDone, onType }: StatusProps) {
  if (busy) return busy.slow ? <Help>Getting {languageName(busy.code, voices)} ready. The first time, that’s a download of 30 to 50 MB.</Help> : null;
  if (!problem) return null;
  const { code, kind } = problem;
  const metered = kind === 'metered';
  return (
    <View testID="translation-problem">
      <Problem>{PROBLEMS[kind](languageName(code, voices))}</Problem>
      <View style={styles.actions}>
        <TextButton label={metered ? 'Download anyway' : 'Try again'} onPress={() => void retry(metered).then((worked) => { if (worked) onDone?.(); })} testID="translation-retry" />
        {onType ? <TextButton label="Type it myself" onPress={() => onType(code)} testID="translation-type" /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { width: 122, height: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 },
});

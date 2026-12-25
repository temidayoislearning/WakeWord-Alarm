import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { TextButton } from '@/components/Buttons';
import { Help } from '@/components/Choices';
import { RowGroup } from '@/components/ExpandRow';
import { TranslatedByGoogle, TranslationStatus } from '@/components/Translated';
import { useColors } from '@/hooks/useColors';
import type { PhoneVoices } from '@/hooks/usePhoneVoices';
import type { Translator } from '@/hooks/useTranslator';
import { PRIVACY_URL } from '@/lib/about';
import type { AlarmDraft } from '@/lib/alarm';
import { languageCode, languageName, languageOf, LANGUAGES, voiceIn } from '@/lib/language';
import { NATURAL_LANGUAGES } from '@/lib/naturalVoices';
import { canTranslate } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

export async function openVoiceSettings() {
  if (Platform.OS === 'android') {
    try { await Linking.sendIntent('com.android.settings.TTS_SETTINGS'); return; } catch {}
  }
  await Linking.openSettings();
}

type Props = {
  draft: AlarmDraft;
  onChange: (next: Partial<AlarmDraft>) => void;
  phone: PhoneVoices;
  translator: Translator;
  onAbout: () => void;
  /** The alarm speaks the new language now. */
  onPicked: () => void;
};

/** What language the alarm speaks. Picking one also translates its words, so it really says them in that language. */
export function LanguagePicker({ draft, onChange, phone: { voices, loading, refresh }, translator, onAbout, onPicked }: Props) {
  const colors = useColors();
  const translates = canTranslate();
  const current = languageOf(draft);

  const { natural, phoneOnly, untranslated, online } = useMemo(() => {
    const offline = new Set(voices.filter((voice) => voice.requiresNetwork !== true).map((voice) => languageCode(voice.language)));
    const spoken = Array.from(new Set(voices.map((voice) => languageCode(voice.language))))
      .filter((code) => !translates || !NATURAL_LANGUAGES.has(code))
      .sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : languageName(a, voices).localeCompare(languageName(b, voices))));
    return {
      natural: translates ? Object.keys(LANGUAGES).filter((code) => NATURAL_LANGUAGES.has(code)) : [],
      phoneOnly: spoken.filter((code) => !translates || code in LANGUAGES),
      untranslated: spoken.filter((code) => translates && !(code in LANGUAGES)),
      online: new Set(spoken.filter((code) => !offline.has(code))),
    };
  }, [voices, translates]);

  const pick = async (code: string) => {
    if ((code === current && draft.original) || await translator.translate(draft, code)) onPicked();
  };
  const typeIt = (code: string) => {
    translator.cancel();
    onChange({ ...voiceIn(draft, code, voices), phrase: draft.original ?? draft.phrase, original: undefined });
    onPicked();
  };

  const row = (code: string) => {
    const own = LANGUAGES[code]?.[1] ?? voices.find((voice) => languageCode(voice.language) === code)?.nativeLanguageName;
    const name = languageName(code, voices);
    const working = translator.busy?.code === code;
    return (
      <View key={code}>
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: current === code, checked: current === code, busy: working }} accessibilityLabel={name} testID={`language-${code}`}
          onPress={() => { void Haptics.selectionAsync().catch(() => undefined); void pick(code); }} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[styles.name, { color: colors.foreground }]}>
            {name}{own && own.toLowerCase() !== name.toLowerCase() ? <Text style={{ color: colors.mutedForeground }}> · {own}</Text> : null}
          </Text>
          {online.has(code) ? <Text style={[styles.note, { color: colors.mutedForeground }]}>Needs internet</Text> : null}
          {working ? <ActivityIndicator size="small" color={colors.primary} /> : current === code ? <Feather name="check-circle" size={20} color={colors.primary} /> : null}
        </Pressable>
        {working || translator.problem?.code === code ? (
          <View style={styles.status}><TranslationStatus translator={translator} voices={voices} onDone={onPicked} onType={typeIt} /></View>
        ) : null}
      </View>
    );
  };
  const group = (title: string | null, codes: string[], help?: string) => codes.length ? (
    <View style={styles.group}>
      {title ? <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{title}</Text> : null}
      {help ? <Help>{help}</Help> : null}
      <RowGroup plain>{codes.map(row)}</RowGroup>
    </View>
  ) : null;

  return (
    <View style={styles.page}>
      {translates
        ? group('Translate with Google', natural, 'Pick a language and your alarm says your words in it. Each new one is a download of 30 to 50 MB, just once.')
        : <Help>Type your words in the language you pick.</Help>}
      {group(translates ? 'With your phone’s voice' : null, phoneOnly)}
      {group('Type these yourself', untranslated, 'Your phone can speak these, but Google can’t translate into them here.')}
      <View>
        <Help>{loading ? 'Looking for your phone’s voices…' : 'Your phone may be able to speak more. Add them in Voice settings, then refresh.'}</Help>
        <View style={styles.links}>
          <TextButton label="Voice settings" onPress={() => void openVoiceSettings()} />
          <TextButton label="Refresh" onPress={refresh} />
        </View>
      </View>
      {translates ? <TextButton label="About translations" onPress={onAbout} testID="about-translations" /> : null}
    </View>
  );
}

/** Google asks every app that uses its translations for the credit, the link and the notice in capitals. */
export function AboutTranslations() {
  const colors = useColors();
  const text = [styles.about, { color: colors.foreground }];
  return (
    <View style={styles.page}>
      <TranslatedByGoogle />
      <Text selectable style={text}>WakeWord uses Google Translate to put your words into another language. It works on your phone, so your words aren’t sent to Google. Google does get technical details, such as your phone’s model, the languages you pick and how well the translator works.</Text>
      <Text selectable style={text}>A computer makes the translations, and some will be wrong. If a phrase matters, check it with someone who speaks the language.</Text>
      <Text selectable style={text}>THIS SERVICE MAY CONTAIN TRANSLATIONS POWERED BY GOOGLE. GOOGLE DISCLAIMS ALL WARRANTIES RELATED TO THE TRANSLATIONS, EXPRESS OR IMPLIED, INCLUDING ANY WARRANTIES OF ACCURACY, RELIABILITY, AND ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.</Text>
      <View>
        <TextButton label="Google’s translation service" onPress={() => void Linking.openURL('https://cloud.google.com/translate').catch(() => undefined)} testID="google-translation" />
        <TextButton label="Privacy policy" onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => undefined)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 22 },
  about: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22 },
  group: { gap: 10 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16 },
  name: { fontFamily: 'Inter_500Medium', fontSize: 15, flex: 1 },
  note: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  status: { paddingHorizontal: 16, paddingBottom: 10 },
  links: { flexDirection: 'row', justifyContent: 'space-between' },
});

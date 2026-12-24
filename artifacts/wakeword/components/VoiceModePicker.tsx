import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BigButton, TextButton } from '@/components/Buttons';
import { Chips, Help, Problem } from '@/components/Choices';
import { ExpandRow, RowGroup } from '@/components/ExpandRow';
import { MyVoiceRecorder } from '@/components/MyVoiceRecorder';
import { useColors } from '@/hooks/useColors';
import { useVoicePreview } from '@/hooks/useVoicePreview';
import type { AlarmDraft } from '@/lib/alarm';
import { DEFAULT_NATURAL_VOICE, NATURAL_VOICES, NATURAL_VOICES_AVAILABLE, naturalVoiceName, naturalVoiceOf } from '@/lib/naturalVoices';
import { getVoiceMode, VOICE_MODES } from '@/lib/voiceModes';
import { DeviceVoice, getAccentVoices } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

type Props = {
  draft: AlarmDraft;
  onChange: (next: Partial<AlarmDraft>) => void;
  onOpenLicence: () => void;
};
type Source = 'natural' | 'phone' | 'own';
type LanguageChoice = { code: string; name: string; nativeName?: string; offline: number };

function baseLanguage(tag: string | undefined) {
  return (tag || 'en').split(/[-_]/)[0].toLowerCase();
}

function intlName(code: string, type: 'language' | 'region') {
  try {
    const DisplayNames = (Intl as any).DisplayNames;
    return DisplayNames ? (new DisplayNames(['en'], { type }).of(code) as string | undefined) : undefined;
  } catch {
    return undefined;
  }
}

function languageName(code: string, voices: DeviceVoice[]) {
  const sample = voices.find((voice) => baseLanguage(voice.language) === code && voice.languageName);
  return sample?.languageName || intlName(code, 'language') || code.toUpperCase();
}

function accentName(language: string, voices: DeviceVoice[]) {
  const tag = language.replace(/_/g, '-').toLowerCase();
  if (baseLanguage(tag) !== 'en') {
    const sample = voices.find((voice) => voice.language.toLowerCase() === tag);
    const region = sample?.regionName || intlName(tag.split('-')[1]?.toUpperCase() ?? '', 'region');
    const name = languageName(baseLanguage(tag), voices);
    return region ? `${name} · ${region}` : name;
  }
  const regions: Record<string, string> = {
    'en-gb': 'British', 'en-us': 'American', 'en-ng': 'Nigerian', 'en-ke': 'Kenyan',
    'en-za': 'South African', 'en-gh': 'Ghanaian', 'en-au': 'Australian',
    'en-in': 'Indian', 'en-ca': 'Canadian', 'en-ie': 'Irish', 'en-nz': 'New Zealand',
    'en-tz': 'Tanzanian', 'en-ug': 'Ugandan', 'en-ph': 'Filipino',
  };
  return regions[tag] || (tag === 'en' ? 'English' : `English · ${language}`);
}

/** The alarm's voice in a word or two, for the row that leads here. */
export function useVoiceSummary(draft: AlarmDraft) {
  const code = baseLanguage(draft.voiceLanguage);
  const [voices, setVoices] = useState<DeviceVoice[]>([]);
  // Android knows the language's name ("French"); the app on its own only has the code ("fr").
  useEffect(() => {
    if (code === 'en' || Platform.OS !== 'android') return;
    let current = true;
    void getAccentVoices().then((found) => { if (current) setVoices(found); }).catch(() => undefined);
    return () => { current = false; };
  }, [code]);
  if (draft.recordingUri) return 'Your recording';
  const natural = naturalVoiceOf(draft);
  if (natural !== null) return naturalVoiceName(natural);
  const { label } = getVoiceMode(draft.voiceMode);
  return code === 'en' ? label : `${languageName(code, voices)}, ${label.toLowerCase()}`;
}

const connection = (voice: DeviceVoice) => (voice.requiresNetwork === true ? 'Online' : voice.requiresNetwork === false ? 'Offline' : 'On this phone');

/** Who speaks: a natural voice, one of the phone's, or the user. Only the chosen kind shows its options. */
export function VoiceModePicker({ draft, onChange, onOpenLicence }: Props) {
  const { listen, preparing, problem } = useVoicePreview();
  const natural = naturalVoiceOf(draft);
  const [source, setSource] = useState<Source>(draft.recordingUri ? 'own' : natural !== null ? 'natural' : 'phone');
  // Trying another kind of voice must not lose a recording or a choice made a moment ago.
  const [recording, setRecording] = useState(draft.recordingUri);
  const [naturalVoice, setNaturalVoice] = useState(natural ?? DEFAULT_NATURAL_VOICE);

  const change = (next: Partial<AlarmDraft>) => {
    onChange(next);
    void listen({ ...draft, ...next });
  };
  const chooseSource = (next: Source) => {
    setSource(next);
    if (next === 'natural') onChange({ naturalVoice, recordingUri: undefined });
    else if (next === 'phone') onChange({ naturalVoice: null, recordingUri: undefined });
    else if (recording) onChange({ recordingUri: recording });
  };

  return (
    <View style={styles.page}>
      <Chips<Source> value={source} onChange={chooseSource}
        options={[
          ...(NATURAL_VOICES_AVAILABLE ? [{ value: 'natural' as const, label: 'Natural', testID: 'voice-natural' }] : []),
          { value: 'phone', label: 'Phone', spoken: 'One of your phone’s voices', testID: 'voice-phone' },
          { value: 'own', label: 'My own', spoken: 'Your own recording', testID: 'voice-own' },
        ]} />
      {source === 'own' ? null : <BigButton tone="quiet" icon="play" busy={preparing} label={preparing ? 'Making the voice…' : 'Listen'} onPress={() => void listen(draft)} testID="voice-listen" />}
      {problem && source !== 'own' ? <Problem>{problem}</Problem> : null}

      {source === 'natural' ? (
        <>
          <RowGroup>
            {NATURAL_VOICES.map(({ id, name }) => (
              <VoiceRow key={id} name={name} selected={natural === id} busy={preparing && natural === id} testID={`natural-${id}`}
                onPress={() => { setNaturalVoice(id); change({ naturalVoice: id, recordingUri: undefined }); }} />
            ))}
          </RowGroup>
          <Help>They speak 31 languages, so just type in yours. They’re made on your phone: they work offline and your words stay private.</Help>
          <View>
            <Help>These voices are computer-made. Please don’t use them to deceive, harass or imitate anyone.</Help>
            <TextButton label="Voice licence" onPress={onOpenLicence} testID="voice-licence" />
          </View>
        </>
      ) : source === 'phone' ? (
        <PhoneVoices draft={draft} onChange={onChange} listen={(next) => void listen({ ...draft, ...next })} />
      ) : (
        <MyVoiceRecorder value={draft.recordingUri} onChange={(uri) => { setRecording(uri); onChange({ recordingUri: uri }); }} />
      )}
      {Platform.OS === 'ios' ? <Help>On iPhone, the alarm itself is Apple’s sound. Your words play once WakeWord is open.</Help> : null}
    </View>
  );
}

function VoiceRow({ name, selected, busy, onPress, testID }: { name: string; selected: boolean; busy: boolean; onPress: () => void; testID: string }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected, checked: selected, busy }} accessibilityLabel={name} accessibilityHint="Chooses this voice and plays it" testID={testID}
      onPress={() => { onPress(); void Haptics.selectionAsync().catch(() => undefined); }} style={({ pressed }) => [styles.voiceRow, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={[styles.play, { backgroundColor: colors.accent }]}>
        {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Feather name="play" size={16} color={colors.primary} />}
      </View>
      <Text style={[styles.choiceName, styles.choiceCopy, { color: colors.foreground }]}>{name}</Text>
      {selected ? <Feather name="check-circle" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
}

function PhoneVoices({ draft, onChange, listen }: { draft: AlarmDraft; onChange: (next: Partial<AlarmDraft>) => void; listen: (next: Partial<AlarmDraft>) => void }) {
  const colors = useColors();
  const { voiceMode, voiceId, voiceLanguage } = draft;
  const [voices, setVoices] = useState<DeviceVoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [languageChoice, setLanguageChoice] = useState<string | null>(null);
  const [activeAccent, setActiveAccent] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [connectionFilter, setConnectionFilter] = useState<'all' | 'offline' | 'online'>('all');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const found = Platform.OS === 'android'
        ? await getAccentVoices()
        : (await Speech.getAvailableVoicesAsync())
            .map((voice) => ({ id: voice.identifier, language: voice.language }));
      setVoices(found);
    } catch {
      setVoices([]);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const selected = voices.find((voice) => voice.id === voiceId);
  const language = languageChoice ?? baseLanguage(selected?.language ?? voiceLanguage);
  const languages = useMemo(() => {
    const byCode = new Map<string, LanguageChoice>();
    for (const voice of voices) {
      const code = baseLanguage(voice.language);
      const entry = byCode.get(code) ?? { code, name: languageName(code, voices), nativeName: voice.nativeLanguageName, offline: 0 };
      if (voice.requiresNetwork === false) entry.offline += 1;
      byCode.set(code, entry);
    }
    return Array.from(byCode.values()).sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name)));
  }, [voices]);
  const languageLabel = language === 'en' ? 'English' : languageName(language, voices);
  const languageVoices = useMemo(() => voices.filter((voice) => baseLanguage(voice.language) === language), [voices, language]);
  const filteredVoices = useMemo(() => languageVoices.filter((voice) => connectionFilter === 'all' || (connectionFilter === 'online' ? voice.requiresNetwork === true : voice.requiresNetwork === false)), [languageVoices, connectionFilter]);
  const accents = useMemo(() => Array.from(new Set(filteredVoices.map((voice) => voice.language))).sort(), [filteredVoices]);
  const shownAccent = activeAccent && accents.includes(activeAccent) ? activeAccent : (selected && accents.includes(selected.language) ? selected.language : accents[0]);
  const shownVoices = filteredVoices.filter((voice) => voice.language === shownAccent);
  const voiceName = (voice: DeviceVoice) => `${accentName(voice.language, voices)} ${voices.filter((item) => item.language === voice.language).findIndex((item) => item.id === voice.id) + 1}`;

  const chooseLanguage = (code: string) => {
    setLanguageChoice(code);
    setActiveAccent(null);
    setShowAll(false);
    setConnectionFilter('all');
    setOpen(null);
    // Switch to the phone's default voice for the new language unless the chosen voice already speaks it.
    if (baseLanguage(selected?.language ?? voiceLanguage) !== code) onChange({ voiceId: undefined, voiceLanguage: code === 'en' ? undefined : code });
    void Haptics.selectionAsync().catch(() => undefined);
  };

  const openVoiceSettings = async () => {
    if (Platform.OS === 'android') {
      try { await Linking.sendIntent('com.android.settings.TTS_SETTINGS'); return; } catch {}
    }
    await Linking.openSettings();
  };

  // Only Android says which voices work offline.
  const needsInternet = (item: LanguageChoice) => Platform.OS === 'android' && item.offline === 0;
  const languageRow = (item: LanguageChoice) => (
    <Pressable key={item.code} accessibilityRole="radio" accessibilityState={{ selected: language === item.code, checked: language === item.code }}
      accessibilityLabel={item.name} onPress={() => chooseLanguage(item.code)} style={styles.choice}>
      <Text style={[styles.choiceName, styles.choiceCopy, { color: colors.foreground }]}>
        {item.name}{item.nativeName && item.nativeName.toLowerCase() !== item.name.toLowerCase() ? ` · ${item.nativeName}` : ''}
      </Text>
      {language === item.code ? <Feather name="check-circle" size={20} color={colors.primary} /> : null}
    </Pressable>
  );

  const row = (id: string) => ({ testID: `${id}-selector`, open: open === id, onPress: () => setOpen(open === id ? null : id) });
  const phoneSettings = (
    <View style={styles.links}>
      <TextButton label="Voice settings" onPress={() => void openVoiceSettings()} />
      <TextButton label="Refresh" onPress={() => void refresh()} />
    </View>
  );

  return (
    <>
      <RowGroup>
        <ExpandRow icon="message-circle" title="Language" value={loading ? '…' : languageLabel} {...row('language')}>
          <View>{languages.filter((item) => !needsInternet(item)).map(languageRow)}</View>
          {languages.some(needsInternet) ? (
            <View>
              <Text accessibilityRole="header" style={[styles.group, { color: colors.mutedForeground }]}>These need internet</Text>
              {languages.filter(needsInternet).map(languageRow)}
            </View>
          ) : null}
          <Help>{!loading && !languages.length ? 'No voices found.' : 'These are the languages your phone can speak.'} Add more in Voice settings, then refresh.</Help>
          {phoneSettings}
        </ExpandRow>

        <ExpandRow icon="globe" title="Accent" value={loading ? '…' : selected ? voiceName(selected) : voiceId ? 'Not on this phone' : 'Phone’s default'} {...row('accent')}>
          <View testID="accent-panel">
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: !voiceId, checked: !voiceId }} onPress={() => onChange({ voiceId: undefined, voiceLanguage: language === 'en' ? undefined : language })} style={styles.choice}>
              <Text style={[styles.choiceName, styles.choiceCopy, { color: colors.foreground }]}>Phone’s default {languageLabel} voice</Text>
              {!voiceId ? <Feather name="check-circle" size={20} color={colors.primary} /> : null}
            </Pressable>
            {accents.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accents}>
                {accents.map((accent) => (
                  <Pressable key={accent} accessibilityRole="button" accessibilityState={{ selected: shownAccent === accent }} onPress={() => { setActiveAccent(accent); setShowAll(false); }}
                    style={[styles.accent, { backgroundColor: shownAccent === accent ? colors.accent : colors.background, borderColor: shownAccent === accent ? colors.primary : colors.border }]}>
                    <Text style={[styles.accentText, { color: shownAccent === accent ? colors.accentForeground : colors.foreground }]}>{accentName(accent, voices)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            {shownVoices.slice(0, showAll ? undefined : 4).map((voice) => (
              <View key={voice.id} style={styles.choice}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Listen to ${voiceName(voice)}`} onPress={() => listen({ voiceId: voice.id, voiceLanguage: voice.language })} style={[styles.play, { backgroundColor: colors.accent }]}>
                  <Feather name="play" size={16} color={colors.primary} />
                </Pressable>
                <Pressable accessibilityRole="radio" accessibilityState={{ selected: voiceId === voice.id, checked: voiceId === voice.id }} accessibilityLabel={`Choose ${voiceName(voice)}`}
                  onPress={() => { onChange({ voiceId: voice.id, voiceLanguage: voice.language }); void Haptics.selectionAsync().catch(() => undefined); }}
                  style={styles.choiceMain}>
                  <View style={styles.choiceCopy}>
                    <Text style={[styles.choiceName, { color: colors.foreground }]}>{voiceName(voice)}</Text>
                    <Text style={[styles.choiceDetail, { color: colors.mutedForeground }]}>{connection(voice)}{voice.quality && voice.quality >= 400 ? ' · Higher quality' : ''}</Text>
                  </View>
                  {voiceId === voice.id ? <Feather name="check-circle" size={20} color={colors.primary} /> : null}
                </Pressable>
              </View>
            ))}
            {shownVoices.length > 4 ? <TextButton label={showAll ? 'Show fewer' : `Show all ${shownVoices.length}`} onPress={() => setShowAll(!showAll)} /> : null}
            {!loading && !shownVoices.length ? <Help>No voices here. Add some in Voice settings, then refresh.</Help> : null}
          </View>
          {Platform.OS === 'android' && languageVoices.some((voice) => voice.requiresNetwork) ? (
            <Chips label="Show voices that work" value={connectionFilter} onChange={(value) => { setConnectionFilter(value); setActiveAccent(null); setShowAll(false); }}
              options={[{ value: 'all', label: 'Any' }, { value: 'offline', label: 'Offline' }, { value: 'online', label: 'Online' }]} />
          ) : null}
          {phoneSettings}
        </ExpandRow>

        <ExpandRow icon="zap" title="Energy" value={getVoiceMode(voiceMode).label} {...row('energy')}>
          <Chips threes value={voiceMode} onChange={(value) => onChange({ voiceMode: value })}
            options={VOICE_MODES.map((mode) => ({ value: mode.id, label: mode.label, spoken: `${mode.label}: ${mode.detail}`, testID: `voice-${mode.id}` }))} />
          <Help>{getVoiceMode(voiceMode).detail}.</Help>
        </ExpandRow>
      </RowGroup>

      {language !== 'en' ? (
        <Help>WakeWord doesn’t translate. It says your words exactly as you type them, so write them in {languageLabel}.</Help>
      ) : null}
      <Help>Online voices may send your words to your phone’s speech provider. If one can’t be reached, the alarm plays a tone instead.</Help>
    </>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  links: { flexDirection: 'row', justifyContent: 'space-between' },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  choiceMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  choiceCopy: { flex: 1 },
  choiceName: { fontFamily: 'Inter_500Medium', fontSize: 15 },
  choiceDetail: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 1 },
  group: { fontFamily: 'Inter_600SemiBold', fontSize: 13, marginTop: 6 },
  play: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  accents: { gap: 8, paddingVertical: 8 },
  accent: { borderWidth: 1, borderRadius: 20, minHeight: 40, justifyContent: 'center', paddingHorizontal: 15 },
  accentText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
});

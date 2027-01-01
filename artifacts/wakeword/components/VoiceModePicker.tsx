import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { VOICE_MODES, VoiceModeId, speakWithVoiceMode } from '@/lib/voiceModes';
import { DeviceVoice, getAccentVoices } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

type Props = {
  value: VoiceModeId;
  onChange: (value: VoiceModeId) => void;
  voiceId?: string;
  voiceLanguage?: string;
  onVoiceChange: (id?: string, language?: string) => void;
  phrase: string;
  colors: any;
};
type VoiceChoice = DeviceVoice;
type LanguageChoice = { code: string; name: string; nativeName?: string; voices: number; offline: number; online: number };

const ICONS: Record<VoiceModeId, keyof typeof Feather.glyphMap> = {
  gentle: 'wind', focused: 'target', energized: 'zap', urgent: 'alert-circle', deep: 'volume-1',
  coach: 'award', drill: 'activity', cheerful: 'sun', calm: 'cloud', robotic: 'cpu',
};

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

function languageName(code: string, voices: VoiceChoice[]) {
  const sample = voices.find((voice) => baseLanguage(voice.language) === code && voice.languageName);
  return sample?.languageName || intlName(code, 'language') || code.toUpperCase();
}

function accentName(language: string, voices: VoiceChoice[] = []) {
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

export function VoiceModePicker({ value, onChange, voiceId, voiceLanguage, onVoiceChange, phrase, colors }: Props) {
  const [voices, setVoices] = useState<VoiceChoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [languageExpanded, setLanguageExpanded] = useState(false);
  const [languageChoice, setLanguageChoice] = useState<string | null>(null);
  const [energyExpanded, setEnergyExpanded] = useState(false);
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
      const entry = byCode.get(code) ?? {
        code, name: languageName(code, voices), nativeName: voice.nativeLanguageName, voices: 0, offline: 0, online: 0,
      };
      entry.voices += 1;
      if (voice.requiresNetwork === false) entry.offline += 1;
      if (voice.requiresNetwork === true) entry.online += 1;
      byCode.set(code, entry);
    }
    return Array.from(byCode.values()).sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name)));
  }, [voices]);
  const languageLabel = language === 'en' ? 'English' : languageName(language, voices);
  const languageVoices = useMemo(() => voices.filter((voice) => baseLanguage(voice.language) === language), [voices, language]);
  const filteredVoices = useMemo(() => languageVoices.filter((voice) => connectionFilter === 'all' || (connectionFilter === 'online' ? voice.requiresNetwork === true : voice.requiresNetwork === false)), [languageVoices, connectionFilter]);
  const accents = useMemo(() => Array.from(new Set(filteredVoices.map((voice) => voice.language))).sort(), [filteredVoices]);
  const shownAccent = activeAccent && accents.includes(activeAccent) ? activeAccent : (selected && accents.includes(selected.language) ? selected.language : accents[0]);
  const defaultLabel = language === 'en' ? 'US English default' : `Phone’s default ${languageLabel} voice`;
  const shownVoices = filteredVoices.filter((voice) => voice.language === shownAccent);
  const selectedIndex = selected ? voices.filter((voice) => voice.language === selected.language).findIndex((voice) => voice.id === selected.id) + 1 : 0;

  const preview = async (voice: VoiceChoice | undefined = selected) => {
    const showError = () => Alert.alert('Voice unavailable', voice?.requiresNetwork
      ? 'Check your internet connection or try another voice.'
      : 'Try another voice or check your phone’s text-to-speech settings.');
    try {
      await Speech.stop();
      // Never translated: the phrase is spoken exactly as typed, in the chosen voice's language.
      await speakWithVoiceMode(phrase.trim() || (language === 'en' ? 'Good morning. It is time to wake up.' : languageLabel), value, { onError: showError }, voice?.id, voice?.language ?? (language === 'en' ? undefined : language));
    } catch {
      showError();
    }
  };

  const chooseLanguage = (code: string) => {
    setLanguageChoice(code);
    setActiveAccent(null);
    setShowAll(false);
    setConnectionFilter('all');
    setLanguageExpanded(false);
    // Switch to the phone's default voice for the new language unless the chosen voice already speaks it.
    if (baseLanguage(selected?.language ?? voiceLanguage) !== code) onVoiceChange(undefined, code === 'en' ? undefined : code);
    void Haptics.selectionAsync().catch(() => undefined);
  };

  const openVoiceSettings = async () => {
    if (Platform.OS === 'android') {
      try { await Linking.sendIntent('com.android.settings.TTS_SETTINGS'); return; } catch {}
    }
    await Linking.openSettings();
  };

  return (
    <View>
      <View style={styles.headingRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>Choose your voice</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Preview chosen voice" onPress={() => void preview()} style={[styles.preview, { backgroundColor: colors.accent }]}>
          <Feather name="play" size={14} color={colors.primary} />
          <Text style={[styles.previewText, { color: colors.primary }]}>Listen</Text>
        </Pressable>
      </View>
      <Text style={[styles.help, { color: colors.mutedForeground }]}>Choose a language and accent, then set the energy of your alarm.</Text>

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: languageExpanded }} testID="language-selector"
        onPress={() => setLanguageExpanded(!languageExpanded)}
        style={[styles.accentButton, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 10 }]}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}><Feather name="message-circle" size={18} color={colors.primary} /></View>
        <View style={styles.accentCopy}>
          <Text style={[styles.accentLabel, { color: colors.foreground }]}>Language</Text>
          <Text style={[styles.accentDetail, { color: colors.mutedForeground }]}>
            {loading ? 'Finding your languages…' : `${languageLabel} · ${languageVoices.length} ${languageVoices.length === 1 ? 'voice' : 'voices'}${languageVoices.some((voice) => voice.requiresNetwork === false) ? ' · works offline' : languageVoices.length ? ' · needs internet' : ''}`}
          </Text>
        </View>
        <Feather name={languageExpanded ? 'chevron-up' : 'chevron-down'} size={19} color={colors.mutedForeground} />
      </Pressable>

      {languageExpanded ? (
        <View style={[styles.accentPanel, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 0, marginBottom: 10 }]}>
          <Text style={[styles.panelTitle, { color: colors.foreground }]}>Languages on this phone</Text>
          <Text style={[styles.panelHelp, { color: colors.mutedForeground }]}>
            These come from your phone’s speech engine, so the list and how natural each voice sounds depend on your phone. Missing a language? Add it in Voice settings, then refresh.
          </Text>
          {languages.map((item) => (
            <Pressable key={item.code} accessibilityRole="radio" accessibilityState={{ selected: language === item.code }}
              accessibilityLabel={`${item.name}, ${item.voices} voices`} onPress={() => chooseLanguage(item.code)}
              style={[styles.voiceRow, { borderColor: colors.border, paddingVertical: 9 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.voiceName, { color: colors.foreground }]}>
                  {item.name}{item.nativeName && item.nativeName.toLowerCase() !== item.name.toLowerCase() ? ` · ${item.nativeName}` : ''}
                </Text>
                <Text style={[styles.voiceConnection, { color: colors.mutedForeground }]}>
                  {item.voices} {item.voices === 1 ? 'voice' : 'voices'}{Platform.OS === 'android' ? (item.offline ? ' · works offline' : ' · needs internet') : ''}
                </Text>
              </View>
              {language === item.code ? <Feather name="check-circle" size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
          {!loading && !languages.length ? <Text style={[styles.panelHelp, { color: colors.mutedForeground }]}>No voices found. Add one in your phone’s text-to-speech settings, then refresh.</Text> : null}
          <View style={styles.panelActions}>
            <Pressable accessibilityRole="button" onPress={() => void openVoiceSettings()}><Text style={[styles.actionText, { color: colors.primary }]}>Voice settings</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => void refresh()}><Text style={[styles.actionText, { color: colors.primary }]}>Refresh voices</Text></Pressable>
          </View>
        </View>
      ) : null}

      {language !== 'en' ? (
        <Text style={[styles.notice, { color: colors.mutedForeground, backgroundColor: colors.accent }]}>
          WakeWord doesn’t translate. Your phrase is spoken exactly as you type it, so write it in {languageLabel}.
        </Text>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
        style={[styles.accentButton, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}><Feather name="globe" size={18} color={colors.primary} /></View>
        <View style={styles.accentCopy}>
          <Text style={[styles.accentLabel, { color: colors.foreground }]}>Accent & voice</Text>
          <Text style={[styles.accentDetail, { color: colors.mutedForeground }]}>
            {loading ? 'Finding your voices…' : selected ? `${accentName(selected.language, voices)} · Voice ${selectedIndex} · ${selected.requiresNetwork ? 'Online' : selected.requiresNetwork === false ? 'Offline' : 'Device voice'}` : voiceId ? 'Saved voice unavailable · using default' : defaultLabel}
          </Text>
        </View>
        <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={19} color={colors.mutedForeground} />
      </Pressable>

      {expanded ? (
        <View style={[styles.accentPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.panelTitle, { color: colors.foreground }]}>Available accents</Text>
          <Text style={[styles.panelHelp, { color: colors.mutedForeground }]}>
            {Platform.OS === 'android' ? 'Tap play to hear a voice, then select it. Higher quality is rated by your phone. Online voices need internet; your alarm has a fallback tone.' : 'Tap play to hear a voice, then select it.'}
          </Text>
          <Pressable accessibilityRole="radio" accessibilityState={{ selected: !voiceId }} onPress={() => onVoiceChange(undefined, language === 'en' ? undefined : language)}
            style={[styles.voiceRow, { borderColor: colors.border }]}>
            <Text style={[styles.voiceName, { color: colors.foreground }]}>{defaultLabel}</Text>
            {!voiceId ? <Feather name="check-circle" size={18} color={colors.primary} /> : null}
          </Pressable>
          {Platform.OS === 'android' && voices.length ? (
            <View style={styles.filters} accessibilityLabel="Filter by connection">
              {(['all', 'offline', 'online'] as const).map((filter) => (
                <Pressable key={filter} accessibilityRole="button" accessibilityState={{ selected: connectionFilter === filter }}
                  onPress={() => { setConnectionFilter(filter); setActiveAccent(null); setShowAll(false); }}
                  style={[styles.filterChip, { backgroundColor: connectionFilter === filter ? colors.accent : colors.secondary, borderColor: connectionFilter === filter ? colors.primary : colors.border }]}>
                  <Text style={[styles.chipText, { color: colors.foreground }]}>{filter === 'all' ? 'All' : filter === 'online' ? 'Online' : 'Offline'}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {accents.length ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accentChips}>
                {accents.map((accent) => (
                  <Pressable key={accent} accessibilityRole="button" onPress={() => { setActiveAccent(accent); setShowAll(false); }}
                    style={[styles.chip, { backgroundColor: shownAccent === accent ? colors.accent : colors.secondary, borderColor: shownAccent === accent ? colors.primary : colors.border }]}>
                    <Text style={[styles.chipText, { color: colors.foreground }]}>{accentName(accent, voices)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {shownVoices.slice(0, showAll ? undefined : 6).map((voice) => (
                <View key={voice.id} style={[styles.voiceRow, { borderColor: colors.border }]}>
                  <Pressable accessibilityRole="radio" accessibilityState={{ selected: voiceId === voice.id }}
                    accessibilityLabel={`Select ${accentName(voice.language, voices)} voice ${voices.filter((item) => item.language === voice.language).findIndex((item) => item.id === voice.id) + 1}`}
                    onPress={() => { onVoiceChange(voice.id, voice.language); void Haptics.selectionAsync().catch(() => undefined); }}
                    style={{ flex: 1, paddingVertical: 9 }}>
                    <Text style={[styles.voiceName, { color: colors.foreground }]}>{accentName(voice.language, voices)} · Voice {voices.filter((item) => item.language === voice.language).findIndex((item) => item.id === voice.id) + 1}</Text>
                    <Text style={[styles.voiceConnection, { color: colors.mutedForeground }]}>{voice.requiresNetwork === true ? 'Online' : voice.requiresNetwork === false ? 'Offline' : 'Device voice'}{voice.quality && voice.quality >= 400 ? ' · Higher quality' : ''}{voiceId === voice.id ? ' · Selected' : ''}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Preview ${accentName(voice.language, voices)} voice ${voices.filter((item) => item.language === voice.language).findIndex((item) => item.id === voice.id) + 1}`}
                    onPress={() => void preview(voice)} style={[styles.voicePlay, { backgroundColor: colors.accent }]}>
                    <Feather name="play" size={15} color={colors.primary} />
                    <Text style={[styles.previewText, { color: colors.primary }]}>Play</Text>
                  </Pressable>
                  {voiceId === voice.id ? <Feather name="check-circle" size={18} color={colors.primary} /> : null}
                </View>
              ))}
              {shownVoices.length > 6 ? (
                <Pressable accessibilityRole="button" onPress={() => setShowAll(!showAll)} style={{ paddingVertical: 10 }}>
                  <Text style={[styles.actionText, { color: colors.primary }]}>{showAll ? 'Show fewer voices' : `Show all ${shownVoices.length} voices`}</Text>
                </Pressable>
              ) : null}
            </>
          ) : !loading ? <Text style={[styles.panelHelp, { color: colors.mutedForeground }]}>No voices found for this filter. Add voices in your phone’s text-to-speech settings, then refresh.</Text> : null}
          <View style={styles.panelActions}>
            <Pressable accessibilityRole="button" onPress={() => void openVoiceSettings()}><Text style={[styles.actionText, { color: colors.primary }]}>Voice settings</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => void refresh()}><Text style={[styles.actionText, { color: colors.primary }]}>Refresh voices</Text></Pressable>
          </View>
        </View>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: energyExpanded }} testID="energy-selector"
        onPress={() => setEnergyExpanded(!energyExpanded)} style={[styles.accentButton, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 10 }]}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}><Feather name="sliders" size={18} color={colors.primary} /></View>
        <View style={styles.accentCopy}><Text style={[styles.accentLabel, { color: colors.foreground }]}>Voice energy</Text><Text style={[styles.accentDetail, { color: colors.mutedForeground }]}>{VOICE_MODES.find((mode) => mode.id === value)?.label} · change delivery</Text></View>
        <Feather name={energyExpanded ? 'chevron-up' : 'chevron-down'} size={19} color={colors.mutedForeground} />
      </Pressable>
      {energyExpanded ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} style={{ marginTop: 10 }}>
        {VOICE_MODES.map((mode) => {
          const selectedMode = value === mode.id;
          return (
            <Pressable key={mode.id} accessibilityRole="radio" accessibilityState={{ selected: selectedMode }} testID={`voice-${mode.id}`}
              onPress={() => { onChange(mode.id); void Haptics.selectionAsync().catch(() => undefined); }}
              style={[styles.card, { backgroundColor: selectedMode ? colors.accent : colors.card, borderColor: selectedMode ? colors.primary : colors.border }]}>
              <View style={styles.cardTop}>
                <Feather name={ICONS[mode.id]} size={18} color={selectedMode ? colors.primary : colors.mutedForeground} />
                {selectedMode ? <Feather name="check-circle" size={16} color={colors.primary} /> : null}
              </View>
              <Text style={[styles.name, { color: colors.foreground }]}>{mode.label}</Text>
              <Text style={[styles.detail, { color: colors.mutedForeground }]}>{mode.detail}</Text>
            </Pressable>
          );
        })}
      </ScrollView> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '700' },
  help: { fontSize: 12, lineHeight: 18, marginTop: 4, marginBottom: 14 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 12 },
  previewText: { fontSize: 12, fontWeight: '700' },
  accentButton: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 13, minHeight: 68 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  accentCopy: { flex: 1 },
  accentLabel: { fontSize: 14, fontWeight: '700' },
  accentDetail: { fontSize: 12, marginTop: 3 },
  accentPanel: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 8 },
  panelTitle: { fontSize: 14, fontWeight: '700' },
  panelHelp: { fontSize: 11, lineHeight: 17, marginTop: 5, marginBottom: 7 },
  accentChips: { flexDirection: 'row', gap: 7, paddingVertical: 10 },
  filters: { flexDirection: 'row', gap: 7, paddingTop: 12 },
  filterChip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 },
  voiceConnection: { fontSize: 11, marginTop: 2 },
  voicePlay: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 12, paddingHorizontal: 11, minHeight: 42 },
  chip: { borderWidth: 1, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 12 },
  chipText: { fontSize: 12, fontWeight: '600' },
  voiceRow: { minHeight: 44, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  voiceName: { fontSize: 13, fontWeight: '600', flex: 1 },
  panelActions: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 14 },
  actionText: { fontSize: 12, fontWeight: '700', paddingVertical: 6 },
  notice: { fontSize: 12, lineHeight: 17, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12, marginBottom: 10, overflow: 'hidden' },
  energyLabel: { fontSize: 13, fontWeight: '700', marginTop: 18, marginBottom: 9 },
  row: { gap: 10, paddingRight: 16 },
  card: { width: 122, minHeight: 100, borderWidth: 1, borderRadius: 16, padding: 12 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  name: { fontSize: 14, fontWeight: '800' },
  detail: { fontSize: 11, lineHeight: 15, marginTop: 4 },
});


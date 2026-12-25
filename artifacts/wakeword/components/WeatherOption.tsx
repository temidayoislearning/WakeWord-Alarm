import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { TextButton } from '@/components/Buttons';
import { CheckRow, Chips, Help, Problem } from '@/components/Choices';
import { useColors } from '@/hooks/useColors';
import { EARLY_OPTIONS } from '@/lib/earlyRing';
import { searchCities, type City } from '@/lib/weather';

type Props = {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  /** Minutes before the alarm for an extra ring when rain or snow is expected; 0 = off. */
  early: number;
  onEarlyChange: (minutes: number) => void;
  city: City | null;
  onCityChange: (city: City) => void;
  /** Set when the alarm can show the weather but not speak it (own recording, other language). */
  silentReason: string | null;
  /** A natural voice can't be made while the alarm rings, so the phone's own voice reads the weather. */
  byPhoneVoice: boolean;
};

/** Today's weather in the wake-up, and an extra early ring for rain or snow, for a city typed once. */
export function WeatherOption({ enabled, onChange, early, onEarlyChange, city, onCityChange, silentReason, byPhoneVoice }: Props) {
  const colors = useColors();
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<City[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsCity = enabled || early > 0;
  const searching = needsCity && (!city || changing);
  const speaks = Platform.OS === 'android' && !silentReason;

  const search = async () => {
    if (query.trim().length < 2 || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResults(await searchCities(query));
    } catch {
      setResults(null);
      setError('Couldn’t reach the weather service. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <CheckRow label="Say today’s weather after my words" checked={enabled} onChange={onChange} testID="weather-toggle" />
      {enabled && !speaks ? <Help>The ring screen shows it. {silentReason ?? 'It’s only spoken on Android.'}</Help> : null}
      {enabled && speaks && byPhoneVoice ? <Help>Your phone’s own voice reads it, in between your words.</Help> : null}

      {Platform.OS !== 'ios' ? (
        <Chips label="Extra early ring for rain or snow" value={early} onChange={onEarlyChange}
          options={EARLY_OPTIONS.map((value) => ({ value: value as number, label: value ? `${value} min` : 'Off', spoken: value ? `Extra ring ${value} minutes early for rain or snow` : 'No extra ring', testID: `early-${value}` }))} />
      ) : null}
      {early ? <Help>Your normal alarm still rings too. Open WakeWord before bed: that’s when it checks the forecast.</Help> : null}

      {needsCity && city && !changing ? (
        <View style={styles.cityRow}>
          <Text style={[styles.city, { color: colors.foreground }]} testID="weather-city">{city.name}</Text>
          <TextButton label="Change city" onPress={() => { setChanging(true); setResults(null); setQuery(''); }} testID="weather-change" />
        </View>
      ) : null}

      {searching ? (
        <View style={styles.search}>
          <View style={styles.searchRow}>
            <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder="Your city" placeholderTextColor={colors.mutedForeground}
              returnKeyType="search" autoCorrect={false} testID="weather-query" accessibilityLabel="Your city"
              style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]} />
            <Pressable onPress={() => void search()} disabled={query.trim().length < 2 || busy} accessibilityRole="button" accessibilityLabel="Search for city" testID="weather-search"
              style={[styles.searchButton, { backgroundColor: colors.primary, opacity: query.trim().length < 2 ? 0.5 : 1 }]}>
              {busy ? <ActivityIndicator size="small" color={colors.primaryForeground} /> : <Feather name="search" size={18} color={colors.primaryForeground} />}
            </Pressable>
          </View>
          {results?.map((item, index) => (
            <Pressable key={`${item.latitude},${item.longitude},${index}`} accessibilityRole="button" testID={`weather-result-${index}`}
              onPress={() => { onCityChange(item); setChanging(false); setResults(null); }}
              style={[styles.result, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <Text style={[styles.city, { color: colors.foreground }]}>{item.name}</Text>
            </Pressable>
          ))}
          {results?.length === 0 ? <Help>No city found. Check the spelling.</Help> : null}
          {error ? <Problem testID="weather-error">{error}</Problem> : null}
        </View>
      ) : null}

      {needsCity ? (
        <Help>
          Needs internet; without it, your alarm rings as normal. Your city search and its rough location go to Open-Meteo. Weather data by Open-Meteo.com (CC BY 4.0).
        </Help>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  cityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  city: { fontFamily: 'Inter_500Medium', fontSize: 15, flexShrink: 1 },
  search: { gap: 8 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, minHeight: 48, fontFamily: 'Inter_400Regular', fontSize: 16 },
  searchButton: { width: 48, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  result: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, minHeight: 46, justifyContent: 'center' },
});

import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useColors } from '@/hooks/useColors';
import { searchCities, type City } from '@/lib/weather';

type Props = {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  city: City | null;
  onCityChange: (city: City) => void;
  /** Set when the alarm can show the weather but not speak it (own recording, other language). */
  silentReason: string | null;
};

/** Alarm form row: add today's weather to the wake-up, for a city the user types once. */
export function WeatherOption({ enabled, onChange, city, onCityChange, silentReason }: Props) {
  const colors = useColors();
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<City[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searching = enabled && (!city || changing);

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

  const speaks = Platform.OS === 'android' && !silentReason;

  return (
    <View style={styles.section}>
      <Pressable accessibilityRole="switch" accessibilityState={{ checked: enabled }} accessibilityLabel="Weather in the wake-up" testID="weather-toggle"
        onPress={() => onChange(!enabled)} style={styles.heading}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}>
          <Feather name="cloud-rain" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.label, { color: colors.foreground }]}>Weather in the wake-up</Text>
        <View style={[styles.box, { borderColor: enabled ? colors.primary : colors.border, backgroundColor: enabled ? colors.primary : 'transparent' }]}>
          {enabled ? <Feather name="check" size={13} color={colors.primaryForeground} /> : null}
        </View>
      </Pressable>

      {enabled && city && !changing ? (
        <View style={styles.cityRow}>
          <Text style={[styles.city, { color: colors.foreground }]} testID="weather-city">{city.name}</Text>
          <Pressable onPress={() => { setChanging(true); setResults(null); setQuery(''); }} accessibilityRole="button" testID="weather-change" hitSlop={10}>
            <Text style={[styles.link, { color: colors.primary }]}>Change city</Text>
          </Pressable>
        </View>
      ) : null}

      {searching ? (
        <>
          <View style={styles.searchRow}>
            <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder="Your city" placeholderTextColor={colors.mutedForeground}
              returnKeyType="search" autoCorrect={false} testID="weather-query"
              style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]} />
            <Pressable onPress={() => void search()} disabled={query.trim().length < 2 || busy} accessibilityRole="button" accessibilityLabel="Search for city" testID="weather-search"
              style={[styles.searchButton, { backgroundColor: colors.primary, opacity: query.trim().length < 2 ? 0.5 : 1 }]}>
              {busy ? <ActivityIndicator size="small" color={colors.primaryForeground} /> : <Feather name="search" size={17} color={colors.primaryForeground} />}
            </Pressable>
          </View>
          {results?.map((item, index) => (
            <Pressable key={`${item.latitude},${item.longitude},${index}`} accessibilityRole="button" testID={`weather-result-${index}`}
              onPress={() => { onCityChange(item); setChanging(false); setResults(null); }}
              style={[styles.result, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <Text style={[styles.resultText, { color: colors.foreground }]}>{item.name}</Text>
            </Pressable>
          ))}
          {results?.length === 0 ? <Text style={[styles.help, { color: colors.mutedForeground }]}>No city found. Check the spelling.</Text> : null}
          {error ? <Text style={[styles.help, { color: colors.mutedForeground }]} testID="weather-error">{error}</Text> : null}
        </>
      ) : null}

      <Text style={[styles.help, { color: colors.mutedForeground }]}>
        {!enabled
          ? 'Off: the alarm only says your phrase.'
          : `${!city ? 'Choose a city to finish setting this up. ' : ''}${speaks ? 'After your phrase, the alarm says today’s weather, and the ring screen shows it.' : `The ring screen shows today’s weather. ${silentReason ?? 'It’s only spoken on Android.'}`} Needs internet when it rings; without it, the alarm rings as normal. Your city search and its rough location go to Open-Meteo.`}
      </Text>
      {enabled ? <Text style={[styles.help, { color: colors.mutedForeground }]}>Weather data by Open-Meteo.com (CC BY 4.0)</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 22 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 32 },
  icon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 14, flex: 1 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  cityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 },
  city: { fontFamily: 'Inter_500Medium', fontSize: 13, flexShrink: 1 },
  link: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 9 },
  input: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontFamily: 'Inter_400Regular', fontSize: 14 },
  searchButton: { width: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  result: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 6 },
  resultText: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  help: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 7, marginLeft: 2 },
});

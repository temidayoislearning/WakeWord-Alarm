import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { TextButton } from '@/components/Buttons';
import { Chips, Help } from '@/components/Choices';
import { THEMES, type Appearance, type ThemeId } from '@/constants/colors';
import { useColors, useThemeSettings } from '@/hooks/useColors';
import { APP_VERSION, PRIVACY_URL, SUPPORT_EMAIL } from '@/lib/about';

/** Colours, and the few things that belong to the whole app. */
export function SettingsPanel() {
  const colors = useColors();
  const { themeId, appearance, setThemeId, setAppearance } = useThemeSettings();
  return (
    <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]} testID="settings-panel">
      <View style={styles.swatches}>
        {(Object.keys(THEMES) as ThemeId[]).map((id) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: themeId === id, checked: themeId === id }} accessibilityLabel={`${THEMES[id].label} theme`} testID={`theme-${id}`}
            onPress={() => { setThemeId(id); void Haptics.selectionAsync().catch(() => undefined); }} style={styles.item}>
            <View style={[styles.swatch, { backgroundColor: THEMES[id].swatch, borderColor: themeId === id ? colors.foreground : 'transparent' }]}>
              {themeId === id ? <Feather name="check" size={18} color="#FFFFFF" /> : null}
            </View>
            <Text style={[styles.label, { color: themeId === id ? colors.foreground : colors.mutedForeground }]}>{THEMES[id].label}</Text>
          </Pressable>
        ))}
      </View>
      <Chips<Appearance> value={appearance} onChange={setAppearance}
        options={[
          { value: 'auto', label: 'Auto', spoken: 'Follow the phone’s light or dark setting' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]} />
      <View style={styles.links}>
        <TextButton label="Privacy policy" onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => undefined)} testID="privacy-policy" />
        {SUPPORT_EMAIL ? (
          <TextButton label="Get help" onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`WakeWord ${APP_VERSION}`)}`).catch(() => undefined)} testID="get-help" />
        ) : null}
        <Help>Version {APP_VERSION}</Help>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 16 },
  swatches: { flexDirection: 'row', justifyContent: 'space-between' },
  item: { alignItems: 'center', gap: 6, minWidth: 56 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
});

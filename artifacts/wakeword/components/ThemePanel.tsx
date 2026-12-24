import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips } from '@/components/Choices';
import { THEMES, type Appearance, type ThemeId } from '@/constants/colors';
import { useColors, useThemeSettings } from '@/hooks/useColors';

export function ThemePanel() {
  const colors = useColors();
  const { themeId, appearance, setThemeId, setAppearance } = useThemeSettings();
  return (
    <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]} testID="theme-panel">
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
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 16 },
  swatches: { flexDirection: 'row', justifyContent: 'space-between' },
  item: { alignItems: 'center', gap: 6, minWidth: 56 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});

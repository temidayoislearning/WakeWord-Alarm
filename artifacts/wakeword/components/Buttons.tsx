import { Feather } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { useColors } from '@/hooks/useColors';

type Icon = keyof typeof Feather.glyphMap;

type BigProps = {
  label: string;
  onPress: () => void;
  icon?: Icon;
  busy?: boolean;
  /** `main` is the one thing to do on a screen; `quiet` sits beside it; `danger` deletes. */
  tone?: 'main' | 'quiet' | 'danger';
  testID?: string;
};

export function BigButton({ label, onPress, icon, busy, tone = 'main', testID }: BigProps) {
  const colors = useColors();
  const fill = tone === 'main' ? colors.primary : tone === 'danger' ? colors.destructive : colors.accent;
  const ink = tone === 'main' ? colors.primaryForeground : tone === 'danger' ? colors.destructiveForeground : colors.accentForeground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy }}
      disabled={busy}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.big, { backgroundColor: fill, opacity: pressed || busy ? 0.8 : 1 }]}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Feather name={icon} size={20} color={ink} /> : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[styles.bigText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function TextButton({ label, onPress, icon, testID }: { label: string; onPress: () => void; icon?: Icon; testID?: string }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID} onPress={onPress}
      style={({ pressed }) => [styles.text, { opacity: pressed ? 0.6 : 1 }]}>
      {icon ? <Feather name={icon} size={16} color={colors.primary} /> : null}
      <Text style={[styles.textLabel, { color: colors.primary }]}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, testID, filled }: { icon: Icon; label: string; onPress: () => void; testID?: string; filled?: boolean }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.icon, { backgroundColor: filled ? colors.accent : 'transparent', opacity: pressed ? 0.6 : 1 }]}>
      <Feather name={icon} size={filled ? 19 : 24} color={filled ? colors.primary : colors.foreground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  big: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, borderRadius: 18, paddingHorizontal: 22 },
  bigText: { fontFamily: 'Inter_700Bold', fontSize: 17, flexShrink: 1 },
  text: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, paddingRight: 8 },
  textLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});

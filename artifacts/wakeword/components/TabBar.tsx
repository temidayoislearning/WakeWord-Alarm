import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';

export type Tab = 'alarms' | 'sleep' | 'mornings';

const TABS: { id: Tab; label: string; icon: 'alarm' | 'moon' | 'sunny' }[] = [
  { id: 'alarms', label: 'Alarms', icon: 'alarm' },
  { id: 'sleep', label: 'Sleep', icon: 'moon' },
  { id: 'mornings', label: 'Mornings', icon: 'sunny' },
];

export function TabBar({ value, onChange }: { value: Tab; onChange: (tab: Tab) => void }) {
  const colors = useColors();
  const insets = useScreenInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: insets.bottom }]}>
      {TABS.map(({ id, label, icon }) => {
        const selected = value === id;
        return (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={label} testID={`tab-${id}`} onPress={() => onChange(id)} style={styles.tab}>
            {/* collapsable: otherwise Android only creates this view when it is first selected, and loses its rounded corners. */}
            <View collapsable={false} style={[styles.icon, { backgroundColor: selected ? colors.accent : 'transparent' }]}>
              <Ionicons name={selected ? icon : `${icon}-outline`} size={22} color={selected ? colors.primary : colors.mutedForeground} />
            </View>
            <Text maxFontSizeMultiplier={1.2} style={[styles.label, { color: selected ? colors.primary : colors.mutedForeground }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 62, paddingVertical: 7 },
  icon: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});

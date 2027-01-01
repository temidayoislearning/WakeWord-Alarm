import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useColors } from '@/hooks/useColors';

type Option<T> = {
  value: T;
  label: string;
  /** For screen readers, when the label alone isn't clear. */
  spoken?: string;
  testID?: string;
};

type ChipsProps<T> = {
  /** Shown above the choices when there is more than one set of them. */
  label?: string;
  options: readonly Option<T>[];
  /** Leave out when a tap does something at once rather than choosing. */
  value?: T;
  onChange: (value: T) => void;
  /** Three to a row, for longer lists. Two on a very small phone. */
  threes?: boolean;
};

/** One choice out of a few, side by side. */
export function Chips<T extends string | number | null>({ label, options, value, onChange, threes }: ChipsProps<T>) {
  const colors = useColors();
  const narrow = useWindowDimensions().width < 345;
  return (
    <View style={styles.group}>
      {label ? <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text> : null}
      <View accessibilityRole={value === undefined ? undefined : 'radiogroup'} style={styles.row}>
        {options.map((option) => {
          const selected = value !== undefined && option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole={value === undefined ? 'button' : 'radio'}
              accessibilityState={value === undefined ? undefined : { selected, checked: selected }}
              accessibilityLabel={option.spoken ?? option.label}
              testID={option.testID}
              onPress={() => { onChange(option.value); void Haptics.selectionAsync().catch(() => undefined); }}
              style={({ pressed }) => [styles.chip, threes && (narrow ? styles.half : styles.third), {
                backgroundColor: selected ? colors.accent : colors.background,
                borderColor: selected ? colors.primary : colors.border,
                opacity: pressed ? 0.7 : 1,
              }]}
            >
              <Text numberOfLines={1} maxFontSizeMultiplier={1.2}
                style={[styles.chipText, { color: selected ? colors.accentForeground : colors.foreground }]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A single thing that is on or off. */
export function CheckRow({ label, checked, onChange, testID }: { label: string; checked: boolean; onChange: (checked: boolean) => void; testID?: string }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      testID={testID}
      onPress={() => { onChange(!checked); void Haptics.selectionAsync().catch(() => undefined); }}
      style={styles.check}
    >
      <View style={[styles.box, { borderColor: checked ? colors.primary : colors.mutedForeground, backgroundColor: checked ? colors.primary : 'transparent' }]}>
        {checked ? <Feather name="check" size={15} color={colors.primaryForeground} /> : null}
      </View>
      <Text style={[styles.checkText, { color: colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

/** The one line of help an option may have. */
export function Help({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <Text style={[styles.help, { color: colors.mutedForeground }]}>{children}</Text>;
}

/** Something that went wrong, said where it happened. Never an Alert: that could cover the ring screen. */
export function Problem({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const colors = useColors();
  return <Text accessibilityLiveRegion="polite" testID={testID} style={[styles.problem, { color: colors.destructive }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  label: { fontFamily: 'Inter_500Medium', fontSize: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { flexGrow: 1, minWidth: 52, minHeight: 44, borderWidth: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  third: { flexGrow: 0, flexShrink: 0, flexBasis: '31.6%', paddingHorizontal: 3 },
  half: { flexGrow: 0, flexShrink: 0, flexBasis: '48.5%' },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  checkText: { fontFamily: 'Inter_500Medium', fontSize: 15, flexShrink: 1 },
  help: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  problem: { fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 20 },
});

import { Feather } from '@expo/vector-icons';
import React, { Children, Fragment } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/useColors';

/** Related rows on one card, with a hairline between them. `plain`: the rows have no icon in front. */
export function RowGroup({ children, plain }: { children: React.ReactNode; plain?: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {Children.toArray(children).map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={[styles.divider, plain && styles.plain, { backgroundColor: colors.border }]} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

type Props = {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  /** Second line: what this is, or how it stands right now. */
  detail?: string;
  /** On the right: the current setting, in a word or two. */
  value?: string;
  open?: boolean;
  onPress: () => void;
  testID?: string;
  /** What opens underneath. Without it, the row leads to another screen. */
  children?: React.ReactNode;
};

/** One line for a whole feature. Its controls stay out of sight until the row is tapped. */
export function ExpandRow({ icon, title, detail, value, open = false, onPress, testID, children }: Props) {
  const colors = useColors();
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={children ? { expanded: open } : undefined}
        accessibilityLabel={[title, value ?? detail].filter(Boolean).join(', ')}
        testID={testID}
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={[styles.icon, { backgroundColor: colors.accent }]}>
          <Feather name={icon} size={18} color={colors.primary} />
        </View>
        <View style={[styles.copy, value ? styles.whole : null]}>
          <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>{title}</Text>
          {detail ? <Text numberOfLines={1} style={[styles.detail, { color: colors.mutedForeground }]}>{detail}</Text> : null}
        </View>
        {value ? <Text numberOfLines={1} style={[styles.value, { color: colors.mutedForeground }]}>{value}</Text> : null}
        <Feather name={children ? (open ? 'chevron-up' : 'chevron-down') : 'chevron-right'} size={20} color={colors.mutedForeground} />
      </Pressable>
      {children && open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 64 },
  plain: { marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: 14, paddingVertical: 11 },
  pressed: { opacity: 0.6 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1 },
  // Beside a setting, the title keeps its full width and the setting gives way.
  whole: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto' },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  value: { fontFamily: 'Inter_500Medium', fontSize: 14, flexShrink: 1, textAlign: 'right' },
  body: { paddingHorizontal: 14, paddingTop: 2, paddingBottom: 16, gap: 14 },
});

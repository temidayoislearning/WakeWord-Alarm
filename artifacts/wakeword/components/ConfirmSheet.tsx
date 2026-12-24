import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BigButton } from '@/components/Buttons';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';

type Props = {
  title: string;
  detail?: string;
  confirm: string;
  /** Without it, the sheet only tells the user something. */
  cancel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
  /** Tapping beside the sheet. Leaves everything as it was. */
  onDismiss: () => void;
};

/**
 * A question at the bottom of the screen. It is drawn inside the app, not as an Android dialog:
 * a dialog left open would sit on top of the ring screen and hide Stop.
 */
export function ConfirmSheet({ title, detail, confirm, cancel, danger, onConfirm, onCancel, onDismiss }: Props) {
  const colors = useColors();
  const insets = useScreenInsets();
  return (
    <View style={styles.fill} accessibilityViewIsModal testID="confirm-sheet">
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onDismiss} style={styles.shade} />
      <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 18 }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        {detail ? <Text style={[styles.detail, { color: colors.mutedForeground }]}>{detail}</Text> : null}
        <View style={styles.buttons}>
          <BigButton label={confirm} tone={danger ? 'danger' : 'main'} onPress={onConfirm} testID="confirm-yes" />
          {cancel ? <BigButton label={cancel} tone="quiet" onPress={onCancel ?? onDismiss} testID="confirm-no" /> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Above the editor (7), below the night clock (9) and the ring screen (10).
  fill: { ...StyleSheet.absoluteFill, zIndex: 8, justifyContent: 'flex-end' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(12, 8, 24, 0.55)' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingTop: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, marginTop: 6 },
  buttons: { gap: 10, marginTop: 20 },
});

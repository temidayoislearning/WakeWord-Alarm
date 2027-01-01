import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  label: string;
  holdingLabel?: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
  textColor: string;
  onComplete: () => void;
  /** How long the button must be held, in milliseconds. */
  holdMs?: number;
  testID?: string;
  accessibilityLabel: string;
};

/**
 * A button that only fires after being held, so a half-asleep tap can't stop the alarm.
 * A bar fills while held; letting go early resets it. Screen-reader users get a normal
 * "activate" action, because press-and-hold is hard with TalkBack or VoiceOver.
 */
export function HoldToStopButton({
  label, holdingLabel = 'Keep holding…', icon, color, textColor, onComplete, holdMs = 1500, testID, accessibilityLabel,
}: Props) {
  const progress = useRef(new Animated.Value(0)).current;
  const [holding, setHolding] = useState(false);
  const done = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (retry.current) clearTimeout(retry.current);
    progress.stopAnimation();
  }, [progress]);

  const complete = () => {
    if (done.current) return;
    done.current = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    onComplete();
    // The ring screen is normally gone by now. If stopping failed, never leave a dead button.
    retry.current = setTimeout(() => {
      done.current = false;
      setHolding(false);
      progress.setValue(0);
    }, 3000);
  };

  const start = () => {
    if (done.current) return;
    setHolding(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    Animated.timing(progress, { toValue: 1, duration: holdMs, easing: Easing.linear, useNativeDriver: false })
      .start(({ finished }) => { if (finished) complete(); });
  };

  const cancel = () => {
    if (done.current) return;
    setHolding(false);
    progress.stopAnimation();
    Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: false }).start();
  };

  const seconds = (holdMs / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={`Press and hold for ${seconds} seconds`}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === 'activate') complete(); }}
      testID={testID}
      onPressIn={start}
      onPressOut={cancel}
      style={[styles.button, { backgroundColor: color }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.fill,
          { backgroundColor: textColor, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
        ]}
      />
      <View style={styles.content} pointerEvents="none">
        <Feather name={icon} size={22} color={textColor} />
        <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3} style={[styles.text, { color: textColor }]}>{holding ? holdingLabel : label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: '100%', height: 68, borderRadius: 22, overflow: 'hidden', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0, opacity: 0.16 },
  content: { flexDirection: 'row', gap: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  text: { fontFamily: 'Inter_700Bold', fontSize: 20, flexShrink: 1 },
});

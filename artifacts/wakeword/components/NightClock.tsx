import { Feather } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { setNightScreen } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/**
 * Bedside night clock: black screen, large dim red time, next alarm underneath.
 *
 * Red on black is the least disruptive light at night. The colours are fixed rather than
 * themed for that reason. The screen stays awake while this is open; on Android the window is
 * also dimmed to near minimum (the phone's own brightness setting is not changed). The clock
 * drifts a few pixels every minute so an OLED screen doesn't burn in overnight.
 */

const LEVELS = [
  { name: 'Dim', time: '#7a2416', detail: '#4d170e', brightness: 0.02 },
  { name: 'Dimmer', time: '#4a150c', detail: '#2e0d07', brightness: 0.01 },
  { name: 'Brighter', time: '#b3402a', detail: '#6e2215', brightness: 0.08 },
] as const;

type Props = {
  /** e.g. "Alarm 6:30 AM · in 7 h 5 min", or null when no alarm is on. */
  nextAlarmLabel: string | null;
  onClose: () => void;
};

function timeParts(date: Date) {
  const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).formatToParts(date);
  const time = parts.filter((part) => part.type !== 'dayPeriod').map((part) => part.value).join('').trim();
  const period = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
  return { time, period };
}

export function NightClock({ nextAlarmLabel, onClose }: Props) {
  const { width } = useWindowDimensions();
  const [now, setNow] = useState(() => new Date());
  const [level, setLevel] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const hint = useRef(new Animated.Value(1)).current;
  const current = LEVELS[level];

  // Tick on the minute; drift the clock slightly each minute against burn-in.
  useEffect(() => {
    const timer = setInterval(() => {
      const next = new Date();
      setNow((previous) => {
        if (previous.getMinutes() !== next.getMinutes()) {
          setOffset({ x: Math.round((Math.random() - 0.5) * 24), y: Math.round((Math.random() - 0.5) * 40) });
        }
        return next;
      });
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Keep the screen on (and dim it on Android) while open; always restore on close.
  useEffect(() => {
    void setNightScreen(true, Platform.OS === 'android' ? current.brightness : null).catch(() => undefined);
  }, [current.brightness]);
  useEffect(() => () => { void setNightScreen(false).catch(() => undefined); }, []);

  // The help line fades away so only the clock is left glowing.
  useEffect(() => {
    hint.setValue(1);
    const fade = Animated.timing(hint, { toValue: 0, duration: 1500, delay: 5000, useNativeDriver: Platform.OS !== 'web' });
    fade.start();
    return () => fade.stop();
  }, [hint, level]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  const { time, period } = useMemo(() => timeParts(now), [now]);
  const fontSize = Math.min(150, Math.max(72, width * 0.27));

  return (
    <View style={styles.screen} testID="night-clock">
      <StatusBar hidden barStyle="light-content" />
      <Pressable
        style={styles.tapArea}
        onPress={() => setLevel((value) => (value + 1) % LEVELS.length)}
        accessibilityRole="button"
        accessibilityLabel={`Night clock, ${time} ${period}. ${nextAlarmLabel ?? 'No alarm set'}. Tap to change brightness, now ${current.name}.`}
        testID="night-clock-level"
      >
        <View style={{ transform: [{ translateX: offset.x }, { translateY: offset.y }], alignItems: 'center' }}>
          <View style={styles.timeRow}>
            <Text style={[styles.time, { color: current.time, fontSize, lineHeight: fontSize * 1.05 }]} adjustsFontSizeToFit numberOfLines={1}>
              {time}
            </Text>
            {period ? <Text style={[styles.period, { color: current.time, fontSize: fontSize * 0.22 }]}>{period}</Text> : null}
          </View>
          <View style={styles.alarmRow}>
            <Feather name={nextAlarmLabel ? 'bell' : 'bell-off'} size={16} color={current.detail} />
            <Text style={[styles.alarm, { color: current.detail }]}>{nextAlarmLabel ?? 'No alarm set'}</Text>
          </View>
        </View>
      </Pressable>

      <Animated.Text style={[styles.hint, { color: current.detail, opacity: hint }]} pointerEvents="none">
        {current.name} · tap to change brightness
      </Animated.Text>

      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close night clock"
        testID="night-clock-close"
        hitSlop={16}
        style={styles.close}
      >
        <Feather name="x" size={22} color={current.detail} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9, backgroundColor: '#000' },
  tapArea: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  timeRow: { flexDirection: 'row', alignItems: 'flex-end' },
  time: { fontFamily: 'Inter_400Regular', fontVariant: ['tabular-nums'], letterSpacing: -2 },
  period: { fontFamily: 'Inter_500Medium', marginLeft: 8, marginBottom: 18 },
  alarmRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  alarm: { fontFamily: 'Inter_500Medium', fontSize: 17 },
  hint: { position: 'absolute', bottom: 48, left: 0, right: 0, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 13 },
  close: { position: 'absolute', top: 48, right: 24, padding: 8 },
});

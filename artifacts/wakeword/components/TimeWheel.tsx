import { LinearGradient } from 'expo-linear-gradient';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/useColors';

const mod = (value: number, count: number) => ((value % count) + count) % count;
const hourText = (value: number) => String(value || 12);
const minuteText = (value: number) => String(value).padStart(2, '0');

type WheelProps = {
  /** 12 hours or 60 minutes. */
  count: number;
  /** Where the wheel stands when it first appears. After that the wheel is in charge. */
  start: number;
  rowHeight: number;
  text: (value: number) => string;
  /** Called for every number that passes the middle, with how many full turns were completed. */
  onStep: (value: number, turns: number) => void;
  label: string;
  testID: string;
  color: string;
};

/**
 * A number wheel that loops, like the one in the phone's own clock. The number in the middle is
 * always the chosen one, even while it is still spinning, so saving mid-spin can't surprise.
 */
const Wheel = memo(function Wheel({ count, start, rowHeight, text, onStep, label, testID, color }: WheelProps) {
  const loops = count > 30 ? 3 : 7;
  const firstOfMiddle = Math.floor(loops / 2) * count;
  const [initial] = useState({ row: firstOfMiddle + start, offset: { x: 0, y: (firstOfMiddle + start) * rowHeight } });
  const list = useRef<ScrollView>(null);
  const row = useRef(initial.row);
  const offset = useRef(initial.offset.y);
  /** False until the wheel stands at its first number: scrolling before that isn't the user's. */
  const live = useRef(false);
  const dragging = useRef(false);
  const resting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [spoken, setSpoken] = useState(text(start));

  useEffect(() => () => { if (resting.current) clearTimeout(resting.current); }, []);

  const goTo = (target: number, animated: boolean) => list.current?.scrollTo({ y: target * rowHeight, animated });
  const choose = (target: number) => { live.current = true; goTo(target, true); };

  /** Once still, line up exactly and return to the middle loop, so the numbers never run out. */
  const rest = () => {
    if (dragging.current) return;
    row.current = firstOfMiddle + mod(row.current, count);
    if (Math.abs(offset.current - row.current * rowHeight) > 0.5) goTo(row.current, false);
  };

  const restSoon = () => {
    if (resting.current) clearTimeout(resting.current);
    resting.current = setTimeout(rest, 180);
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    if (!live.current && Math.abs(y - initial.offset.y) > 1) return;
    live.current = true;
    offset.current = y;
    const next = Math.max(0, Math.min(loops * count - 1, Math.round(offset.current / rowHeight)));
    if (next !== row.current) {
      const turns = Math.floor(next / count) - Math.floor(row.current / count);
      row.current = next;
      setSpoken(text(mod(next, count)));
      onStep(mod(next, count), turns);
    }
    restSoon();
  };

  // Hundreds of numbers, drawn once. Nothing in here changes while the wheel turns.
  const numbers = useMemo(() => Array.from({ length: loops * count }, (_, index) => (
    <Text key={index} maxFontSizeMultiplier={1} style={[styles.number, { height: rowHeight, lineHeight: rowHeight, fontSize: rowHeight * 0.8, color }]}>
      {text(index % count)}
    </Text>
  )), [loops, count, rowHeight, text, color]);

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: spoken }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => choose(row.current + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}
      testID={testID}
      style={{ height: rowHeight * 3, width: rowHeight * 1.4 }}
    >
      <ScrollView
        ref={list}
        contentOffset={initial.offset}
        // Where the starting position isn't applied by itself (web), put it there once it can scroll.
        onContentSizeChange={() => { if (!live.current) goTo(initial.row, false); }}
        onScroll={onScroll}
        onScrollBeginDrag={() => { live.current = true; dragging.current = true; }}
        onScrollEndDrag={() => { dragging.current = false; restSoon(); }}
        scrollEventThrottle={16}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
      >
        {/* Tapping the number above or below brings it to the middle. */}
        <Pressable accessible={false} onPress={({ nativeEvent }) => choose(Math.floor((nativeEvent.locationY ?? (nativeEvent as unknown as MouseEvent).offsetY) / rowHeight) - 1)}>
          <View pointerEvents="none" style={{ paddingVertical: rowHeight }}>{numbers}</View>
        </Pressable>
      </ScrollView>
    </View>
  );
});

type Props = {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
  /** Smaller numbers, for short screens. */
  compact?: boolean;
  /** One line under the wheels, e.g. how long until it rings. */
  note?: string;
};

export function TimeWheel({ hour, minute, onChange, compact, note }: Props) {
  const colors = useColors();
  const rowHeight = compact ? 42 : 52;
  // The wheels report faster than the screen redraws, so the time is kept here, not read back.
  const time = useRef({ hour, minute });
  const report = useRef(onChange);
  report.current = onChange;
  const start = useRef({ hour: hour % 12, minute });

  const set = useCallback((next: { hour: number; minute: number }) => {
    time.current = next;
    report.current(next.hour, next.minute);
  }, []);
  // Passing 12 moves between morning and afternoon, as on the phone's own clock.
  const stepHour = useCallback((value: number, turns: number) => {
    const afternoon = (time.current.hour >= 12) !== (turns % 2 !== 0);
    set({ hour: value + (afternoon ? 12 : 0), minute: time.current.minute });
  }, [set]);
  const stepMinute = useCallback((value: number) => set({ hour: time.current.hour, minute: value }), [set]);

  const veil = `${colors.clockFace}99`;
  return (
    <View style={[styles.card, { backgroundColor: colors.clockFace }]}>
      <View style={styles.wheels}>
        <Wheel count={12} start={start.current.hour} rowHeight={rowHeight} text={hourText} onStep={stepHour} label="Hour" testID="wheel-hour" color={colors.clockText} />
        <Text maxFontSizeMultiplier={1} style={[styles.colon, { color: colors.clockText, fontSize: rowHeight * 0.7, lineHeight: rowHeight }]}>:</Text>
        <Wheel count={60} start={start.current.minute} rowHeight={rowHeight} text={minuteText} onStep={stepMinute} label="Minute" testID="wheel-minute" color={colors.clockText} />
        {/* The numbers above and below are veiled, so the chosen time stands out. */}
        <LinearGradient pointerEvents="none" colors={[colors.clockFace, veil]} style={[styles.fade, { top: 0, height: rowHeight }]} />
        <LinearGradient pointerEvents="none" colors={[veil, colors.clockFace]} style={[styles.fade, { bottom: 0, height: rowHeight }]} />
        <View style={styles.halves}>
          {([['AM', false], ['PM', true]] as const).map(([label, afternoon]) => {
            const selected = (hour >= 12) === afternoon;
            return (
              <Pressable
                key={label}
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected }}
                accessibilityLabel={afternoon ? 'Afternoon, PM' : 'Morning, AM'}
                testID={label.toLowerCase()}
                onPress={() => set({ hour: (time.current.hour % 12) + (afternoon ? 12 : 0), minute: time.current.minute })}
                style={[styles.half, { backgroundColor: selected ? colors.clockIconBg : 'transparent' }]}
              >
                <Text maxFontSizeMultiplier={1.2} style={[styles.halfText, { color: selected ? colors.clockText : colors.clockMuted }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {note ? <Text style={[styles.note, { color: colors.clockMuted }]}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, paddingVertical: 8, overflow: 'hidden' },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  number: { fontFamily: 'Inter_700Bold', textAlign: 'center', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  colon: { fontFamily: 'Inter_700Bold', textAlign: 'center' },
  fade: { position: 'absolute', left: 0, right: 0 },
  halves: { gap: 6, marginLeft: 14 },
  half: { minWidth: 58, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  halfText: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  note: { fontFamily: 'Inter_500Medium', fontSize: 14, textAlign: 'center', marginBottom: 8 },
});

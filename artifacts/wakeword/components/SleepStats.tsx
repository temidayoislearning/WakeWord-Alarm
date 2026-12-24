import { Feather } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '@/hooks/useColors';
import { clearHistory, computeStats, loadHistory, type History } from '@/lib/sleepLog';

/**
 * "Your mornings": wake-up stats from WakeWord's own history (rings, snoozes, stops, and when
 * the night clock or wind-down sounds started). It is not sleep tracking and says so.
 */

const CHART_HEIGHT = 120;

function clock(minutes: number | null) {
  if (minutes === null) return '—';
  const hour = Math.floor(minutes / 60), minute = minutes % 60;
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function duration(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** Short form for the table, so a value fits on one line: "7h 51m". */
function compact(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

const dayLabel = (date: Date) => date.toLocaleDateString([], { weekday: 'short' }).slice(0, 2);

export function SleepStats({ onClose }: { onClose: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [history, setHistory] = useState<History | null>(null);
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => { void loadHistory().then(setHistory); }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  const stats = useMemo(() => (history ? computeStats(history, windowDays) : null), [history, windowDays]);
  const maxUp = Math.max(10, ...(stats?.days.map((day) => day.getUpMinutes ?? 0) ?? [0]));
  const point = selected !== null && stats ? stats.days[selected] : null;

  const confirmClear = () => {
    const run = () => void clearHistory().then(() => loadHistory().then(setHistory));
    if (Platform.OS === 'web') { run(); return; }
    Alert.alert('Clear your morning history?', 'This deletes all recorded wake-ups on this phone. It can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: run },
    ]);
  };

  const tiles = stats ? [
    { label: 'Usual wake-up', value: clock(stats.usualWake), note: `${stats.mornings} morning${stats.mornings === 1 ? '' : 's'}` },
    { label: 'Snoozes', value: stats.snoozesPerMorning === null ? '—' : stats.snoozesPerMorning.toFixed(1), note: `per morning · ${stats.noSnoozeMornings} with none` },
    { label: 'Up in', value: duration(stats.medianGetUpMinutes), note: 'after the first ring (median)' },
    { label: 'Time in bed', value: duration(stats.averageInBedMinutes), note: stats.inBedNights ? `about, over ${stats.inBedNights} night${stats.inBedNights === 1 ? '' : 's'}` : 'needs night clock or wind-down' },
  ] : [];

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]} testID="sleep-stats">
      <View style={styles.header}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Back" testID="sleep-stats-close" hitSlop={12} style={styles.back}>
          <Feather name="arrow-left" size={22} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1} adjustsFontSizeToFit>Your mornings</Text>
        <View style={[styles.segment, { backgroundColor: colors.accent }]} accessibilityRole="radiogroup">
          {([7, 30] as const).map((value) => (
            <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: windowDays === value }} testID={`stats-${value}`}
              onPress={() => setWindowDays(value)}
              style={[styles.segmentItem, windowDays === value && { backgroundColor: colors.card }]}>
              <Text style={[styles.segmentText, { color: windowDays === value ? colors.foreground : colors.mutedForeground }]}>{value} days</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 32 }}>
        {!stats ? null : stats.mornings === 0 && stats.days.every((day) => day.getUpMinutes === null) ? (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]} testID="stats-empty">
            <Feather name="sunrise" size={28} color={colors.primary} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No mornings yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Your stats appear after your first alarm. Stop it from the ring screen and WakeWord notes when you got up and how often you snoozed.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.tiles}>
              {tiles.map((tile) => (
                <View key={tile.label} style={[styles.tile, { backgroundColor: colors.card, borderColor: colors.border }]} accessible accessibilityLabel={`${tile.label}: ${tile.value}, ${tile.note}`}>
                  <Text style={[styles.tileLabel, { color: colors.mutedForeground }]}>{tile.label}</Text>
                  <Text style={[styles.tileValue, { color: colors.foreground }]} adjustsFontSizeToFit numberOfLines={1}>{tile.value}</Text>
                  <Text style={[styles.tileNote, { color: colors.mutedForeground }]} numberOfLines={2}>{tile.note}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.chartCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.chartTitle, { color: colors.foreground }]}>Time to get up, last 14 days</Text>
              <Text style={[styles.chartReadout, { color: colors.mutedForeground }]} testID="stats-readout">
                {point
                  ? `${point.date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}: ${point.getUpMinutes === null ? 'no alarm' : `${duration(point.getUpMinutes)}, ${point.snoozes} snooze${point.snoozes === 1 ? '' : 's'}`}`
                  : 'Minutes from first ring to Stop. Tap a day for details.'}
              </Text>
              <View style={styles.plot}>
                <View style={[styles.gridLine, { top: 0, borderColor: colors.border }]} />
                <Text style={[styles.axisLabel, { top: -16, color: colors.mutedForeground }]}>{maxUp} min</Text>
                <View style={[styles.gridLine, { top: CHART_HEIGHT, borderColor: colors.border }]} />
                <View style={styles.bars}>
                  {stats.days.map((day, index) => {
                    const height = day.getUpMinutes === null ? 0 : Math.max(3, (day.getUpMinutes / maxUp) * CHART_HEIGHT);
                    const active = selected === index;
                    return (
                      <Pressable key={index} style={styles.barSlot} onPress={() => setSelected(active ? null : index)} testID={`stats-bar-${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${day.date.toDateString()}: ${day.getUpMinutes === null ? 'no alarm' : `${day.getUpMinutes} minutes to get up, ${day.snoozes} snoozes`}`}>
                        <View style={{ height: CHART_HEIGHT, justifyContent: 'flex-end', alignItems: 'center' }}>
                          {day.getUpMinutes === null
                            ? <View style={[styles.noData, { backgroundColor: colors.border }]} />
                            : <View style={[styles.bar, { height, backgroundColor: colors.primary, opacity: selected === null || active ? 1 : 0.45 }]} />}
                        </View>
                        <Text style={[styles.dayLabel, { color: active ? colors.foreground : colors.mutedForeground }]}>{dayLabel(day.date)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Recent mornings</Text>
            <View style={[styles.table, { backgroundColor: colors.card, borderColor: colors.border }]} testID="stats-table">
              <View style={[styles.row, { borderColor: colors.border }]}>
                {['Day', 'Up at', 'Snoozes', 'Up in', 'In bed'].map((head) => (
                  <Text key={head} style={[styles.cell, styles.headCell, head === 'Up at' || head === 'In bed' ? styles.wideCell : null, { color: colors.mutedForeground }]}>{head}</Text>
                ))}
              </View>
              {stats.recent.map((item) => {
                const stopped = new Date(item.stoppedAt as number);
                return (
                  <View key={item.firstRingAt} style={[styles.row, { borderColor: colors.border }]}>
                    <Text style={[styles.cell, { color: colors.foreground }]}>{stopped.toLocaleDateString([], { weekday: 'short', day: 'numeric' })}</Text>
                    <Text style={[styles.cell, styles.wideCell, { color: colors.foreground }]}>{clock(stopped.getHours() * 60 + stopped.getMinutes())}</Text>
                    <Text style={[styles.cell, { color: colors.foreground }]}>{item.snoozes}</Text>
                    <Text style={[styles.cell, { color: colors.foreground }]}>{compact(item.getUpMinutes)}</Text>
                    <Text style={[styles.cell, styles.wideCell, { color: colors.foreground }]}>{compact(item.inBedMinutes)}</Text>
                  </View>
                );
              })}
            </View>
          </>
        )}

        <Text style={[styles.note, { color: colors.mutedForeground }]}>
          Based on when your alarms rang, your snoozes, when you pressed Stop, and when you started the night clock or wind-down sounds. WakeWord doesn’t measure sleep. This history stays on this phone.
        </Text>
        <Pressable onPress={confirmClear} accessibilityRole="button" testID="stats-clear" style={styles.clear}>
          <Text style={[styles.clearText, { color: colors.mutedForeground }]}>Clear history</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 6 },
  back: { padding: 6 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 19, flex: 1 },
  segment: { flexDirection: 'row', borderRadius: 10, padding: 3 },
  segmentItem: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  segmentText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  empty: { borderWidth: 1, borderRadius: 18, padding: 22, alignItems: 'center', gap: 8 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48.4%', borderWidth: 1, borderRadius: 16, padding: 14 },
  tileLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  tileValue: { fontFamily: 'Inter_700Bold', fontSize: 24, marginTop: 4, fontVariant: ['tabular-nums'] },
  tileNote: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 2 },
  chartCard: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: 12 },
  chartTitle: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  chartReadout: { fontFamily: 'Inter_400Regular', fontSize: 12, marginTop: 4, marginBottom: 24, minHeight: 16 },
  plot: { position: 'relative', paddingLeft: 0 },
  gridLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth },
  axisLabel: { position: 'absolute', right: 0, fontFamily: 'Inter_400Regular', fontSize: 10 },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, alignItems: 'center', paddingTop: 8 },
  bar: { width: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  noData: { width: 10, height: 2, borderRadius: 1 },
  dayLabel: { fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 6 },
  sectionTitle: { fontFamily: 'Inter_700Bold', fontSize: 15, marginTop: 20, marginBottom: 8 },
  table: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10 },
  cell: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12, fontVariant: ['tabular-nums'] },
  wideCell: { flex: 1.35 },
  headCell: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  note: { fontFamily: 'Inter_400Regular', fontSize: 11, lineHeight: 16, marginTop: 18 },
  clear: { alignSelf: 'flex-start', paddingVertical: 10 },
  clearText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, textDecorationLine: 'underline' },
});

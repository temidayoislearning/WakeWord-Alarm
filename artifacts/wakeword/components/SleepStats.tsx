import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TextButton } from '@/components/Buttons';
import { Help } from '@/components/Choices';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { ExpandRow, RowGroup } from '@/components/ExpandRow';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';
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

const dayLabel = (date: Date) => date.toLocaleDateString([], { weekday: 'narrow' });

export function SleepStats() {
  const colors = useColors();
  const insets = useScreenInsets();
  const [open, setOpen] = useState<string | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [selected, setSelected] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => { void loadHistory().then(setHistory); }, []);

  const stats = useMemo(() => (history ? computeStats(history, windowDays) : null), [history, windowDays]);
  const maxUp = Math.max(10, ...(stats?.days.map((day) => day.getUpMinutes ?? 0) ?? [0]));
  const point = selected !== null && stats ? stats.days[selected] : null;

  const tiles = stats ? [
    { label: 'Usual wake-up', value: clock(stats.usualWake), note: `over ${stats.mornings} morning${stats.mornings === 1 ? '' : 's'}` },
    { label: 'Snoozes', value: stats.snoozesPerMorning === null ? '—' : stats.snoozesPerMorning.toFixed(1), note: 'per morning' },
    { label: 'Up in', value: duration(stats.medianGetUpMinutes), note: 'after the first ring' },
    { label: 'Time in bed', value: duration(stats.averageInBedMinutes), note: stats.inBedNights ? 'about, per night' : 'use the night clock' },
  ] : [];
  const empty = stats !== null && stats.mornings === 0 && stats.days.every((day) => day.getUpMinutes === null);
  const row = (id: string) => ({ testID: `stats-${id}-row`, open: open === id, onPress: () => setOpen(open === id ? null : id) });

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }, empty && styles.grow]} showsVerticalScrollIndicator={false} testID="sleep-stats">
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]} numberOfLines={1} adjustsFontSizeToFit>Mornings</Text>
          {empty ? null : (
            <View style={[styles.segment, { backgroundColor: colors.accent }]} accessibilityRole="radiogroup">
              {([7, 30] as const).map((value) => (
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: windowDays === value }} testID={`stats-${value}`} onPress={() => setWindowDays(value)}
                  style={[styles.segmentItem, windowDays === value && { backgroundColor: colors.card }]}>
                  <Text style={[styles.segmentText, { color: windowDays === value ? colors.foreground : colors.accentForeground }]}>{value} days</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {!stats ? null : empty ? (
          <View style={styles.empty} testID="stats-empty">
            <View style={[styles.emptyMark, { backgroundColor: colors.accent }]}><Ionicons name="sunny" size={44} color={colors.primary} /></View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No mornings yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>After your first alarm, you’ll see when you get up and how often you snooze.</Text>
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
              <Text style={[styles.chartTitle, { color: colors.foreground }]}>Minutes to get up</Text>
              <Text style={[styles.chartReadout, { color: colors.mutedForeground }]} testID="stats-readout">
                {point
                  ? `${point.date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}: ${point.getUpMinutes === null ? 'no alarm' : `${duration(point.getUpMinutes)}, ${point.snoozes} snooze${point.snoozes === 1 ? '' : 's'}`}`
                  : 'Tap a day to see it.'}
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

            <RowGroup>
              <ExpandRow icon="list" title="Recent mornings" {...row('recent')}>
                <View testID="stats-table">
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
              </ExpandRow>
              <ExpandRow icon="info" title="About these numbers" {...row('about')}>
                <Help>They come from your alarms, snoozes and stops, and from when you opened the night clock or started wind-down sounds. WakeWord doesn’t measure sleep. This history stays on this phone.</Help>
                <TextButton label="Clear history" icon="trash-2" onPress={() => setClearing(true)} testID="stats-clear" />
              </ExpandRow>
            </RowGroup>
          </>
        )}
      </ScrollView>
      {clearing ? (
        <ConfirmSheet danger title="Clear your morning history?" detail="This deletes all recorded wake-ups on this phone. It can’t be undone." confirm="Clear" cancel="Keep it"
          onConfirm={() => { setClearing(false); void clearHistory().then(loadHistory).then(setHistory); }} onDismiss={() => setClearing(false)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  grow: { flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -1, flex: 1 },
  segment: { flexDirection: 'row', borderRadius: 13, padding: 3 },
  segmentItem: { borderRadius: 11, paddingHorizontal: 12, minHeight: 38, justifyContent: 'center' },
  segmentText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 60 },
  emptyMark: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.5 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 16, textAlign: 'center', lineHeight: 23, maxWidth: 320 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  tile: { width: '48.4%', borderWidth: 1, borderRadius: 20, padding: 16 },
  tileLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  tileValue: { fontFamily: 'Inter_700Bold', fontSize: 25, marginTop: 4, letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  tileNote: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  chartCard: { borderWidth: 1, borderRadius: 20, padding: 16 },
  chartTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  chartReadout: { fontFamily: 'Inter_400Regular', fontSize: 14, marginTop: 4, marginBottom: 26, minHeight: 18 },
  plot: { position: 'relative', paddingLeft: 0 },
  gridLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth },
  axisLabel: { position: 'absolute', right: 0, fontFamily: 'Inter_400Regular', fontSize: 13 },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, alignItems: 'center', paddingTop: 8 },
  bar: { width: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  noData: { width: 10, height: 2, borderRadius: 1 },
  dayLabel: { fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 6 },
  row: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 11 },
  cell: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13, fontVariant: ['tabular-nums'] },
  wideCell: { flex: 1.35 },
  headCell: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});

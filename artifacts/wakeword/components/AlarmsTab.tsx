import { Feather, Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';

import { BigButton, IconButton, TextButton } from '@/components/Buttons';
import { SettingsPanel } from '@/components/SettingsPanel';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';
import { clockLabel, extrasOf, formatClock, formatCountdown, formatDays, period, timeGreeting, type WakeAlarm } from '@/lib/alarm';
import type { EarlyRing } from '@/lib/earlyRing';
import type { Nap } from '@/lib/nap';

export type NextAlarm = { alarm: WakeAlarm; part: WakeAlarm; minutes: number };

type Props = {
  alarms: WakeAlarm[];
  next: NextAlarm | undefined;
  earlyRings: EarlyRing[];
  nap: Nap | null;
  now: Date;
  onNew: () => void;
  onEdit: (alarm: WakeAlarm) => void;
  onToggle: (alarm: WakeAlarm, enabled: boolean) => void;
  onCancelNap: () => void;
};

/** Home: your alarms, and one button to add another. New features don't go here (see CLAUDE.md). */
export function AlarmsTab({ alarms, next, earlyRings, nap, now, onNew, onEdit, onToggle, onCancelNap }: Props) {
  const colors = useColors();
  const insets = useScreenInsets();
  const { height } = useWindowDimensions();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const empty = alarms.length === 0;
  const napEnd = nap ? new Date(nap.endsAt) : null;

  return (
    <View style={styles.fill} testID="alarms-tab">
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }, empty && styles.grow]} showsVerticalScrollIndicator={false}>
        <View style={styles.brand}>
          <View style={[styles.mark, { backgroundColor: colors.primary }]}>
            <Ionicons name="volume-high" size={17} color={colors.primaryForeground} />
          </View>
          <Text style={[styles.brandName, { color: colors.foreground }]}>wakeword</Text>
          <IconButton filled icon="settings" label={settingsOpen ? 'Close settings' : 'Settings'} onPress={() => setSettingsOpen(!settingsOpen)} testID="settings-button" />
        </View>
        {settingsOpen ? <SettingsPanel /> : null}

        <View style={styles.greeting}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{timeGreeting(now.getHours())}</Text>
          <Text style={[styles.date, { color: colors.mutedForeground }]}>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
        </View>

        {napEnd ? (
          <View style={[styles.nap, { backgroundColor: colors.accent }]} testID="nap-running">
            <Feather name="coffee" size={18} color={colors.primary} />
            <Text style={[styles.napText, { color: colors.accentForeground }]}>Nap until {clockLabel(napEnd.getHours(), napEnd.getMinutes())}</Text>
            <TextButton label="Cancel" onPress={onCancelNap} testID="nap-running-cancel" />
          </View>
        ) : null}

        {empty ? (
          <View style={styles.empty} testID="no-alarms">
            {height < 600 ? null : (
              <View style={[styles.emptyMark, { backgroundColor: colors.accent }]}>
                <Ionicons name="volume-high" size={44} color={colors.primary} />
              </View>
            )}
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Wake up to your own words</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Pick a time and type what you want to hear. WakeWord says it until you’re up.</Text>
          </View>
        ) : alarms
          .slice()
          .sort((first, second) => first.hour * 60 + first.minute - (second.hour * 60 + second.minute))
          .map((alarm) => (
            <AlarmCard key={alarm.id} alarm={alarm} next={next?.alarm.id === alarm.id ? next : undefined}
              early={earlyRings.find((ring) => ring.alarmId === alarm.id && ring.at > now.getTime())} onEdit={onEdit} onToggle={onToggle} />
          ))}
      </ScrollView>
      <View style={styles.footer}>
        <BigButton icon="plus" label={empty ? 'Set your first alarm' : 'New alarm'} onPress={onNew} testID="new-alarm" />
      </View>
    </View>
  );
}

type CardProps = {
  alarm: WakeAlarm;
  /** Set on the one alarm that rings next, which stands out. */
  next: NextAlarm | undefined;
  early: EarlyRing | undefined;
  onEdit: (alarm: WakeAlarm) => void;
  onToggle: (alarm: WakeAlarm, enabled: boolean) => void;
};

function AlarmCard({ alarm, next, early, onEdit, onToggle }: CardProps) {
  const colors = useColors();
  const ink = next ? colors.clockText : alarm.enabled ? colors.foreground : colors.mutedForeground;
  const soft = next ? colors.clockMuted : colors.mutedForeground;
  const time = clockLabel(alarm.hour, alarm.minute);
  const details = [formatDays(alarm.days), ...extrasOf(alarm, Platform.OS !== 'ios')].join(' · ');
  // On weekends a sleep-in can make the next ring later than the time on the card.
  const nextTime = next ? clockLabel(next.part.hour, next.part.minute) : time;
  const rings = next ? `Rings ${formatCountdown(next.minutes)}${nextTime === time ? '' : `, at ${nextTime}`}` : null;
  // Android draws the knob over a thinner track, so it has to stand out from the card too.
  const on = next ? colors.ringAccent : colors.primary;
  const switchColours = Platform.OS === 'ios'
    ? { trackColor: { false: colors.border, true: on } }
    : { trackColor: { false: `${colors.mutedForeground}55`, true: `${on}77` }, thumbColor: alarm.enabled ? on : colors.isDark ? colors.mutedForeground : colors.card };
  const earlyAt = early ? new Date(early.at) : null;
  const earlyNote = early && earlyAt ? `${early.reason === 'snow' ? 'Snow' : 'Rain'} expected: extra ring at ${clockLabel(earlyAt.getHours(), earlyAt.getMinutes())}` : null;

  return (
    <View style={[styles.card, { backgroundColor: next ? colors.clockFace : colors.card, borderColor: next ? colors.clockFace : colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[time, alarm.phrase, details, rings, earlyNote, alarm.enabled ? null : 'Off'].filter(Boolean).join('. ')}
        accessibilityHint="Opens this alarm"
        testID={next ? 'next-alarm' : `edit-alarm-${alarm.id}`}
        onPress={() => onEdit(alarm)}
        style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
      >
        {rings ? <Text style={[styles.rings, { color: colors.clockMuted }]}>{rings}</Text> : null}
        <Text style={[styles.time, { color: ink }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {formatClock(alarm.hour, alarm.minute)}<Text style={styles.period}> {period(alarm.hour)}</Text>
        </Text>
        <Text numberOfLines={1} style={[styles.phrase, { color: ink }]}>{alarm.phrase}</Text>
        <Text numberOfLines={2} style={[styles.details, { color: soft }]}>{details}</Text>
        {earlyNote ? <Text testID="early-planned" style={[styles.early, { color: next ? colors.clockText : colors.primary }]}>{earlyNote}</Text> : null}
      </Pressable>
      <Switch
        accessibilityLabel={`${time} alarm`}
        testID={`toggle-alarm-${alarm.id}`}
        value={alarm.enabled}
        onValueChange={(value) => onToggle(alarm, value)}
        {...switchColours}
        style={styles.switch}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  grow: { flexGrow: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  mark: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontFamily: 'Inter_700Bold', fontSize: 17, letterSpacing: -0.5, flex: 1 },
  greeting: { marginTop: 10, marginBottom: 8 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -1 },
  date: { fontFamily: 'Inter_400Regular', fontSize: 15, marginTop: 3 },
  nap: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 18, paddingLeft: 16, paddingRight: 8, minHeight: 54 },
  napText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 24 },
  emptyMark: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.5, textAlign: 'center' },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 320 },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 24 },
  cardMain: { flex: 1, paddingVertical: 16, paddingLeft: 20, paddingRight: 8 },
  pressed: { opacity: 0.7 },
  rings: { fontFamily: 'Inter_600SemiBold', fontSize: 14, marginBottom: 2 },
  time: { fontFamily: 'Inter_700Bold', fontSize: 40, letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  period: { fontFamily: 'Inter_600SemiBold', fontSize: 17, letterSpacing: 0 },
  phrase: { fontFamily: 'Inter_500Medium', fontSize: 16, marginTop: 2 },
  details: { fontFamily: 'Inter_400Regular', fontSize: 14, marginTop: 4 },
  early: { fontFamily: 'Inter_600SemiBold', fontSize: 14, marginTop: 6 },
  switch: { marginRight: 18 },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
});

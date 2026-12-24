import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BedtimeRoutineCard } from '@/components/BedtimeRoutineCard';
import { BigButton } from '@/components/Buttons';
import { Chips, Help } from '@/components/Choices';
import { ExpandRow, RowGroup } from '@/components/ExpandRow';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { WindDownCard } from '@/components/WindDownCard';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';
import { clockLabel } from '@/lib/alarm';
import { BEDTIME_OPTIONS } from '@/lib/bedtimeReminders';
import { NAP_OPTIONS, type Nap } from '@/lib/nap';

type Props = {
  /** e.g. "7:00 AM, in 8 h 30 min", or null when no alarm is on. */
  nextAlarmLabel: string | null;
  now: Date;
  nap: Nap | null;
  onStartNap: (minutes: number) => void;
  onCancelNap: () => void;
  bedtimeHours: number | null;
  bedtimeBlocked: boolean;
  nextReminder: Date | null;
  onBedtimeChange: (hours: number | null) => void;
  alarmRinging: boolean;
  onOpenNightClock: () => void;
};

function napLeft(nap: Nap, now: Date) {
  const left = nap.endsAt - now.getTime();
  if (left <= 0) return 'waking you now';
  return left < 60000 ? `${Math.ceil(left / 1000)} s left` : `${Math.round(left / 60000)} min left`;
}

function reminderDay(at: Date, now: Date) {
  if (at.toDateString() === now.toDateString()) return at.getHours() < 17 ? 'Today' : 'Tonight';
  if (at.toDateString() === new Date(now.getTime() + 86400000).toDateString()) return 'Tomorrow';
  return at.toLocaleDateString(undefined, { weekday: 'long' });
}

/** Everything for the evening, one line each. It stays alive behind the other tabs, so sounds keep playing. */
export function SleepTab({ nextAlarmLabel, now, nap, onStartNap, onCancelNap, bedtimeHours, bedtimeBlocked, nextReminder, onBedtimeChange, alarmRinging, onOpenNightClock }: Props) {
  const colors = useColors();
  const insets = useScreenInsets();
  const [open, setOpen] = useState<string | null>(null);
  const row = (id: string) => ({ testID: `sleep-${id}`, open: open === id, onPress: () => setOpen(open === id ? null : id) });
  const napEnd = nap ? new Date(nap.endsAt) : null;

  return (
    <KeyboardAwareScrollViewCompat bottomOffset={24} style={styles.fill} contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]} showsVerticalScrollIndicator={false}>
      <View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Sleep</Text>
        <Text style={[styles.next, { color: colors.mutedForeground }]}>{nextAlarmLabel ? `Next alarm ${nextAlarmLabel}` : 'No alarm set'}</Text>
      </View>

      <RowGroup>
        <ExpandRow icon="moon" title="Night clock" detail="A dim clock for your bedside" onPress={onOpenNightClock} testID="night-clock-button" />

        <ExpandRow icon="coffee" title="Nap" detail={nap && napEnd ? `Until ${clockLabel(napEnd.getHours(), napEnd.getMinutes())} · ${napLeft(nap, now)}` : 'Tap a length and rest'} {...row('nap')}>
          {nap ? <BigButton tone="quiet" label="Cancel nap" onPress={onCancelNap} testID="nap-cancel" /> : (
            <Chips threes onChange={onStartNap} options={NAP_OPTIONS.map((minutes) => ({ value: minutes as number, label: `${minutes} min`, spoken: `Nap for ${minutes} minutes`, testID: `nap-${minutes}` }))} />
          )}
        </ExpandRow>

        <WindDownCard alarmRinging={alarmRinging} {...row('sounds')} />
        <BedtimeRoutineCard onOpenNightClock={onOpenNightClock} {...row('routine')} />

        <ExpandRow icon="bell" title="Bedtime reminder"
          detail={bedtimeHours === null ? 'Off' : bedtimeBlocked ? 'Notifications are off' : nextReminder ? `${reminderDay(nextReminder, now)} at ${clockLabel(nextReminder.getHours(), nextReminder.getMinutes())}` : 'Starts with your next alarm'}
          {...row('reminder')}>
          <Chips label="Before my alarm" value={bedtimeHours} onChange={onBedtimeChange}
            options={([null, ...BEDTIME_OPTIONS] as (number | null)[]).map((value) => ({ value, label: value ? `${value} h` : 'Off', spoken: value ? `Remind me ${value} hours before my alarm` : 'No bedtime reminder', testID: `bedtime-${value ?? 'off'}` }))} />
          <Help>{bedtimeBlocked ? 'Allow notifications for WakeWord in your phone’s settings to get reminders.' : 'A quiet notification when it’s time for bed.'}</Help>
        </ExpandRow>
      </RowGroup>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 24, gap: 18 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -1 },
  next: { fontFamily: 'Inter_400Regular', fontSize: 15, marginTop: 3 },
});

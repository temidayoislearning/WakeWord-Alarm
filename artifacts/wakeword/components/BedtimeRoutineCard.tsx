import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useColors } from '@/hooks/useColors';
import { loadRoutine, MAX_ITEMS, MAX_LENGTH, nightKey, saveRoutine, type Routine } from '@/lib/routine';

type Props = {
  /** Shown once everything is ticked, to go straight to the night clock. */
  onOpenNightClock: () => void;
};

export function BedtimeRoutineCard({ onOpenNightClock }: Props) {
  const colors = useColors();
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => { void loadRoutine().then(setRoutine); }, []);

  const update = useCallback((next: Routine) => {
    setRoutine(next);
    void saveRoutine(next);
  }, []);

  if (!routine) return null;

  // If the card stayed open past noon, the ticks from last night no longer apply.
  const current = routine.night === nightKey() ? routine : { ...routine, night: nightKey(), done: [] };
  const doneCount = current.items.filter((item) => current.done.includes(item.id)).length;
  const total = current.items.length;
  const allDone = total > 0 && doneCount === total;

  const toggle = (id: string) => {
    const done = current.done.includes(id) ? current.done.filter((value) => value !== id) : [...current.done, id];
    update({ ...current, done });
    const finished = current.items.every((item) => done.includes(item.id));
    void (finished ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success) : Haptics.selectionAsync()).catch(() => undefined);
  };

  const add = () => {
    const text = draft.trim().slice(0, MAX_LENGTH);
    if (!text || current.items.length >= MAX_ITEMS) return;
    update({ ...current, items: [...current.items, { id: `step-${Date.now()}`, text }] });
    setDraft('');
  };

  const remove = (id: string) => update({ ...current, items: current.items.filter((item) => item.id !== id), done: current.done.filter((value) => value !== id) });

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]} testID="routine-card">
      <View style={styles.heading}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}>
          <Feather name="check-square" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>Bedtime routine</Text>
        <Text style={[styles.count, { color: colors.mutedForeground }]} testID="routine-count">{total ? `${doneCount} of ${total}` : ''}</Text>
        <Pressable onPress={() => { setEditing(!editing); setDraft(''); }} accessibilityRole="button" accessibilityLabel={editing ? 'Done editing routine' : 'Edit routine'} testID="routine-edit" hitSlop={10}>
          <Text style={[styles.editLink, { color: colors.primary }]}>{editing ? 'Done' : 'Edit'}</Text>
        </Pressable>
      </View>

      {total > 0 ? (
        <View style={[styles.progressTrack, { backgroundColor: colors.accent }]} accessible={false}>
          <View style={[styles.progressFill, { width: `${(doneCount / total) * 100}%`, backgroundColor: colors.primary }]} />
        </View>
      ) : null}

      {current.items.map((item) => {
        const checked = current.done.includes(item.id);
        return (
          <View key={item.id} style={styles.itemRow}>
            <Pressable
              style={styles.item}
              disabled={editing}
              onPress={() => toggle(item.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled: editing }}
              accessibilityLabel={item.text}
              testID={`routine-item-${item.id}`}
            >
              <View style={[styles.box, { borderColor: checked ? colors.primary : colors.border, backgroundColor: checked ? colors.primary : 'transparent' }]}>
                {checked ? <Feather name="check" size={14} color={colors.primaryForeground} /> : null}
              </View>
              <Text style={[styles.itemText, { color: checked ? colors.mutedForeground : colors.foreground, textDecorationLine: checked && !editing ? 'line-through' : 'none' }]}>
                {item.text}
              </Text>
            </Pressable>
            {editing ? (
              <Pressable onPress={() => remove(item.id)} accessibilityRole="button" accessibilityLabel={`Remove ${item.text}`} testID={`routine-remove-${item.id}`} hitSlop={10} style={styles.remove}>
                <Feather name="x" size={16} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        );
      })}

      {editing ? (
        current.items.length < MAX_ITEMS ? (
          <View style={styles.addRow}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={add}
              placeholder="Add a step, e.g. Read 10 pages"
              placeholderTextColor={colors.mutedForeground}
              maxLength={MAX_LENGTH}
              returnKeyType="done"
              testID="routine-input"
              style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]}
            />
            <Pressable onPress={add} disabled={!draft.trim()} accessibilityRole="button" accessibilityLabel="Add step" testID="routine-add"
              style={[styles.addButton, { backgroundColor: colors.primary, opacity: draft.trim() ? 1 : 0.5 }]}>
              <Feather name="plus" size={18} color={colors.primaryForeground} />
            </Pressable>
          </View>
        ) : (
          <Text style={[styles.help, { color: colors.mutedForeground }]}>Up to {MAX_ITEMS} steps keeps it quick.</Text>
        )
      ) : total === 0 ? (
        <Text style={[styles.help, { color: colors.mutedForeground }]}>Tap Edit to add the steps you do before bed.</Text>
      ) : allDone ? (
        <Pressable onPress={onOpenNightClock} accessibilityRole="button" testID="routine-night-clock"
          style={({ pressed }) => [styles.doneButton, { backgroundColor: colors.accent, borderColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}>
          <Feather name="moon" size={16} color={colors.primary} />
          <Text style={[styles.doneText, { color: colors.primary }]}>All done. Open the night clock</Text>
        </Pressable>
      ) : (
        <Text style={[styles.help, { color: colors.mutedForeground }]}>Ticks clear each evening, ready for the next night.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 15, marginTop: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  icon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 15, flex: 1 },
  count: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  editLink: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: 6, borderRadius: 3 },
  itemRow: { flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontFamily: 'Inter_500Medium', fontSize: 14, flexShrink: 1 },
  remove: { padding: 6 },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontFamily: 'Inter_400Regular', fontSize: 14 },
  addButton: { width: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  help: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 6, marginLeft: 2 },
  doneButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingVertical: 11, marginTop: 8 },
  doneText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
});

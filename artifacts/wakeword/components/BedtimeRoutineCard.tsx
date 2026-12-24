import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BigButton, IconButton, TextButton } from '@/components/Buttons';
import { Help } from '@/components/Choices';
import { ExpandRow } from '@/components/ExpandRow';
import { useColors } from '@/hooks/useColors';
import { loadRoutine, MAX_ITEMS, MAX_LENGTH, nightKey, saveRoutine, type Routine } from '@/lib/routine';

type Props = {
  /** Shown once everything is ticked, to go straight to the night clock. */
  onOpenNightClock: () => void;
  open: boolean;
  onPress: () => void;
  testID: string;
};

export function BedtimeRoutineCard({ onOpenNightClock, open, onPress, testID }: Props) {
  const colors = useColors();
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => { void loadRoutine().then(setRoutine); }, []);

  const update = useCallback((next: Routine) => {
    setRoutine(next);
    void saveRoutine(next);
  }, []);

  if (!routine) return <ExpandRow icon="check-square" title="Bedtime routine" onPress={onPress} testID={testID} />;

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
    <ExpandRow icon="check-square" title="Bedtime routine" detail={!total ? 'Add your own steps' : allDone ? 'All done' : doneCount ? `${doneCount} of ${total} done` : `${total} small ${total === 1 ? 'step' : 'steps'}`} open={open} onPress={onPress} testID={testID}>
      <View>
        {current.items.map((item) => {
          const checked = current.done.includes(item.id);
          return (
            <View key={item.id} style={styles.itemRow}>
              <Pressable style={styles.item} disabled={editing} onPress={() => toggle(item.id)} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: editing }} accessibilityLabel={item.text} testID={`routine-item-${item.id}`}>
                <View style={[styles.box, { borderColor: checked ? colors.primary : colors.mutedForeground, backgroundColor: checked ? colors.primary : 'transparent' }]}>
                  {checked ? <Feather name="check" size={15} color={colors.primaryForeground} /> : null}
                </View>
                <Text style={[styles.itemText, { color: checked ? colors.mutedForeground : colors.foreground, textDecorationLine: checked && !editing ? 'line-through' : 'none' }]}>{item.text}</Text>
              </Pressable>
              {editing ? <IconButton icon="x" label={`Remove ${item.text}`} onPress={() => remove(item.id)} testID={`routine-remove-${item.id}`} /> : null}
            </View>
          );
        })}
      </View>

      {editing ? (
        current.items.length < MAX_ITEMS ? (
          <View style={styles.addRow}>
            <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={add} placeholder="Add a step" placeholderTextColor={colors.mutedForeground} accessibilityLabel="New step" maxLength={MAX_LENGTH} returnKeyType="done" testID="routine-input"
              style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]} />
            <Pressable onPress={add} disabled={!draft.trim()} accessibilityRole="button" accessibilityLabel="Add step" testID="routine-add"
              style={[styles.addButton, { backgroundColor: colors.primary, opacity: draft.trim() ? 1 : 0.5 }]}>
              <Feather name="plus" size={20} color={colors.primaryForeground} />
            </Pressable>
          </View>
        ) : <Help>Up to {MAX_ITEMS} steps keeps it quick.</Help>
      ) : allDone ? <BigButton tone="quiet" icon="moon" label="Open the night clock" onPress={onOpenNightClock} testID="routine-night-clock" /> : null}

      <TextButton label={editing ? 'Done editing' : 'Edit steps'} onPress={() => { setEditing(!editing); setDraft(''); }} testID="routine-edit" />
    </ExpandRow>
  );
}

const styles = StyleSheet.create({
  itemRow: { flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 46 },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontFamily: 'Inter_500Medium', fontSize: 15, flexShrink: 1 },
  addRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, minHeight: 48, fontFamily: 'Inter_400Regular', fontSize: 16 },
  addButton: { width: 48, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});

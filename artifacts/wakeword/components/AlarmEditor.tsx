import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { BigButton, IconButton, TextButton } from '@/components/Buttons';
import { Chips, Help, Problem } from '@/components/Choices';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { ExpandRow, RowGroup } from '@/components/ExpandRow';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { MoreOptions } from '@/components/MoreOptions';
import { TimeWheel } from '@/components/TimeWheel';
import { useVoiceSummary, VoiceModePicker } from '@/components/VoiceModePicker';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';
import { useVoicePreview } from '@/hooks/useVoicePreview';
import {
  extrasOf, formatCountdown, minutesUntil, PHRASE_IDEAS, PHRASE_LIMIT, REPEAT_DAYS, repeatChoice, WEEKDAYS,
  type AlarmDraft, type RepeatChoice, type WakeAlarm,
} from '@/lib/alarm';
import { naturalVoiceOf, prepareNaturalVoice } from '@/lib/naturalVoices';
import { schedulingParts } from '@/lib/sleepIn';
import { VOICE_LICENCE } from '@/lib/voiceLicence';
import type { City } from '@/lib/weather';

type Props = {
  /** The saved alarm being changed, or null for a new one. */
  alarm: WakeAlarm | null;
  initial: AlarmDraft;
  now: Date;
  saving: boolean;
  /** True while the ring screen is on top. Back must not close what's underneath it. */
  covered: boolean;
  city: City | null;
  onCityChange: (city: City) => void;
  onSave: (draft: AlarmDraft) => void;
  onTest: (draft: AlarmDraft) => Promise<void>;
  onDelete: (alarm: WakeAlarm) => void;
  onClose: () => void;
};

type Page = 'main' | 'voice' | 'more' | 'licence';
const PAGE_TITLES = { voice: 'Voice', more: 'More options', licence: 'Voice licence' };

/**
 * One alarm, on its own screen: when, what it says, which days. Voice and extras are a tap away.
 * This is a plain view and not a Modal, because a Modal would cover the ring screen.
 */
export function AlarmEditor({ alarm, initial, now, saving, covered, city, onCityChange, onSave, onTest, onDelete, onClose }: Props) {
  const colors = useColors();
  const insets = useScreenInsets();
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState(initial);
  const [page, setPage] = useState<Page>('main');
  const [pickingDays, setPickingDays] = useState(repeatChoice(initial.days) === 'custom');
  const [asking, setAsking] = useState<'save' | 'delete' | null>(null);
  const [wordsMissing, setWordsMissing] = useState(false);
  const [testing, setTesting] = useState(false);
  const { listen, preparing, problem } = useVoicePreview();
  const wordsInput = useRef<TextInput>(null);
  const scroll = useRef<ScrollView>(null);
  const repeatTop = useRef(0);
  const change = useCallback((next: Partial<AlarmDraft>) => setDraft((current) => ({ ...current, ...next })), []);
  const setTime = useCallback((hour: number, minute: number) => change({ hour, minute }), [change]);

  const changed = JSON.stringify(draft) !== JSON.stringify(initial);

  /** An alarm needs something to say, whether it is being saved or tested. */
  const withWords = (then: (draft: AlarmDraft) => void) => {
    setAsking(null);
    if (!draft.phrase.trim()) {
      setWordsMissing(true);
      wordsInput.current?.focus();
      return;
    }
    Keyboard.dismiss();
    then(draft);
  };
  const save = () => withWords(onSave);
  const test = () => withWords((ready) => {
    setTesting(true);
    void onTest(ready).finally(() => setTesting(false));
  });

  // Speak the words while they are still being edited, so the voice is ready to hear and to save.
  useEffect(() => {
    if (naturalVoiceOf(draft) === null) return;
    const timer = setTimeout(() => void prepareNaturalVoice(draft), 900);
    return () => clearTimeout(timer);
  }, [draft.phrase, draft.naturalVoice, draft.recordingUri]);

  // Leaving with changes asks first: someone who set a time and went back may think it's saved.
  const back = () => {
    Keyboard.dismiss();
    if (asking) setAsking(null);
    else if (page === 'licence') setPage('voice');
    else if (page !== 'main') setPage('main');
    else if (changed) setAsking('save');
    else onClose();
  };

  useEffect(() => {
    if (covered) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [covered, asking, page, changed]);

  const chooseRepeat = (choice: RepeatChoice) => {
    setPickingDays(choice === 'custom');
    if (choice !== 'custom') change({ days: [...REPEAT_DAYS[choice]] });
    // On a small phone the circles would open below the edge of the screen.
    else setTimeout(() => scroll.current?.scrollTo({ y: repeatTop.current - 12, animated: true }), 60);
  };

  const toggleDay = (day: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    change({ days: draft.days.includes(day) ? draft.days.filter((item) => item !== day) : [...draft.days, day].sort() });
  };

  const ringsIn = schedulingParts({ ...draft, id: '' }).map((part) => minutesUntil(part, now)).filter((minutes): minutes is number => minutes !== null);
  const ideaIndex = PHRASE_IDEAS.indexOf(draft.phrase);
  const voice = useVoiceSummary(draft);
  const extras = extrasOf(draft, Platform.OS !== 'ios').join(', ');

  if (page !== 'main') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]} testID={`${page}-page`}>
        <View style={styles.header}>
          <IconButton icon="arrow-left" label="Back" onPress={back} testID="page-back" />
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{PAGE_TITLES[page]}</Text>
        </View>
        <KeyboardAwareScrollViewCompat key={page} bottomOffset={24} contentContainerStyle={styles.content} style={styles.scroll} showsVerticalScrollIndicator={false}>
          {page === 'voice' ? <VoiceModePicker draft={draft} onChange={change} onOpenLicence={() => setPage('licence')} />
            : page === 'more' ? <MoreOptions draft={draft} onChange={change} city={city} onCityChange={onCityChange} />
            : <Text selectable style={[styles.licence, { color: colors.foreground }]}>{VOICE_LICENCE}</Text>}
        </KeyboardAwareScrollViewCompat>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
          <BigButton label="Done" onPress={back} testID="page-done" />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]} testID="alarm-editor">
      <View style={styles.header}>
        <IconButton icon="x" label="Close" onPress={back} testID="editor-close" />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{alarm ? 'Edit alarm' : 'New alarm'}</Text>
        {alarm ? <IconButton icon="trash-2" label="Delete alarm" onPress={() => { Keyboard.dismiss(); setAsking('delete'); }} testID="delete-alarm" /> : null}
      </View>

      <View style={styles.wheel}>
        <TimeWheel hour={draft.hour} minute={draft.minute} onChange={setTime} compact={height - insets.top - insets.bottom < 700}
          note={ringsIn.length ? `Rings ${formatCountdown(Math.min(...ringsIn))}` : undefined} />
      </View>

      <KeyboardAwareScrollViewCompat ref={scroll} bottomOffset={24} contentContainerStyle={styles.content} style={styles.scroll} showsVerticalScrollIndicator={false}>
        <View>
          <Text style={[styles.label, { color: colors.foreground }]}>Wake me by saying</Text>
          <TextInput
            ref={wordsInput}
            accessibilityLabel="Wake me by saying"
            testID="phrase-input"
            value={draft.phrase}
            onChangeText={(value) => { setWordsMissing(false); change({ phrase: value.slice(0, PHRASE_LIMIT) }); }}
            placeholder="Type any words you like"
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="done"
            maxLength={PHRASE_LIMIT}
            style={[styles.input, { backgroundColor: colors.card, borderColor: wordsMissing ? colors.destructive : colors.border, color: colors.foreground }]}
          />
          {wordsMissing ? <View style={styles.problem}><Problem testID="words-missing">Add a few words for your alarm to say.</Problem></View> : null}
          <View style={styles.wordActions}>
            {draft.recordingUri ? <Help>Your own recording plays instead.</Help> : draft.phrase.trim() ? (
              <TextButton icon="play" label={preparing ? 'Making the voice…' : 'Listen'} testID="phrase-listen" onPress={() => void listen(draft)} />
            ) : null}
            {ideaIndex >= 0 || !draft.phrase ? (
              <TextButton icon="refresh-cw" label="Another idea" testID="phrase-idea"
                onPress={() => { setWordsMissing(false); change({ phrase: PHRASE_IDEAS[(ideaIndex + 1) % PHRASE_IDEAS.length] }); }} />
            ) : null}
          </View>
          {problem ? <Problem>{problem}</Problem> : null}
        </View>

        <View style={styles.section} onLayout={(event) => { repeatTop.current = event.nativeEvent.layout.y; }}>
          <Text style={[styles.label, { color: colors.foreground }]}>Repeat</Text>
          <Chips
            value={pickingDays ? 'custom' : repeatChoice(draft.days)}
            onChange={chooseRepeat}
            options={[
              { value: 'once', label: 'Once', testID: 'once' },
              { value: 'weekdays', label: 'Weekdays', testID: 'weekdays' },
              { value: 'every-day', label: 'Every day', testID: 'every-day' },
              { value: 'custom', label: 'Pick days', testID: 'pick-days' },
            ]}
          />
          {pickingDays ? (
            <>
              <View style={styles.days}>
                {WEEKDAYS.map(({ letter, name, day }) => {
                  const selected = draft.days.includes(day);
                  return (
                    <Pressable key={name} accessibilityLabel={name} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} testID={`day-${day}`} onPress={() => toggleDay(day)} hitSlop={3}
                      style={[styles.day, { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border }]}>
                      <Text maxFontSizeMultiplier={1.2} style={[styles.dayText, { color: selected ? colors.primaryForeground : colors.foreground }]}>{letter}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {draft.days.length === 0 ? <Help>No days picked, so it rings once.</Help> : null}
            </>
          ) : null}
        </View>

        <RowGroup>
          <ExpandRow icon="volume-2" title="Voice" value={voice} onPress={() => { Keyboard.dismiss(); setPage('voice'); }} testID="voice-row" />
          <ExpandRow icon="sliders" title="More options" detail={extras ? extras[0].toUpperCase() + extras.slice(1) : 'Snooze, gentle wake, weather'} onPress={() => { Keyboard.dismiss(); setPage('more'); }} testID="more-row" />
          <ExpandRow icon="bell" title="Test this alarm" detail={testing ? 'Getting the voice ready…' : 'Hear it exactly as it will ring'} onPress={test} testID="test-alarm" />
        </RowGroup>
      </KeyboardAwareScrollViewCompat>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <BigButton label={alarm ? 'Save' : 'Set alarm'} busy={saving} onPress={save} testID="set-alarm" />
      </View>

      {asking === 'save' ? (
        <ConfirmSheet title={alarm ? 'Save your changes?' : 'Set this alarm?'} detail={alarm ? undefined : 'It won’t ring unless you set it.'}
          confirm={alarm ? 'Save' : 'Set alarm'} cancel="Don’t save" onConfirm={save} onCancel={onClose} onDismiss={() => setAsking(null)} />
      ) : null}
      {asking === 'delete' && alarm ? (
        <ConfirmSheet danger title="Delete this alarm?" detail={`“${alarm.phrase}” will no longer ring.`}
          confirm="Delete" cancel="Keep it" onConfirm={() => { setAsking(null); onDelete(alarm); }} onDismiss={() => setAsking(null)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Above the tabs, below the night clock (9) and the ring screen (10).
  screen: { ...StyleSheet.absoluteFill, zIndex: 7 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 58, paddingHorizontal: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 20, letterSpacing: -0.4, flex: 1 },
  wheel: { paddingHorizontal: 20, width: '100%', maxWidth: 560, alignSelf: 'center' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 20, gap: 20, width: '100%', maxWidth: 560, alignSelf: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 54, fontFamily: 'Inter_500Medium', fontSize: 17, marginTop: 10 },
  problem: { marginTop: 8 },
  licence: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 },
  wordActions: { flexDirection: 'row', alignItems: 'center', gap: 18, minHeight: 44, marginTop: 2 },
  section: { gap: 12 },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  day: { flex: 1, maxWidth: 46, aspectRatio: 1, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
});

import { Feather } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/useColors';
import { recordBedtime } from '@/lib/sleepLog';
import {
  loadWindDownChoice,
  saveWindDownChoice,
  WIND_DOWN_SOUNDS,
  WIND_DOWN_TIMERS,
  windDownVolume,
  type WindDownSoundId,
} from '@/lib/windDown';

type Props = {
  /** True while an alarm or nap is ringing: the sounds stop so the alarm is heard. */
  alarmRinging: boolean;
};

type Session = { player: AudioPlayer; startedAt: number; endsAt: number };

function clockLabel(time: number) {
  return new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function WindDownCard({ alarmRinging }: Props) {
  const colors = useColors();
  const [sound, setSound] = useState<WindDownSoundId>('rain');
  const [minutes, setMinutes] = useState(30);
  const [playing, setPlaying] = useState<{ endsAt: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const sessionRef = useRef<Session | null>(null);

  useEffect(() => {
    void loadWindDownChoice().then((choice) => { setSound(choice.sound); setMinutes(choice.minutes); });
  }, []);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = null;
    setPlaying(null);
    if (!session) return;
    try {
      session.player.setActiveForLockScreen(false);
    } catch {}
    try {
      session.player.pause();
      session.player.remove();
    } catch {}
    void setAudioModeAsync({ shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' }).catch(() => undefined);
  }, []);

  const start = useCallback(async (soundId: WindDownSoundId, length: number) => {
    stop();
    const item = WIND_DOWN_SOUNDS.find((entry) => entry.id === soundId) ?? WIND_DOWN_SOUNDS[0];
    // Keep playing with the screen locked. Android also needs the media notification below,
    // otherwise background playback stops after about three minutes.
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => undefined);
    const player = createAudioPlayer(item.source);
    player.loop = true;
    player.volume = 0;
    const startedAt = Date.now();
    const endsAt = startedAt + length * 60 * 1000;
    sessionRef.current = { player, startedAt, endsAt };
    player.play();
    if (Platform.OS !== 'web') {
      try {
        player.setActiveForLockScreen(true, { title: item.name, artist: 'WakeWord wind-down' });
      } catch {}
    }
    setPlaying({ endsAt });
    void recordBedtime();
    void Haptics.selectionAsync().catch(() => undefined);
  }, [stop]);

  // Fade in, then fade out over the last minute and stop at the end of the timer.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const session = sessionRef.current;
      if (!session) return;
      const current = Date.now();
      setNow(current);
      if (current >= session.endsAt) { stop(); return; }
      session.player.volume = windDownVolume(session.startedAt, session.endsAt, current);
    }, 500);
    return () => clearInterval(timer);
  }, [playing, stop]);

  useEffect(() => { if (alarmRinging) stop(); }, [alarmRinging, stop]);
  useEffect(() => () => stop(), [stop]);

  const choose = (next: { sound?: WindDownSoundId; minutes?: number }) => {
    const choice = { sound: next.sound ?? sound, minutes: next.minutes ?? minutes };
    setSound(choice.sound);
    setMinutes(choice.minutes);
    void saveWindDownChoice(choice);
    // Changing the sound or timer while playing restarts it with the new choice.
    if (sessionRef.current) void start(choice.sound, choice.minutes);
    else void Haptics.selectionAsync().catch(() => undefined);
  };

  const remaining = playing ? Math.max(0, playing.endsAt - now) : 0;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]} testID="wind-down-card">
      <View style={styles.heading}>
        <View style={[styles.icon, { backgroundColor: colors.accent }]}>
          <Feather name="headphones" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>Wind-down sounds</Text>
        <Text style={[styles.status, { color: colors.mutedForeground }]}>
          {playing ? `${Math.ceil(remaining / 60000)} min left` : `${minutes} min timer`}
        </Text>
      </View>

      <View style={styles.row} accessibilityRole="radiogroup">
        {WIND_DOWN_SOUNDS.map((item) => {
          const selected = sound === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={item.name}
              testID={`wind-down-${item.id}`}
              onPress={() => choose({ sound: item.id })}
              style={[styles.choice, styles.soundChoice, { backgroundColor: selected ? colors.accent : colors.card, borderColor: selected ? colors.primary : colors.border }]}
            >
              <Feather name={item.icon} size={16} color={selected ? colors.primary : colors.mutedForeground} />
              <Text style={[styles.choiceText, { color: colors.foreground }]}>{item.name}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.row} accessibilityRole="radiogroup">
        {WIND_DOWN_TIMERS.map((value) => {
          const selected = minutes === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`Stop after ${value} minutes`}
              testID={`wind-down-timer-${value}`}
              onPress={() => choose({ minutes: value })}
              style={[styles.choice, { backgroundColor: selected ? colors.accent : colors.card, borderColor: selected ? colors.primary : colors.border }]}
            >
              <Text style={[styles.choiceText, { color: colors.foreground }]}>{value} min</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Stop wind-down sound' : 'Play wind-down sound'}
        testID="wind-down-play"
        onPress={() => (playing ? stop() : void start(sound, minutes))}
        style={({ pressed }) => [styles.play, { backgroundColor: playing ? colors.card : colors.primary, borderColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
      >
        <Feather name={playing ? 'square' : 'play'} size={16} color={playing ? colors.primary : colors.primaryForeground} />
        <Text style={[styles.playText, { color: playing ? colors.primary : colors.primaryForeground }]}>
          {playing ? `Stop · fades out by ${clockLabel(playing.endsAt)}` : 'Play'}
        </Text>
      </Pressable>
      <Text style={[styles.help, { color: colors.mutedForeground }]}>
        Plays offline with the screen locked and fades out over the last minute. Your alarms still ring on time.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 15, marginTop: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  icon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 15, flex: 1 },
  status: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  row: { flexDirection: 'row', gap: 7, marginBottom: 9 },
  choice: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 9, paddingVertical: 8 },
  soundChoice: { paddingVertical: 10, gap: 4 },
  choiceText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  play: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, borderWidth: 1, paddingVertical: 12, marginTop: 3 },
  playText: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  help: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 8, marginLeft: 2 },
});

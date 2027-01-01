import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { BigButton } from '@/components/Buttons';
import { Chips, Help } from '@/components/Choices';
import { ExpandRow } from '@/components/ExpandRow';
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
  open: boolean;
  onPress: () => void;
  testID: string;
};

type Session = { player: AudioPlayer; startedAt: number; endsAt: number };

function clockLabel(time: number) {
  return new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** The sound belongs to this component, not to the controls inside the row, so it plays on with the row closed. */
export function WindDownCard({ alarmRinging, open, onPress, testID }: Props) {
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

  const chosen = WIND_DOWN_SOUNDS.find((item) => item.id === sound) ?? WIND_DOWN_SOUNDS[0];

  return (
    <ExpandRow icon="headphones" title="Wind-down sounds" detail={playing ? `${chosen.name} · ${Math.ceil(remaining / 60000)} min left` : 'Rain, waves, a campfire and more'} open={open} onPress={onPress} testID={testID}>
      <Chips threes value={sound} onChange={(value) => choose({ sound: value })}
        options={WIND_DOWN_SOUNDS.map((item) => ({ value: item.id, label: item.name, testID: `wind-down-${item.id}` }))} />
      <Chips label="Stop after" value={minutes} onChange={(value) => choose({ minutes: value })}
        options={WIND_DOWN_TIMERS.map((value) => ({ value: value as number, label: `${value} min`, spoken: `Stop after ${value} minutes`, testID: `wind-down-timer-${value}` }))} />
      <BigButton tone={playing ? 'quiet' : 'main'} icon={playing ? 'square' : 'play'} label={playing ? 'Stop' : 'Play'} onPress={() => (playing ? stop() : void start(sound, minutes))} testID="wind-down-play" />
      <Help>{playing ? `Fades out by ${clockLabel(playing.endsAt)}. You can lock your phone.` : 'Plays with your phone locked, then fades out. Your alarms still ring.'}</Help>
      {chosen.by ? <Help>A real recording by {chosen.by}, shared on Freesound.</Help> : null}
    </ExpandRow>
  );
}

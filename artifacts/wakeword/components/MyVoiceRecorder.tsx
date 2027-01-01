import { AudioModule, RecordingPresets, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BigButton, IconButton, TextButton } from '@/components/Buttons';
import { Help, Problem } from '@/components/Choices';

type Props = {
  value?: string;
  onChange: (uri?: string) => void;
};

/** Record a few words to be the alarm, instead of a phone voice. */
export function MyVoiceRecorder({ value, onChange }: Props) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, directory: 'document' });
  const { isRecording, durationMillis } = useAudioRecorderState(recorder);
  const player = useAudioPlayer(value ?? null);
  const [blocked, setBlocked] = useState(false);

  const startRecording = async () => {
    let permission = await AudioModule.getRecordingPermissionsAsync();
    if (!permission.granted) permission = await AudioModule.requestRecordingPermissionsAsync();
    setBlocked(!permission.granted);
    if (!permission.granted) return;
    await recorder.prepareToRecordAsync();
    recorder.record();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  };

  const stopRecording = async () => {
    await recorder.stop();
    if (recorder.uri) onChange(recorder.uri);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  };

  const play = () => {
    void player.seekTo(0);
    player.play();
  };

  return (
    <>
      <BigButton
        tone={isRecording ? 'danger' : 'quiet'}
        icon={isRecording ? 'square' : 'mic'}
        label={isRecording ? `Stop recording · ${Math.floor(durationMillis / 1000)} s` : value ? 'Record again' : 'Record'}
        onPress={() => void (isRecording ? stopRecording() : startRecording())}
        testID="record-my-voice"
      />
      {blocked ? <Problem>Allow the microphone for WakeWord in your phone’s settings to record.</Problem> : null}
      {value && !isRecording ? (
        <View style={styles.saved}>
          <TextButton icon="play" label="Play recording" onPress={play} testID="preview-my-voice" />
          <IconButton icon="trash-2" label="Remove recording" onPress={() => onChange(undefined)} testID="remove-my-voice" />
        </View>
      ) : null}
      <Help>{value ? 'Your recording plays instead of the phone’s voice.' : 'Your recording will play instead of the phone’s voice.'}</Help>
    </>
  );
}

const styles = StyleSheet.create({
  saved: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});

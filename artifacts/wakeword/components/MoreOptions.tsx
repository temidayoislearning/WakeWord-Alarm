import React, { useState } from 'react';
import { Platform } from 'react-native';

import { CheckRow, Chips, Help } from '@/components/Choices';
import { ExpandRow, RowGroup } from '@/components/ExpandRow';
import { WeatherOption } from '@/components/WeatherOption';
import { clockLabel, RAMP_OPTIONS, rampLabel, SNOOZE_OPTIONS, type AlarmDraft } from '@/lib/alarm';
import { naturalVoiceOf } from '@/lib/naturalVoices';
import { isEnglish } from '@/lib/previewVoice';
import { formatSleepIn, hasWeekend, SLEEP_IN_OPTIONS } from '@/lib/sleepIn';
import { GLOW_OPTIONS } from '@/lib/sunriseGlow';
import type { City } from '@/lib/weather';

type Props = {
  draft: AlarmDraft;
  onChange: (next: Partial<AlarmDraft>) => void;
  city: City | null;
  onCityChange: (city: City) => void;
};

/** Everything an alarm can do beyond ringing: one line each, and one open at a time. */
export function MoreOptions({ draft, onChange, city, onCityChange }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const row = (id: string) => ({ testID: `option-${id}`, open: open === id, onPress: () => setOpen(open === id ? null : id) });

  const { snoozeMinutes = 5, glowMinutes = 0, glowSound = false, rampSeconds = 0, sayWeather = false, earlyMinutes = 0, sleepInMinutes = 0 } = draft;
  const surfMinutes = Math.min(glowMinutes / 2, 10);
  const weekend = (draft.hour * 60 + draft.minute + sleepInMinutes) % 1440;

  return (
    <RowGroup>
      <ExpandRow icon="clock" title="Snooze" value={`${snoozeMinutes} min`} {...row('snooze')}>
        <Chips value={snoozeMinutes} onChange={(value) => onChange({ snoozeMinutes: value })}
          options={SNOOZE_OPTIONS.map((value) => ({ value, label: `${value} min`, spoken: `Snooze for ${value} minutes`, testID: `snooze-${value}` }))} />
      </ExpandRow>

      {/* The iPhone's own alarm sound can't be faded in or preceded by a silent glow. */}
      {Platform.OS !== 'ios' ? (
        <ExpandRow icon="sunrise" title="Wake gently" value={glowMinutes ? `${glowMinutes} min` : rampSeconds ? 'Fades in' : 'Off'} {...row('gentle')}>
          <Chips label="Brighten the screen first" value={glowMinutes}
            // Turning this on also eases the alarm in, so nothing jumps to full volume.
            onChange={(value) => onChange({ glowMinutes: value, ...(value > 0 && glowMinutes === 0 && rampSeconds === 0 ? { rampSeconds: 60 } : {}) })}
            options={GLOW_OPTIONS.map((value) => ({ value: value as number, label: value ? `${value} min` : 'Off', spoken: value ? `Brighten the screen for ${value} minutes before the alarm` : 'Don’t brighten the screen first', testID: `glow-${value}` }))} />
          {glowMinutes > 0 ? (
            <>
              <CheckRow label={`Soft surf sound for the last ${surfMinutes} min`} checked={glowSound} onChange={(checked) => onChange({ glowSound: checked })} testID="glow-sound" />
              <Help>Leave the phone face up where you can see it. Your alarm still rings at its set time.</Help>
            </>
          ) : null}
          <Chips label="Fade the alarm in" value={rampSeconds} onChange={(value) => onChange({ rampSeconds: value })}
            options={RAMP_OPTIONS.map((value) => ({ value, label: rampLabel(value), spoken: value ? `Reach full volume after ${rampLabel(value)}` : 'Full volume straight away', testID: `ramp-${value}` }))} />
          {rampSeconds > 0 ? <Help>Starts quiet and reaches your full alarm volume after {rampLabel(rampSeconds)}.</Help> : null}
        </ExpandRow>
      ) : null}

      <ExpandRow icon="cloud-rain" title="Weather" value={sayWeather || earlyMinutes ? (city ? 'On' : 'Choose a city') : 'Off'} {...row('weather')}>
        <WeatherOption
          enabled={sayWeather}
          onChange={(value) => onChange({ sayWeather: value })}
          early={earlyMinutes}
          onEarlyChange={(value) => onChange({ earlyMinutes: value })}
          city={city}
          onCityChange={onCityChange}
          silentReason={draft.recordingUri
            ? 'It isn’t spoken when you use your own recording.'
            : isEnglish(draft.voiceLanguage) ? null : 'It’s only spoken with English voices.'}
          byPhoneVoice={naturalVoiceOf(draft) !== null}
        />
      </ExpandRow>

      {hasWeekend(draft.days) ? (
        <ExpandRow icon="coffee" title="Weekend sleep-in" value={sleepInMinutes ? formatSleepIn(sleepInMinutes) : 'Off'} {...row('weekend')}>
          <Chips value={sleepInMinutes} onChange={(value) => onChange({ sleepInMinutes: value })}
            options={[0, ...SLEEP_IN_OPTIONS].map((value) => ({ value, label: value ? formatSleepIn(value) : 'Off', spoken: value ? `Ring ${formatSleepIn(value).slice(1)} later on weekends` : 'Same time on weekends', testID: `sleep-in-${value}` }))} />
          {sleepInMinutes ? <Help>Saturday and Sunday at {clockLabel(Math.floor(weekend / 60), weekend % 60)}.</Help> : null}
        </ExpandRow>
      ) : null}
    </RowGroup>
  );
}

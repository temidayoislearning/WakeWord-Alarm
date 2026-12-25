import { requireNativeModule } from 'expo';

export type NativeAlarmInput = {
  id: string;
  hour: number;
  minute: number;
  phrase: string;
  days: number[];
  voiceMode?: string;
  recordingUri?: string;
  voiceId?: string;
  /** BCP-47 tag of the chosen voice, e.g. fr-FR. Lets the alarm keep the language if that voice disappears. */
  voiceLanguage?: string;
  /** Minutes until a snoozed alarm rings again: 5, 10 or 15. Defaults to 5. */
  snoozeMinutes?: number;
  rampSeconds?: number;
  glowMinutes?: number;
  glowSound?: boolean;
  sayWeather?: boolean;
  /** Android: the natural voice whose clip to play, if makeNaturalVoice has made it. */
  naturalVoice?: number | null;
};

export type DeviceVoice = {
  id: string;
  language: string;
  requiresNetwork?: boolean;
  quality?: number;
  languageName?: string;
  nativeLanguageName?: string;
  regionName?: string;
};

export type NativeAlarmResult = {
  available: boolean;
  scheduled: boolean;
  permissionGranted: boolean;
  platform: string;
  reason?: string;
};

/** What the phone is sounding right now, whatever the saved alarm list says. */
export type RingingAlarm = { id: string; phrase: string };

type WakeWordAlarmsNative = {
  scheduleAlarm(alarm: NativeAlarmInput): Promise<NativeAlarmResult>;
  cancelAlarm(id: string): Promise<void>;
  startAlarmAudio?(alarm: NativeAlarmInput): Promise<boolean>;
  syncAlarmAudioSettings?(alarm: NativeAlarmInput): Promise<void>;
  getAccentVoices?(): Promise<DeviceVoice[]>;
  snoozeAlarm(id: string, phrase: string, minutes?: number | null): Promise<boolean>;
  stopRinging(id: string): Promise<void>;
  getRingingAlarm?(): Promise<RingingAlarm | null>;
  restoreAlarms?(): Promise<void>;
  requestAlarmPermission(): Promise<boolean>;
  openAlarmSettings(): Promise<void>;
  getDismissedOneTimeAlarms?(): Promise<string[]>;
  acknowledgeDismissedOneTimeAlarms?(ids: string[]): Promise<void>;
  setRingOverLockScreen?(on: boolean): Promise<void>;
  setWeatherLocation?(latitude: number | null, longitude: number | null): Promise<void>;
  setNavigationBar?(darkScreen: boolean, hidden: boolean): Promise<void>;
  setNightScreen?(on: boolean, brightness: number | null): Promise<void>;
  makeNaturalVoice?(phrase: string, spoken: string, voice: number): Promise<string | null>;
  keepNaturalVoices?(wanted: { phrase: string; voice: number }[]): Promise<void>;
};

let nativeModule: WakeWordAlarmsNative | null | undefined;

function getNativeModule() {
  if (nativeModule !== undefined) return nativeModule;
  try {
    nativeModule = requireNativeModule<WakeWordAlarmsNative>('WakeWordAlarms');
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

export async function scheduleNativeAlarm(alarm: NativeAlarmInput): Promise<NativeAlarmResult> {
  const module = getNativeModule();
  if (!module) {
    return {
      available: false,
      scheduled: false,
      permissionGranted: false,
      platform: 'unavailable',
      reason: 'Native alarm support requires an installed native app build.',
    };
  }
  return module.scheduleAlarm(alarm);
}

export async function cancelNativeAlarm(id: string) {
  const module = getNativeModule();
  if (module) await module.cancelAlarm(id);
}

export async function snoozeNativeAlarm(id: string, phrase: string, minutes = 5) {
  const module = getNativeModule();
  return module ? module.snoozeAlarm(id, phrase, minutes) : false;
}

/** Android: hand the saved alarms back to the phone, which forgets them after a force stop. */
export async function restoreNativeAlarms(): Promise<void> {
  const module = getNativeModule();
  if (module?.restoreAlarms) await module.restoreAlarms();
}

/** Android only; null when nothing is sounding. */
export async function getRingingAlarm(): Promise<RingingAlarm | null> {
  const module = getNativeModule();
  return module?.getRingingAlarm ? module.getRingingAlarm() : null;
}

export async function stopNativeRinging(id: string) {
  const module = getNativeModule();
  if (module) await module.stopRinging(id);
}

export async function requestNativeAlarmPermission() {
  const module = getNativeModule();
  return module ? module.requestAlarmPermission() : false;
}

export async function openNativeAlarmSettings() {
  const module = getNativeModule();
  if (module) await module.openAlarmSettings();
}

export async function getDismissedOneTimeAlarms() {
  const module = getNativeModule();
  return module?.getDismissedOneTimeAlarms ? module.getDismissedOneTimeAlarms() : [];
}

export async function acknowledgeDismissedOneTimeAlarms(ids: string[]) {
  const module = getNativeModule();
  if (module?.acknowledgeDismissedOneTimeAlarms) await module.acknowledgeDismissedOneTimeAlarms(ids);
}

/** Android: show the ring screen above the lock screen while it is up; off again afterwards. */
export async function setRingOverLockScreen(on: boolean): Promise<void> {
  const module = getNativeModule();
  if (module?.setRingOverLockScreen) await module.setRingOverLockScreen(on);
}

/** Android: buttons that suit a dark or a light screen, on no strip of their own; or none at all. */
export async function setNavigationBar(darkScreen: boolean, hidden = false): Promise<void> {
  const module = getNativeModule();
  if (module?.setNavigationBar) await module.setNavigationBar(darkScreen, hidden);
}

/** Night clock: keep the screen awake and, on Android, dim this window (0.01–1; null = normal). */
export async function setNightScreen(on: boolean, brightness: number | null = null): Promise<void> {
  const module = getNativeModule();
  if (module?.setNightScreen) await module.setNightScreen(on, brightness);
}

/** Android: the coordinates the alarm uses to fetch its weather sentence. */
export async function setWeatherLocation(latitude: number | null, longitude: number | null): Promise<void> {
  const module = getNativeModule();
  if (module?.setWeatherLocation) await module.setWeatherLocation(latitude, longitude);
}

/** Android: speaks `spoken` into a file, once, and returns where it is. Null if this phone can't. */
export async function makeNaturalVoice(phrase: string, spoken: string, voice: number): Promise<string | null> {
  const module = getNativeModule();
  return module?.makeNaturalVoice ? module.makeNaturalVoice(phrase, spoken, voice) : null;
}

/** Android: deletes clips that none of these alarms use. */
export async function keepNaturalVoices(wanted: { phrase: string; voice: number }[]): Promise<void> {
  const module = getNativeModule();
  if (module?.keepNaturalVoices) await module.keepNaturalVoices(wanted);
}

export async function startNativeAlarmAudio(alarm: NativeAlarmInput): Promise<boolean> {
  const module = getNativeModule();
  return module?.startAlarmAudio ? module.startAlarmAudio(alarm) : false;
}

export async function syncNativeAlarmAudioSettings(alarm: NativeAlarmInput): Promise<void> {
  const module = getNativeModule();
  if (module?.syncAlarmAudioSettings) await module.syncAlarmAudioSettings(alarm);
}

export async function getAccentVoices(): Promise<DeviceVoice[]> {
  const module = getNativeModule();
  return module?.getAccentVoices ? module.getAccentVoices() : [];
}


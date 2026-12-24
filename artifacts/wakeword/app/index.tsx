import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { useAudioPlayer } from 'expo-audio';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  AppStateStatus,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useColors, useThemeSettings } from '@/hooks/useColors';
import { Appearance, THEMES, ThemeId } from '@/constants/colors';
import { MyVoiceRecorder } from '@/components/MyVoiceRecorder';
import { VoiceModePicker } from '@/components/VoiceModePicker';
import { HoldToStopButton } from '@/components/HoldToStopButton';
import { VoiceModeId, getVoiceMode, speakWithVoiceMode } from '@/lib/voiceModes';
import { SLEEP_IN_OPTIONS, baseAlarmId, formatSleepIn, hasWeekend, partForId, schedulingParts } from '@/lib/sleepIn';
import { GLOW_OPTIONS } from '@/lib/sunriseGlow';
import { NightClock } from '@/components/NightClock';
import { WindDownCard } from '@/components/WindDownCard';
import { BedtimeRoutineCard } from '@/components/BedtimeRoutineCard';
import { SleepStats } from '@/components/SleepStats';
import { WeatherOption } from '@/components/WeatherOption';
import { earlyId, isEarlyId, nextRing, refreshEarlyRings, withoutEarly, type EarlyRing } from '@/lib/earlyRing';
import { fetchWeatherLine, loadCity, saveCity, syncCity, type City } from '@/lib/weather';
import { recordBedtime, recordRing, recordSnooze, recordStop } from '@/lib/sleepLog';
import { loadNap, NAP_ID, NAP_OPTIONS, NAP_PHRASE, saveNap, type Nap } from '@/lib/nap';
import { BEDTIME_OPTIONS, nextBedtime, rescheduleBedtimeReminders } from '@/lib/bedtimeReminders';
import { cancelWakeAlarmNative, cancelWakeAlarmNotifications, scheduleWakeAlarm } from '@/lib/alarmNotifications';
import { acknowledgeDismissedOneTimeAlarms, cancelNativeAlarm, getDismissedOneTimeAlarms, getRingingAlarm, openNativeAlarmSettings, restoreNativeAlarms, setRingOverLockScreen, snoozeNativeAlarm, startNativeAlarmAudio, stopNativeRinging, syncNativeAlarmAudioSettings, type RingingAlarm } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

type WakeAlarm = {
  id: string;
  hour: number;
  minute: number;
  phrase: string;
  voiceMode: VoiceModeId;
  recordingUri?: string;
  voiceId?: string;
  voiceLanguage?: string;
  days: number[];
  /** 5, 10 or 15. Older saved alarms have none and use 5. */
  snoozeMinutes?: number;
  /** Seconds to fade from quiet to full volume; 0 or missing = full volume at once. */
  rampSeconds?: number;
  /** Minutes of silent sunrise glow before the alarm (Android); 0 or missing = off. */
  glowMinutes?: number;
  /** Gradual wake: soft surf fades in during the last part of the glow (Android). */
  glowSound?: boolean;
  /** Add today's weather to the wake-up. */
  sayWeather?: boolean;
  /** Extra ring this many minutes early when rain or snow is expected (Android); 0 or missing = off. */
  earlyMinutes?: number;
  /** Ring this many minutes later on Saturday and Sunday. 0 or missing = off. */
  sleepInMinutes?: number;
  enabled: boolean;
  notificationIds: string[];
};

const STORAGE_KEY = 'wakeword.alarms.v1';
const WEEKDAYS = [
  { short: 'M', name: 'Monday', day: 0 },
  { short: 'T', name: 'Tuesday', day: 1 },
  { short: 'W', name: 'Wednesday', day: 2 },
  { short: 'T', name: 'Thursday', day: 3 },
  { short: 'F', name: 'Friday', day: 4 },
  { short: 'S', name: 'Saturday', day: 5 },
  { short: 'S', name: 'Sunday', day: 6 },
];

const DEFAULT_VOICE: VoiceModeId = 'focused';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatClock(hour: number, minute: number) {
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${String(minute).padStart(2, '0')}`;
}

function timeGreeting(hour: number) {
  if (hour < 5) return 'Up late?';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Minutes until this alarm next rings, or null if it never will. Days are Monday-first (0 = Monday). */
function minutesUntil(alarm: { hour: number; minute: number; days: number[] }, now: Date) {
  const today = (now.getDay() + 6) % 7;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const at = alarm.hour * 60 + alarm.minute;
  for (let offset = 0; offset <= 7; offset++) {
    if (alarm.days.length && !alarm.days.includes((today + offset) % 7)) continue;
    const diff = offset * 1440 + at - nowMinutes;
    if (diff > 0) return diff;
  }
  return null;
}

function formatCountdown(minutes: number) {
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `in ${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return hours ? `in ${hours} h ${minutes % 60} min` : `in ${minutes} min`;
}

const RAMP_OPTIONS = [0, 30, 60, 120];
function rampLabel(seconds: number) {
  if (seconds <= 0) return 'Off';
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`;
}

const PHRASE_IDEAS = ['Good morning! Time to get up', 'Gym time, let’s go', 'Your 9 AM class starts soon', 'Take your medicine'];

function formatDays(days: number[]) {
  if (days.length === 0) return 'One time';
  if (days.length === 7) return 'Every day';
  if (days.length === 5 && [0, 1, 2, 3, 4].every((day) => days.includes(day))) {
    return 'Weekdays';
  }
  if (days.length === 2 && days.includes(5) && days.includes(6)) {
    return 'Weekends';
  }
  return WEEKDAYS.filter(({ day }) => days.includes(day))
    .map(({ short }) => short)
    .join(' · ');
}

/** The phone's "Remove animations" (Android) or "Reduce Motion" (iOS) setting. */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (current) setReduce(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { current = false; subscription.remove(); };
  }, []);
  return reduce;
}

function PulseMark({ color, iconColor }: { color: string; iconColor: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1300,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, reduceMotion]);

  return (
    <View style={styles.pulseWrap}>
      <Animated.View
        style={[
          styles.pulseHalo,
          {
            borderColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.7] }) }],
          },
        ]}
      />
      <View style={[styles.pulseCore, { backgroundColor: color }]}>
        <Ionicons name="volume-high" size={30} color={iconColor} />
      </View>
    </View>
  );
}

export default function WakeWordHome() {
  const colors = useColors();
  const { themeId, appearance, setThemeId, setAppearance } = useThemeSettings();
  const [themeOpen, setThemeOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const formYRef = useRef(0);
  const insets = useSafeAreaInsets();
  const [alarms, setAlarms] = useState<WakeAlarm[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(new Date());
  const [nightClockOpen, setNightClockOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [nap, setNap] = useState<Nap | null>(null);
  const napRef = useRef<Nap | null>(null);
  const napRungRef = useRef(false);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [hour12, setHour12] = useState(7);
  const [minute, setMinute] = useState(0);
  const [isPM, setIsPM] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [voiceMode, setVoiceMode] = useState<VoiceModeId>(DEFAULT_VOICE);
  const [voiceId, setVoiceId] = useState<string | undefined>();
  const [voiceLanguage, setVoiceLanguage] = useState<string | undefined>();
  const [recordingUri, setRecordingUri] = useState<string | undefined>();
  const [recordingExpanded, setRecordingExpanded] = useState(false);
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [snoozeMinutes, setSnoozeMinutes] = useState(5);
  const [rampSeconds, setRampSeconds] = useState(0);
  const [glowMinutes, setGlowMinutes] = useState(0);
  const [glowSound, setGlowSound] = useState(true);
  const [sayWeather, setSayWeather] = useState(false);
  const [earlyMinutes, setEarlyMinutes] = useState(0);
  const [cityLoaded, setCityLoaded] = useState(false);
  const [earlyRings, setEarlyRings] = useState<EarlyRing[]>([]);
  const earlyRingsRef = useRef<EarlyRing[]>([]);
  const [city, setCity] = useState<City | null>(null);
  const [ringWeather, setRingWeather] = useState<string | null>(null);
  const [sleepInMinutes, setSleepInMinutes] = useState(0);
  const [bedtimeHours, setBedtimeHours] = useState<number | null>(null);
  const [bedtimeBlocked, setBedtimeBlocked] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // isTest marks a "Test ring": it plays like the real alarm but never changes saved alarms.
  const [ringingAlarm, setRingingAlarm] = useState<(WakeAlarm & { isTest?: boolean }) | null>(null);
  // Android: the ring screen may show over the lock screen only while it is up.
  // Only send "off" after an "on": on a cold start from the alarm the native side has already
  // switched this on, and the first, not-yet-ringing render must not undo it.
  const isRinging = ringingAlarm !== null;
  const overLockRequestedRef = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'android' || isRinging === overLockRequestedRef.current) return;
    overLockRequestedRef.current = isRinging;
    void setRingOverLockScreen(isRinging).catch(() => undefined);
  }, [isRinging]);
  useEffect(() => {
    void loadNap().then((stored) => {
      napRef.current = stored;
      setNap(stored);
      napRungRef.current = stored !== null && stored.endsAt <= Date.now();
    });
  }, []);
  // In-app fallback (and the web preview): ring the nap at its end time while WakeWord is open.
  useEffect(() => {
    if (!nap || napRungRef.current || ringingRef.current || now.getTime() < nap.endsAt) return;
    napRungRef.current = true;
    startRinging(napRingAlarm(nap));
  }, [now, nap]);

  useEffect(() => {
    void loadCity().then((stored) => { if (stored) { setCity(stored); void syncCity(stored); } setCityLoaded(true); });
  }, []);
  // Extra early rings: re-checked whenever alarms or the city change and each time the app is
  // opened (which reloads the alarms). This never changes the normal alarms.
  useEffect(() => {
    if (!loaded || !cityLoaded) return;
    let current = true;
    void refreshEarlyRings(alarms, city).then((rings) => {
      if (!current) return;
      earlyRingsRef.current = rings;
      setEarlyRings(rings);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [alarms, city, loaded, cityLoaded]);
  // Weather on the ring screen: best effort, never delays or blocks the alarm.
  const ringWantsWeather = ringingAlarm?.sayWeather === true;
  useEffect(() => {
    setRingWeather(null);
    if (!ringWantsWeather || !city) return;
    let current = true;
    void fetchWeatherLine(city).then((line) => { if (current) setRingWeather(line); }).catch(() => undefined);
    return () => { current = false; };
  }, [ringWantsWeather, city]);

  // An alarm ringing ends the night: close the night clock so it doesn't come back after Stop.
  useEffect(() => {
    if (isRinging) setNightClockOpen(false);
  }, [isRinging]);
  const [nativeVoiceActive, setNativeVoiceActive] = useState(false);
  const startingAlarmRef = useRef<string | null>(null);
  const audioPlayer = useAudioPlayer(null);

  const alarmsRef = useRef(alarms);
  const ringingRef = useRef(ringingAlarm);
  const speechLoopRef = useRef<() => void>(() => undefined);
  const speechTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snoozeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snoozeNotificationRef = useRef<string | null>(null);
  /** When each ring last began, so the in-app clock never repeats one Android already started. */
  const ringStartedRef = useRef<Record<string, number>>({});
  /** The ring just stopped or snoozed: ignore it while Android finishes going quiet. */
  const ringEndedRef = useRef<{ id: string; at: number } | null>(null);
  /** When the current check with the phone began; 0 when none is running. */
  const checkingPhoneRef = useRef(0);

  alarmsRef.current = alarms;
  ringingRef.current = ringingAlarm;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadAlarms = useCallback(async () => {
    setLoadError(false);
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed)) throw new Error('Saved alarm data is invalid.');
      const valid = parsed.filter(
        (item): item is WakeAlarm =>
          !!item &&
          typeof item.id === 'string' &&
          Number.isInteger(item.hour) &&
          Number.isInteger(item.minute) &&
          typeof item.phrase === 'string' &&
          Array.isArray(item.days) &&
          Array.isArray(item.notificationIds),
      );
      // A one-time alarm (AlarmKit on iOS, the native receiver on Android) may have fired while the app was closed.
      // Persist first so a failed write does not lose the native dismissal.
      const dismissed = Platform.OS === 'ios' || Platform.OS === 'android'
        ? await getDismissedOneTimeAlarms().catch(() => [] as string[])
        : [];
      const reconciled = valid.map((alarm) =>
        dismissed.includes(alarm.id) && alarm.days.length === 0
          ? { ...alarm, enabled: false, notificationIds: [] }
          : alarm,
      );
      if (dismissed.length) {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(reconciled));
        await acknowledgeDismissedOneTimeAlarms(dismissed).catch(() => undefined);
      }
      if (Platform.OS === 'android') {
        await Promise.all(reconciled.flatMap((alarm) => schedulingParts(alarm)).map((part) => syncNativeAlarmAudioSettings(part).catch(() => undefined)));
      }
      setAlarms(reconciled);
      setLoaded(true);
    } catch {
      setLoadError(true);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    // First give Android its alarms back: a force stop deletes them while the list still says ON.
    void restoreNativeAlarms().catch(() => undefined).then(loadAlarms);
  }, [loadAlarms]);

  const persistAlarms = useCallback(async (next: WakeAlarm[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setAlarms(next);
  }, []);

  const startRinging = useCallback((alarm: WakeAlarm & { isTest?: boolean }) => {
    if (!alarm.enabled || ringingRef.current?.id === alarm.id || startingAlarmRef.current === alarm.id) return;
    startingAlarmRef.current = alarm.id;
    ringStartedRef.current[alarm.id] = Date.now();
    if (alarm.id === NAP_ID) napRungRef.current = true;
    void (async () => {
      const nativeStarted = Platform.OS === 'android'
        ? await startNativeAlarmAudio(alarm).catch(() => false)
        : false;
      setNativeVoiceActive(nativeStarted);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      setRingingAlarm(alarm);
      // Morning history for the stats screen; test rings and naps aren't mornings.
      if (!alarm.isTest && alarm.id !== NAP_ID) void recordRing(baseAlarmId(withoutEarly(alarm.id)), isEarlyId(alarm.id));
      startingAlarmRef.current = null;
    })();
  }, []);

  // The extra ring sounds like its alarm but is separate, so stopping it never touches the alarm.
  const earlyRingAlarm = (base: WakeAlarm): WakeAlarm => ({ ...(nextRing(base, new Date())?.part ?? base), id: earlyId(base.id), days: [], notificationIds: [] });

  // A nap rings like a one-time alarm, in the voice of your next alarm (or the default voice).
  const napRingAlarm = (current: Nap): WakeAlarm => {
    const voiceFrom = alarmsRef.current.find((item) => item.enabled) ?? alarmsRef.current[0];
    const end = new Date(current.endsAt);
    return {
      id: NAP_ID, hour: end.getHours(), minute: end.getMinutes(), phrase: NAP_PHRASE, days: [], enabled: true, notificationIds: [],
      voiceMode: voiceFrom?.voiceMode ?? DEFAULT_VOICE, voiceId: voiceFrom?.voiceId, voiceLanguage: voiceFrom?.voiceLanguage, snoozeMinutes: 5,
    };
  };

  const updateNap = (next: Nap | null) => {
    napRef.current = next;
    setNap(next);
    void saveNap(next).catch(() => undefined);
  };

  const startNap = async (minutes: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    const next: Nap = { endsAt: Date.now() + minutes * 60 * 1000, minutes };
    napRungRef.current = false;
    updateNap(next);
    const ring = napRingAlarm(next);
    await syncNativeAlarmAudioSettings(ring).catch(() => undefined);
    const scheduled = Platform.OS === 'web' ? false : await snoozeNativeAlarm(NAP_ID, NAP_PHRASE, minutes).catch(() => false);
    if (scheduled || Platform.OS === 'web') return;
    // No native alarm here (older iPhone, or exact alarms not allowed): fall back to a notification.
    try {
      const permission = await Notifications.getPermissionsAsync();
      const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!granted) return;
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: { title: 'Nap over', body: NAP_PHRASE, sound: 'default', data: { alarmId: NAP_ID } },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(next.endsAt),
          ...(Platform.OS === 'android' ? { channelId: 'wakeword-alarms' } : {}),
        },
      });
      updateNap({ ...next, notificationId });
    } catch {
      // The in-app timer below still rings while WakeWord is open.
    }
  };

  const cancelNap = async () => {
    const current = napRef.current;
    updateNap(null);
    await cancelNativeAlarm(NAP_ID).catch(() => undefined);
    if (current?.notificationId) await Notifications.cancelScheduledNotificationAsync(current.notificationId).catch(() => undefined);
  };

  // A native alarm may be an alarm's weekend companion (<id>~weekend); ring it as that part.
  const resolveRingAlarm = (id: string, evenIfOff = false): WakeAlarm | undefined => {
    if (id === NAP_ID) return napRef.current ? napRingAlarm(napRef.current) : undefined;
    const base = alarmsRef.current.find((item) => item.id === baseAlarmId(withoutEarly(id)) && (evenIfOff || item.enabled));
    if (base && isEarlyId(id)) return earlyRingAlarm(base);
    return base ? partForId(base, id) ?? base : undefined;
  };

  // Android: whatever the phone is sounding gets the ring screen, because that is where Stop is.
  // The saved alarms can't decide this: a one-time alarm is already switched off by the time the
  // app opens. Nor can the link the app was opened with: Android may replay it hours later.
  const ringAlarmFromPhone = ({ id, phrase: spoken }: RingingAlarm): WakeAlarm & { isTest?: boolean } => {
    const isTest = id.startsWith('test-');
    const at = new Date();
    return {
      // Even if no saved alarm matches (deleted, or the list can't be read), it must be stoppable.
      ...(resolveRingAlarm(isTest ? id.slice('test-'.length) : id, true)
        ?? { hour: at.getHours(), minute: at.getMinutes(), phrase: id === NAP_ID ? NAP_PHRASE : spoken, voiceMode: DEFAULT_VOICE, days: [], notificationIds: [] }),
      id,
      enabled: true,
      ...(isTest ? { isTest } : {}),
    };
  };

  const showWhatIsRinging = async () => {
    // One check at a time, but an answer that never comes must not block the next one.
    if (Platform.OS !== 'android' || Math.abs(Date.now() - checkingPhoneRef.current) < 5000) return;
    checkingPhoneRef.current = Date.now();
    try {
      const sounding = await getRingingAlarm();
      if (!sounding || sounding.id === ringingRef.current?.id || startingAlarmRef.current) return;
      const ended = ringEndedRef.current;
      if (ended?.id === sounding.id && Math.abs(Date.now() - ended.at) < 5000) return;
      startRinging(ringAlarmFromPhone(sounding));
    } catch {
      // Asked again in two seconds.
    } finally {
      checkingPhoneRef.current = 0;
    }
  };

  useEffect(() => {
    if (!loaded || Platform.OS !== 'android') return;
    void showWhatIsRinging();
    const timer = setInterval(() => { if (AppState.currentState !== 'background') void showWhatIsRinging(); }, 2000);
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => { if (state === 'active') void showWhatIsRinging(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [loaded, startRinging]);

  useEffect(() => {
    if (!loaded || Platform.OS === 'web') return;

    const ringFromNotification = (notification: Notifications.Notification) => {
      const alarmId = notification.request.content.data?.alarmId;
      if (typeof alarmId !== 'string') return;
      const alarm = resolveRingAlarm(alarmId);
      if (alarm) startRinging(alarm);
    };

    const received = Notifications.addNotificationReceivedListener((notification) => {
      ringFromNotification(notification);
    });
    const response = Notifications.addNotificationResponseReceivedListener((event) => {
      ringFromNotification(event.notification);
    });
    void Notifications.getLastNotificationResponseAsync().then((event) => {
      if (event) ringFromNotification(event.notification);
    });

    return () => {
      received.remove();
      response.remove();
    };
  }, [loaded, startRinging]);

  useEffect(() => {
    if (!loaded || Platform.OS === 'web') return;
    const handleAlarmUrl = (url: string | null) => {
      const match = url?.match(/[?&]alarmId=([^&]+)/);
      if (!match) return;
      if (Platform.OS === 'android') { void showWhatIsRinging(); return; }
      const alarm = resolveRingAlarm(decodeURIComponent(match[1]));
      if (alarm) startRinging(alarm);
    };
    void Linking.getInitialURL().then(handleAlarmUrl);
    const subscription = Linking.addEventListener('url', ({ url }) => handleAlarmUrl(url));
    return () => subscription.remove();
  }, [loaded, startRinging]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void loadAlarms();
      if (state === 'active' && ringingRef.current && !nativeVoiceActive) {
        if (ringingRef.current.recordingUri) {
          audioPlayer.play();
          return;
        }
        void Speech.isSpeakingAsync().then((speaking) => {
          if (!speaking) speechLoopRef.current();
        });
      }
    });
    return () => subscription.remove();
  }, [audioPlayer, loadAlarms, nativeVoiceActive]);

  useEffect(() => {
    if (!ringingAlarm) {
      speechLoopRef.current = () => undefined;
      Speech.stop();
      audioPlayer.pause();
      if (speechTimeoutRef.current) clearTimeout(speechTimeoutRef.current);
      return;
    }

    if (nativeVoiceActive) {
      Speech.stop();
      audioPlayer.pause();
      return;
    }

    if (ringingAlarm.recordingUri) {
      Speech.stop();
      audioPlayer.replace(ringingAlarm.recordingUri);
      audioPlayer.loop = true;
      audioPlayer.volume = 1;
      const startPlayback = setTimeout(() => audioPlayer.play(), 180);
      return () => {
        clearTimeout(startPlayback);
        audioPlayer.pause();
      };
    }

    const selectedVoice = getVoiceMode(ringingAlarm.voiceMode);
    const speakAgain = () => {
      if (ringingRef.current?.id !== ringingAlarm.id) return;
      void speakWithVoiceMode(ringingAlarm.phrase, ringingAlarm.voiceMode, {
        onDone: () => {
          if (ringingRef.current?.id === ringingAlarm.id) {
            speechTimeoutRef.current = setTimeout(speakAgain, selectedVoice.repeatDelayMs);
          }
        },
        onError: () => {
          if (ringingRef.current?.id === ringingAlarm.id) {
            speechTimeoutRef.current = setTimeout(speakAgain, selectedVoice.repeatDelayMs);
          }
        },
      }, ringingAlarm.voiceId, ringingAlarm.voiceLanguage);
    };
    speechLoopRef.current = speakAgain;
    speakAgain();

    return () => {
      if (speechTimeoutRef.current) clearTimeout(speechTimeoutRef.current);
      Speech.stop();
    };
  }, [ringingAlarm, audioPlayer, nativeVoiceActive]);

  useEffect(() => {
    if (!loaded) return;
    const check = () => {
      const date = new Date();
      // Already rung this minute, perhaps by Android, and perhaps stopped or snoozed since.
      const rangJustNow = (id: string) => Math.abs(date.getTime() - (ringStartedRef.current[id] ?? 0)) < 90 * 1000;
      for (const ring of earlyRingsRef.current) {
        const id = earlyId(ring.alarmId);
        const late = date.getTime() - ring.at;
        if (late < 0 || late > 60 * 1000 || rangJustNow(id)) continue;
        const early = resolveRingAlarm(id);
        if (early) { startRinging(early); return; }
      }
      const day = (date.getDay() + 6) % 7;
      for (const alarm of alarmsRef.current.filter((item) => item.enabled).flatMap((item) => schedulingParts(item))) {
        if (ringingRef.current?.id === alarm.id) continue;
        if (alarm.hour !== date.getHours() || alarm.minute !== date.getMinutes()) continue;
        if (alarm.days.length > 0 && !alarm.days.includes(day)) continue;
        if (rangJustNow(alarm.id)) continue;
        startRinging(alarm);
        break;
      }
    };
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [loaded, startRinging]);

  const shiftTime = (deltaMinutes: number) => {
    const current = (hour12 % 12 + (isPM ? 12 : 0)) * 60 + minute;
    const next = (current + deltaMinutes + 1440) % 1440;
    const nextHour = Math.floor(next / 60);
    setHour12(nextHour % 12 || 12);
    setIsPM(nextHour >= 12);
    setMinute(next % 60);
  };

  const chooseDay = (day: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setDays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort(),
    );
  };

  const setAllDays = (nextDays: number[]) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setDays(nextDays);
  };

  const cancelAlarmReminders = async (alarm: WakeAlarm) => {
    if (alarm.notificationIds.length) await cancelWakeAlarmNotifications(alarm.notificationIds);
    await cancelWakeAlarmNative(alarm.id);
  };

  const saveAlarm = async () => {
    const cleanPhrase = phrase.trim();
    if (!cleanPhrase) {
      Alert.alert('Add a wake-up phrase', 'Type the words you want WakeWord to say.');
      return;
    }
    setSaving(true);
    try {
      const id = editingId ?? makeId();
      const previous = alarms.find((alarm) => alarm.id === id);
      if (previous) await cancelAlarmReminders(previous);

      const alarm: WakeAlarm = {
        id,
        hour: (hour12 % 12) + (isPM ? 12 : 0),
        minute,
        phrase: cleanPhrase,
        voiceMode,
        voiceId,
        voiceLanguage,
        recordingUri,
        days: [...days].sort(),
        snoozeMinutes,
        rampSeconds,
        glowMinutes,
        glowSound,
        sayWeather,
        earlyMinutes,
        sleepInMinutes: hasWeekend(days) ? sleepInMinutes : 0,
        enabled: true,
        notificationIds: [],
      };

      let notificationResult = {
        notificationIds: [] as string[],
        notificationsAllowed: false,
        nativeAlarmAvailable: false,
        nativeAlarmScheduled: false,
        nativeAlarmReason: undefined as string | undefined,
      };
      try {
        notificationResult = await scheduleWakeAlarm(alarm);
      } catch {
        // Keep the alarm saved and explain that only in-app timing is available.
      }

      const savedAlarm = { ...alarm, notificationIds: notificationResult.notificationIds };
      const next = previous
        ? alarms.map((item) => (item.id === id ? savedAlarm : item))
        : [...alarms, savedAlarm];
      await persistAlarms(next);
      setEditingId(null);
      setPhrase('');
      setRecordingUri(undefined);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if ((!notificationResult.notificationsAllowed || notificationResult.nativeAlarmReason) && Platform.OS !== 'web') {
        Alert.alert(
          'Alarm saved',
          notificationResult.nativeAlarmReason ?? 'Allow alarm access in Settings for reliable alerts while WakeWord is closed. Without it, the alarm can only ring while the app is open.',
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Open settings', onPress: () => void openNativeAlarmSettings() },
          ],
        );
      }
    } catch {
      Alert.alert('Couldn’t save alarm', 'Your alarm was not saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const testRing = (alarm: WakeAlarm) => {
    if (ringingRef.current) return;
    startRinging({ ...alarm, id: `test-${alarm.id}`, enabled: true, isTest: true });
  };

  const editAlarm = (alarm: WakeAlarm) => {
    setEditingId(alarm.id);
    setHour12(alarm.hour % 12 || 12);
    setMinute(alarm.minute);
    setIsPM(alarm.hour >= 12);
    setPhrase(alarm.phrase);
    setVoiceMode(alarm.voiceMode);
    setVoiceId(alarm.voiceId);
    setVoiceLanguage(alarm.voiceLanguage);
    setRecordingUri(alarm.recordingUri);
    setRecordingExpanded(Boolean(alarm.recordingUri));
    setDays([...alarm.days]);
    setSnoozeMinutes(alarm.snoozeMinutes ?? 5);
    setRampSeconds(alarm.rampSeconds ?? 0);
    setGlowMinutes(alarm.glowMinutes ?? 0);
    setGlowSound(alarm.glowSound ?? false);
    setSayWeather(alarm.sayWeather ?? false);
    setEarlyMinutes(alarm.earlyMinutes ?? 0);
    setSleepInMinutes(alarm.sleepInMinutes ?? 0);
    void Haptics.selectionAsync().catch(() => undefined);
    // The form sits below the alarm list, so bring it into view.
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: Math.max(formYRef.current - 12, 0), animated: true }));
  };

  const toggleAlarm = async (alarm: WakeAlarm, enabled: boolean) => {
    try {
      let notificationIds: string[] = [];
      let warning: string | undefined;
      if (enabled) {
        const result = await scheduleWakeAlarm(alarm);
        notificationIds = result.notificationIds;
        if (!result.notificationsAllowed || result.nativeAlarmReason) {
          warning = result.nativeAlarmReason ?? 'Allow alarm access in Settings for alerts while WakeWord is closed.';
        }
      } else {
        await cancelAlarmReminders(alarm);
      }
      const next = alarms.map((item) =>
        item.id === alarm.id ? { ...item, enabled, notificationIds } : item,
      );
      await persistAlarms(next);
      if (warning && Platform.OS !== 'web') {
        Alert.alert('Alarm access needed', warning, [
          { text: 'Later', style: 'cancel' },
          { text: 'Open settings', onPress: () => void openNativeAlarmSettings() },
        ]);
      }
    } catch {
      Alert.alert('Couldn’t update alarm', 'Please try switching it again.');
    }
  };

  const removeAlarm = (alarm: WakeAlarm) => {
    Alert.alert('Delete this alarm?', `“${alarm.phrase}” will be removed.`, [
      { text: 'Keep alarm', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await cancelAlarmReminders(alarm);
              const next = alarms.filter((item) => item.id !== alarm.id);
              await persistAlarms(next);
              if (editingId === alarm.id) {
                setEditingId(null);
                setPhrase('');
              }
            } catch {
              Alert.alert('Couldn’t delete alarm', 'Please try again.');
            }
          })();
        },
      },
    ]);
  };

  const stopAlarm = async () => {
    const alarm = ringingRef.current;
    if (!alarm) return;
    ringEndedRef.current = { id: alarm.id, at: Date.now() };
    Speech.stop();
    audioPlayer.pause();
    await stopNativeRinging(alarm.id).catch(() => undefined);
    if (alarm.isTest) {
      setNativeVoiceActive(false);
      setRingingAlarm(null);
      return;
    }
    if (snoozeTimeoutRef.current) clearTimeout(snoozeTimeoutRef.current);
    if (snoozeNotificationRef.current) {
      await Notifications.cancelScheduledNotificationAsync(snoozeNotificationRef.current).catch(() => undefined);
      snoozeNotificationRef.current = null;
    }
    if (alarm.id === NAP_ID) {
      const current = napRef.current;
      updateNap(null);
      if (current?.notificationId) await Notifications.cancelScheduledNotificationAsync(current.notificationId).catch(() => undefined);
      setNativeVoiceActive(false);
      setRingingAlarm(null);
      return;
    }
    void recordStop(baseAlarmId(withoutEarly(alarm.id)));
    if (isEarlyId(alarm.id)) {
      // Only the extra ring ends here; the normal alarm stays on.
      await cancelNativeAlarm(alarm.id).catch(() => undefined);
      setNativeVoiceActive(false);
      setRingingAlarm(null);
      return;
    }
    if (alarm.earlyMinutes) {
      // You're up: drop a leftover snooze of the extra ring, then re-plan the next one.
      await cancelNativeAlarm(earlyId(baseAlarmId(alarm.id))).catch(() => undefined);
      void refreshEarlyRings(alarmsRef.current, city).catch(() => undefined);
    }
    if (alarm.days.length === 0 && alarmsRef.current.some((item) => item.id === alarm.id)) {
      await cancelAlarmReminders(alarm).catch(() => undefined);
      const next = alarmsRef.current.map((item) =>
        item.id === alarm.id ? { ...item, enabled: false, notificationIds: [] } : item,
      );
      await persistAlarms(next).catch(() => undefined);
    }
    setNativeVoiceActive(false);
    setRingingAlarm(null);
  };

  const snoozeAlarm = async () => {
    const alarm = ringingRef.current;
    if (!alarm || alarm.isTest) return;
    ringEndedRef.current = { id: alarm.id, at: Date.now() };
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    Speech.stop();
    audioPlayer.pause();
    if (speechTimeoutRef.current) clearTimeout(speechTimeoutRef.current);
    if (snoozeTimeoutRef.current) clearTimeout(snoozeTimeoutRef.current);
    setNativeVoiceActive(false);
    setRingingAlarm(null);

    if (alarm.id !== NAP_ID) void recordSnooze(baseAlarmId(withoutEarly(alarm.id)));
    const wakeAt = Date.now() + (alarm.snoozeMinutes ?? 5) * 60 * 1000;
    await stopNativeRinging(alarm.id).catch(() => undefined);
    const nativeSnoozeScheduled = await snoozeNativeAlarm(alarm.id, alarm.phrase, alarm.snoozeMinutes ?? 5).catch(() => false);
    try {
      if (!nativeSnoozeScheduled) {
        const permission = await Notifications.getPermissionsAsync();
        const permissions = permission.granted ? permission : await Notifications.requestPermissionsAsync();
        if (permissions.granted) {
          snoozeNotificationRef.current = await Notifications.scheduleNotificationAsync({
            content: {
              title: 'Time to get up',
              body: alarm.phrase,
              sound: 'default',
              data: { alarmId: alarm.id },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: new Date(wakeAt),
              ...(Platform.OS === 'android' ? { channelId: 'wakeword-alarms' } : {}),
            },
          });
        }
      }
    } catch {
      // The foreground timer below still handles snooze if notification access is unavailable.
    }

    // Android rings the snooze itself, and the ring screen follows what the phone is sounding.
    if (nativeSnoozeScheduled && Platform.OS === 'android') return;
    snoozeTimeoutRef.current = setTimeout(() => {
      const latest = resolveRingAlarm(alarm.id);
      if (latest) startRinging(latest);
    }, wakeAt - Date.now());
  };

  useEffect(() => {
    AsyncStorage.getItem('wakeword.bedtime.v1')
      .then((raw) => { const hours = raw ? Number(JSON.parse(raw).hours) : NaN; if (Number.isFinite(hours) && hours > 0) setBedtimeHours(hours); })
      .catch(() => undefined);
  }, []);

  // Keep bedtime reminders in step with the alarms. Only the alarm fields that matter are compared.
  const bedtimeKey = JSON.stringify(alarms.map((a) => [a.id, a.hour, a.minute, a.days, a.enabled, a.sleepInMinutes ?? 0]));
  useEffect(() => {
    if (!loaded) return;
    void rescheduleBedtimeReminders(alarmsRef.current.flatMap((alarm) => schedulingParts(alarm)), bedtimeHours)
      .then((ok) => setBedtimeBlocked(!ok))
      .catch(() => undefined);
  }, [loaded, bedtimeHours, bedtimeKey]);

  const chooseBedtime = (hours: number | null) => {
    setBedtimeHours(hours);
    void AsyncStorage.setItem('wakeword.bedtime.v1', JSON.stringify({ hours })).catch(() => undefined);
    void Haptics.selectionAsync().catch(() => undefined);
  };

  const weekendTotal = (((hour12 % 12) + (isPM ? 12 : 0)) * 60 + minute + sleepInMinutes) % 1440;
  const weekendTimeLabel = `${formatClock(Math.floor(weekendTotal / 60), weekendTotal % 60)} ${weekendTotal >= 720 ? 'PM' : 'AM'}`;

  const activeAlarms = alarms.filter((alarm) => alarm.enabled);
  const upcomingBedtime = bedtimeHours ? nextBedtime(alarms.flatMap((alarm) => schedulingParts(alarm)), bedtimeHours, now) : null;
  const ringSnoozeMinutes = ringingAlarm?.snoozeMinutes ?? 5;
  const snoozeUntil = new Date(now.getTime() + ringSnoozeMinutes * 60000);
  const snoozeUntilLabel = formatClock(snoozeUntil.getHours(), snoozeUntil.getMinutes());
  const greeting = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const headerTop = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const footerInset = Platform.OS === 'web' ? 34 : insets.bottom;
  // How much the ring screen can show. Whatever the size, Snooze and Stop stay on it.
  const ringRoom = windowHeight - headerTop - footerInset;
  const ringCompact = ringRoom < 760;
  const ringTight = ringRoom < 620;
  const ringPhraseLength = ringingAlarm?.phrase.length ?? 0;
  const ringPhraseSize = ringPhraseLength > 40 ? styles.ringPhraseLong : ringPhraseLength > 24 ? styles.ringPhraseMedium : null;

  const nextAlarm = alarms
    .filter((alarm) => alarm.enabled)
    .flatMap((alarm) => schedulingParts(alarm).map((part) => ({ alarm, part, minutes: minutesUntil(part, now) })))
    .filter((item): item is { alarm: WakeAlarm; part: WakeAlarm; minutes: number } => item.minutes !== null)
    .sort((first, second) => first.minutes - second.minutes)[0];

  const tonightCards = (
          <>
            <View style={[styles.bedtimeCard, styles.napCard, { backgroundColor: colors.card, borderColor: colors.border }]} testID="nap-card">
              <View style={styles.fieldHeading}>
                <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="coffee" size={15} color={colors.primary} />
                </View>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Nap</Text>
                {nap ? (
                  <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>
                    {(() => {
                      const left = nap.endsAt - now.getTime();
                      if (left <= 0) return 'waking you now';
                      return left < 60000 ? `in ${Math.ceil(left / 1000)} s` : `in ${Math.ceil(left / 60000)} min`;
                    })()}
                  </Text>
                ) : null}
              </View>
              {nap ? (
                <View style={styles.napActive}>
                  <Text style={[styles.napEnds, { color: colors.foreground }]}>
                    Wakes you at {formatClock(new Date(nap.endsAt).getHours(), new Date(nap.endsAt).getMinutes())} {new Date(nap.endsAt).getHours() >= 12 ? 'PM' : 'AM'}
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Cancel nap" testID="nap-cancel" onPress={() => void cancelNap()}
                    style={[styles.quickDayButton, styles.napChoice, { backgroundColor: colors.card, borderColor: colors.border, width: undefined }]}>
                    <Text style={[styles.quickDayText, { color: colors.foreground }]}>Cancel nap</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View style={[styles.dayQuickActions, styles.napChoices]}>
                    {NAP_OPTIONS.map((minutes) => (
                      <Pressable key={minutes} accessibilityRole="button" accessibilityLabel={`Nap for ${minutes} minutes`} testID={`nap-${minutes}`}
                        onPress={() => void startNap(minutes)}
                        style={({ pressed }) => [styles.quickDayButton, styles.napChoice, { backgroundColor: colors.accent, borderColor: colors.primary, opacity: pressed ? 0.75 : 1 }]}>
                        <Text style={[styles.quickDayText, { color: colors.foreground }]}>{minutes} min</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={[styles.fieldHelp, { color: colors.mutedForeground }]}>One tap starts it. Rings like an alarm, with hold to stop.</Text>
                </>
              )}
            </View>

            <WindDownCard alarmRinging={isRinging} />
            <BedtimeRoutineCard onOpenNightClock={() => { setNightClockOpen(true); void recordBedtime(); }} />
          </>
  );

  const alarmsSection = (
          <>
            <View style={styles.alarmsHeading}>
              <View>
                <Text style={[styles.alarmsTitle, { color: colors.foreground }]}>Your alarms</Text>
                <Text style={[styles.alarmsSubtitle, { color: colors.mutedForeground }]}>
                  {activeAlarms.length === 0
                    ? 'A small nudge, right when you need it'
                    : `${activeAlarms.length} active ${activeAlarms.length === 1 ? 'alarm' : 'alarms'}`}
                </Text>
              </View>
              <View style={[styles.alarmCount, { backgroundColor: colors.accent }]}>
                <Text style={[styles.alarmCountText, { color: colors.primary }]}>{activeAlarms.length}</Text>
              </View>
            </View>

            {alarms.length === 0 ? (
              <View style={[styles.emptyAlarms, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.emptyIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="sun" size={19} color={colors.primary} />
                </View>
                <View style={styles.emptyCopy}>
                  <Text style={[styles.emptyTitle, { color: colors.foreground }]}>A clean slate</Text>
                  <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                    Set your first alarm above and give tomorrow a voice.
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.alarmList}>
                {alarms
                  .slice()
                  .sort((first, second) => first.hour * 60 + first.minute - (second.hour * 60 + second.minute))
                  .map((alarm) => (
                    <View
                      key={alarm.id}
                      style={[
                        styles.alarmCard,
                        { backgroundColor: colors.card, borderColor: colors.border, opacity: alarm.enabled ? 1 : 0.72 },
                      ]}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Edit alarm ${formatClock(alarm.hour, alarm.minute)} for ${alarm.phrase}`}
                        testID={`edit-alarm-${alarm.id}`}
                        onPress={() => editAlarm(alarm)}
                        style={styles.alarmDetails}
                      >
                        <View style={styles.alarmTimeRow}>
                          <Text style={[styles.alarmTime, { color: colors.foreground }]}>{formatClock(alarm.hour, alarm.minute)}</Text>
                          <Text style={[styles.alarmPeriod, { color: colors.mutedForeground }]}>{alarm.hour >= 12 ? 'PM' : 'AM'}</Text>
                          <View style={[styles.alarmStatus, { backgroundColor: alarm.enabled ? colors.accent : colors.secondary }]}>
                            <Text style={[styles.alarmStatusText, { color: alarm.enabled ? colors.primary : colors.mutedForeground }]}>
                              {alarm.enabled ? 'ON' : 'OFF'}
                            </Text>
                          </View>
                        </View>
                        <Text numberOfLines={1} style={[styles.alarmPhrase, { color: colors.foreground }]}>
                          “{alarm.phrase}”
                        </Text>
                        <View style={styles.alarmMeta}>
                          <Feather name="repeat" size={12} color={colors.mutedForeground} />
                          <Text style={[styles.alarmRepeat, { color: colors.mutedForeground }]}>{formatDays(alarm.days)}{alarm.sleepInMinutes && hasWeekend(alarm.days) ? ` · weekends ${formatSleepIn(alarm.sleepInMinutes)}` : ''}{alarm.glowMinutes && Platform.OS !== 'ios' ? ` · gradual wake ${alarm.glowMinutes} min` : ''}</Text>
                          {earlyRings.filter((ring) => ring.alarmId === alarm.id && ring.at > now.getTime()).map((ring) => (
                            <Text key="early" testID="early-planned" style={[styles.alarmRepeat, { color: colors.primary }]}>
                              {ring.reason === 'snow' ? 'Snow' : 'Rain'} expected · extra ring at {new Date(ring.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                            </Text>
                          ))}
                          <View style={styles.metaDot} />
                          <Text style={[styles.alarmRepeat, { color: colors.mutedForeground }]}>
                            {getVoiceMode(alarm.voiceMode).label} voice
                          </Text>
                        </View>
                      </Pressable>
                      <View style={styles.alarmActions}>
                        <Switch
                          accessibilityLabel={`Turn ${alarm.enabled ? 'off' : 'on'} alarm for ${alarm.phrase}`}
                          testID={`toggle-alarm-${alarm.id}`}
                          value={alarm.enabled}
                          onValueChange={(value) => void toggleAlarm(alarm, value)}
                          trackColor={{ false: colors.border, true: colors.primary }}
                          thumbColor={colors.card}
                        />
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Test ring: hear the alarm for ${alarm.phrase} now`}
                          testID={`test-alarm-${alarm.id}`}
                          onPress={() => testRing(alarm)}
                          style={[styles.testButton, { backgroundColor: colors.accent }]}
                        >
                          <Feather name="play" size={13} color={colors.primary} />
                          <Text style={[styles.testButtonText, { color: colors.primary }]}>Test</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel={`Delete alarm for ${alarm.phrase}`}
                          testID={`delete-alarm-${alarm.id}`}
                          onPress={() => removeAlarm(alarm)}
                          style={styles.deleteButton}
                        >
                          <Feather name="trash-2" size={16} color={colors.mutedForeground} />
                        </Pressable>
                      </View>
                    </View>
                  ))}
              </View>
            )}
            {alarms.length > 0 ? (
              <View style={[styles.bedtimeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.fieldHeading}>
                  <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                    <Feather name="moon" size={15} color={colors.primary} />
                  </View>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Bedtime reminder</Text>
                  <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{bedtimeHours ? `${bedtimeHours} h before` : 'Off'}</Text>
                </View>
                <View style={styles.dayQuickActions} accessibilityRole="radiogroup">
                  {([null, ...BEDTIME_OPTIONS] as (number | null)[]).map((value) => (
                    <Pressable
                      key={String(value)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: bedtimeHours === value }}
                      accessibilityLabel={value ? `Remind me ${value} hours before my alarm` : 'No bedtime reminder'}
                      testID={`bedtime-${value ?? 'off'}`}
                      onPress={() => chooseBedtime(value)}
                      style={[styles.quickDayButton, styles.snoozeChoice, {
                        backgroundColor: bedtimeHours === value ? colors.accent : colors.background,
                        borderColor: bedtimeHours === value ? colors.primary : colors.border,
                      }]}
                    >
                      <Text style={[styles.quickDayText, { color: colors.foreground }]}>{value ? `${value} h` : 'Off'}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.fieldHelp, { color: bedtimeBlocked ? colors.destructive : colors.mutedForeground, marginTop: 0 }]}>
                  {bedtimeBlocked
                    ? 'Notifications are off for WakeWord. Allow them in Settings to get bedtime reminders.'
                    : bedtimeHours && upcomingBedtime
                      ? `Next reminder ${upcomingBedtime.toDateString() === now.toDateString() ? 'tonight' : upcomingBedtime.toDateString() === new Date(now.getTime() + 86400000).toDateString() ? 'tomorrow' : upcomingBedtime.toLocaleDateString(undefined, { weekday: 'long' })} at ${formatClock(upcomingBedtime.getHours(), upcomingBedtime.getMinutes())} ${upcomingBedtime.getHours() >= 12 ? 'PM' : 'AM'}.`
                      : 'A gentle notification so you get enough sleep before your alarm.'}
                </Text>
              </View>
            ) : null}
          </>
  );

  if (!loaded) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.app, { backgroundColor: colors.background }]}>
      <StatusBar style={ringingAlarm || colors.isDark ? 'light' : 'dark'} />
      <SafeAreaView style={styles.safeArea} edges={['left', 'right', 'bottom']}>
        {loadError ? (
          <View style={[styles.loadError, { paddingTop: headerTop + 28 }]}>
            <Ionicons name="alert-circle-outline" size={30} color={colors.destructive} />
            <Text style={[styles.loadErrorText, { color: colors.foreground }]}>
              Your saved alarms couldn’t be loaded.
            </Text>
            <Pressable onPress={() => void loadAlarms()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
              <Text style={[styles.retryText, { color: colors.primaryForeground }]}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.content,
              { paddingTop: headerTop + 14, paddingBottom: footerInset + 32 },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.brandRow}>
              <View style={[styles.brandMark, { backgroundColor: colors.primary }]}>
                <Ionicons name="volume-high" size={17} color={colors.primaryForeground} />
              </View>
              <Text style={[styles.brandName, { color: colors.foreground }]}>wakeword</Text>
              {/* The tagline only shows where it fits beside the three header buttons without being cut. */}
              <View style={styles.brandTag}>
                {windowWidth >= 460 ? (
                  <>
                    <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
                    <Text style={[styles.brandTagText, { color: colors.mutedForeground }]} numberOfLines={1}>YOUR MORNING, YOURS</Text>
                  </>
                ) : null}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Your mornings: wake-up stats" testID="stats-button"
                onPress={() => setStatsOpen(true)} style={[styles.themeButton, { backgroundColor: colors.accent }]}>
                <Feather name="bar-chart-2" size={16} color={colors.primary} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Night clock" testID="night-clock-button"
                onPress={() => { setNightClockOpen(true); void recordBedtime(); }} style={[styles.themeButton, { backgroundColor: colors.accent }]}>
                <Feather name="moon" size={16} color={colors.primary} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Colour theme" accessibilityState={{ expanded: themeOpen }} testID="theme-button"
                onPress={() => setThemeOpen(!themeOpen)} style={[styles.themeButton, { backgroundColor: colors.accent }]}>
                <Feather name="droplet" size={16} color={colors.primary} />
              </Pressable>
            </View>

            {themeOpen ? (
              <View style={[styles.themePanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.themeTitle, { color: colors.foreground }]}>Colour theme</Text>
                <View style={styles.swatchRow}>
                  {(Object.keys(THEMES) as ThemeId[]).map((id) => (
                    <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: themeId === id }} accessibilityLabel={`${THEMES[id].label} theme`}
                      onPress={() => { setThemeId(id); void Haptics.selectionAsync().catch(() => undefined); }} style={styles.swatchItem}>
                      <View style={[styles.swatch, { backgroundColor: THEMES[id].swatch, borderColor: themeId === id ? colors.foreground : 'transparent' }]}>
                        {themeId === id ? <Feather name="check" size={16} color="#FFFFFF" /> : null}
                      </View>
                      <Text style={[styles.swatchLabel, { color: themeId === id ? colors.foreground : colors.mutedForeground }]}>{THEMES[id].label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.themeTitle, { color: colors.foreground, marginTop: 16 }]}>Appearance</Text>
                <View style={[styles.segment, { backgroundColor: colors.secondary }]}>
                  {([['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as [Appearance, string][]).map(([value, label]) => (
                    <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: appearance === value }}
                      onPress={() => setAppearance(value)}
                      style={[styles.segmentButton, appearance === value ? { backgroundColor: colors.card, borderColor: colors.border } : null]}>
                      <Text style={[styles.segmentText, { color: appearance === value ? colors.foreground : colors.mutedForeground }]}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.fieldHelp, { color: colors.mutedForeground, marginTop: 10 }]}>Auto follows your phone’s light or dark setting.</Text>
              </View>
            ) : null}

            <View style={styles.intro}>
              <Text style={[styles.eyebrow, { color: colors.primary }]}>{timeGreeting(now.getHours()).toUpperCase()}</Text>
              <Text style={[styles.heading, { color: colors.foreground }]}>Start your day{ '\n' }your way.</Text>
              <Text style={[styles.dateLine, { color: colors.mutedForeground }]}>{greeting}</Text>
            </View>

            {nextAlarm ? (
              <Pressable accessibilityRole="button" testID="next-alarm"
                accessibilityLabel={`Next alarm ${formatClock(nextAlarm.part.hour, nextAlarm.part.minute)} ${nextAlarm.part.hour >= 12 ? 'PM' : 'AM'}, ${formatCountdown(nextAlarm.minutes)}. ${nextAlarm.alarm.phrase}. Tap to edit.`}
                onPress={() => editAlarm(nextAlarm.alarm)} style={[styles.nextCard, { backgroundColor: colors.primary }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.nextEyebrow, { color: colors.primaryForeground }]}>NEXT ALARM · {formatCountdown(nextAlarm.minutes).toUpperCase()}</Text>
                  <View style={styles.nextTimeRow}>
                    <Text style={[styles.nextTime, { color: colors.primaryForeground }]}>{formatClock(nextAlarm.part.hour, nextAlarm.part.minute)}</Text>
                    <Text style={[styles.nextPeriod, { color: colors.primaryForeground }]}>{nextAlarm.part.hour >= 12 ? 'PM' : 'AM'}</Text>
                  </View>
                  <Text numberOfLines={1} style={[styles.nextPhrase, { color: colors.primaryForeground }]}>“{nextAlarm.alarm.phrase}”</Text>
                </View>
                <Ionicons name="alarm-outline" size={30} color={colors.primaryForeground} />
              </Pressable>
            ) : null}

            {alarms.length > 0 ? alarmsSection : null}
            {alarms.length > 0 ? tonightCards : null}

            <View onLayout={(event) => { formYRef.current = event.nativeEvent.layout.y; }}>
            {alarms.length > 0 ? (
              <Text style={[styles.formTitle, { color: colors.foreground }]}>{editingId ? 'Edit alarm' : 'New alarm'}</Text>
            ) : null}
            <View style={[styles.timeCard, { backgroundColor: colors.clockFace }]}>
              <View style={styles.timeCardTop}>
                <View>
                  <Text style={[styles.sectionEyebrow, { color: colors.clockMuted }]}>SET YOUR ALARM</Text>
                  <Text style={[styles.timeHint, { color: colors.clockMuted }]}>Choose your time</Text>
                </View>
                <View style={[styles.timeIcon, { backgroundColor: colors.clockIconBg }]}>
                  <Feather name="sunrise" size={18} color={colors.clockText} />
                </View>
              </View>

              <View style={styles.timePicker}>
                <View style={styles.timeUnit}>
                  <Pressable
                    accessibilityLabel="Increase hour"
                    testID="hour-increment"
                    onPress={() => setHour12((value) => (value % 12) + 1)}
                    style={styles.stepButton}
                  >
                    <Feather name="chevron-up" size={19} color={colors.clockMuted} />
                  </Pressable>
                  <Text style={[styles.clockDigit, { color: colors.clockText }]}>{String(hour12).padStart(2, '0')}</Text>
                  <Pressable
                    accessibilityLabel="Decrease hour"
                    testID="hour-decrement"
                    onPress={() => setHour12((value) => ((value + 10) % 12) + 1)}
                    style={styles.stepButton}
                  >
                    <Feather name="chevron-down" size={19} color={colors.clockMuted} />
                  </Pressable>
                </View>
                <Text style={[styles.clockColon, { color: colors.clockText }]}>:</Text>
                <View style={styles.timeUnit}>
                  <Pressable
                    accessibilityLabel="Increase minute"
                    testID="minute-increment"
                    onPress={() => setMinute((value) => (value + 1) % 60)}
                    style={styles.stepButton}
                  >
                    <Feather name="chevron-up" size={19} color={colors.clockMuted} />
                  </Pressable>
                  <Text style={[styles.clockDigit, { color: colors.clockText }]}>{String(minute).padStart(2, '0')}</Text>
                  <Pressable
                    accessibilityLabel="Decrease minute"
                    testID="minute-decrement"
                    onPress={() => setMinute((value) => (value + 59) % 60)}
                    style={styles.stepButton}
                  >
                    <Feather name="chevron-down" size={19} color={colors.clockMuted} />
                  </Pressable>
                </View>
                <Pressable
                  accessibilityLabel={`Switch to ${isPM ? 'AM' : 'PM'}`}
                  accessibilityRole="button"
                  testID="am-pm-toggle"
                  onPress={() => setIsPM((value) => !value)}
                  style={[styles.periodButton, { backgroundColor: colors.clockIconBg }]}
                >
                  <Text style={[styles.periodText, { color: colors.clockText }]}>{isPM ? 'PM' : 'AM'}</Text>
                  <Feather name="chevron-down" size={13} color={colors.clockText} />
                </Pressable>
              </View>
              <Text style={[styles.pickerHint, { color: colors.clockMuted }]}>Use arrows for one minute or jump by five.</Text>
              <View style={styles.timeShortcuts}>
                <Pressable accessibilityRole="button" accessibilityLabel="Move alarm five minutes earlier" onPress={() => shiftTime(-5)} style={[styles.timeShortcut, { backgroundColor: colors.clockIconBg }]}>
                  <Text style={[styles.timeShortcutText, { color: colors.clockText }]}>− 5 min</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Move alarm five minutes later" onPress={() => shiftTime(5)} style={[styles.timeShortcut, { backgroundColor: colors.clockIconBg }]}>
                  <Text style={[styles.timeShortcutText, { color: colors.clockText }]}>+ 5 min</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.formSection}>
              <View style={styles.fieldHeading}>
                <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="message-circle" size={15} color={colors.primary} />
                </View>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Your wake-up phrase</Text>
                <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{phrase.length}/60</Text>
              </View>
              <TextInput
                accessibilityLabel="Your wake-up phrase"
                testID="phrase-input"
                value={phrase}
                onChangeText={(value) => setPhrase(value.slice(0, 60))}
                placeholder="e.g. Calculus homework"
                placeholderTextColor={colors.mutedForeground}
                returnKeyType="done"
                maxLength={60}
                style={[
                  styles.phraseInput,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    color: colors.foreground,
                  },
                ]}
              />
              <Text style={[styles.fieldHelp, { color: colors.mutedForeground }]}>
                This is what your alarm will say, word for word.
              </Text>
              {phrase.length === 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.ideaRow} keyboardShouldPersistTaps="handled">
                  {PHRASE_IDEAS.map((idea) => (
                    <Pressable key={idea} accessibilityRole="button" accessibilityLabel={`Use phrase: ${idea}`} onPress={() => setPhrase(idea)}
                      style={[styles.ideaChip, { backgroundColor: colors.accent }]}>
                      <Text style={[styles.ideaText, { color: colors.accentForeground }]}>{idea}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </View>

            <View style={styles.formSection}>
              <VoiceModePicker value={voiceMode} onChange={setVoiceMode} voiceId={voiceId} voiceLanguage={voiceLanguage} onVoiceChange={(id, language) => { setVoiceId(id); setVoiceLanguage(language); }} phrase={phrase} colors={colors} />
            </View>

            <View style={styles.formSection}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: recordingExpanded }} testID="recording-selector"
                onPress={() => setRecordingExpanded(!recordingExpanded)}
                style={[styles.optionWidget, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.widgetIcon, { backgroundColor: colors.accent }]}><Feather name="mic" size={18} color={colors.primary} /></View>
                <View style={{ flex: 1 }}><Text style={[styles.widgetTitle, { color: colors.foreground }]}>Record your own voice</Text>
                  <Text style={[styles.widgetDetail, { color: colors.mutedForeground }]}>{recordingUri ? 'Recording selected · overrides voice above' : 'Optional · use your own recording'}</Text></View>
                <Feather name={recordingExpanded ? 'chevron-up' : 'chevron-down'} size={19} color={colors.mutedForeground} />
              </Pressable>
              {recordingExpanded ? <View style={[styles.recordingPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <MyVoiceRecorder value={recordingUri} onChange={setRecordingUri} colors={colors} />
                <Text style={[styles.fieldHelp, { color: colors.mutedForeground, marginTop: 8 }]}>Your recording replaces the selected voice for this alarm.</Text>
              </View> : null}
            </View>

            <View style={styles.formSection}>
              <View style={styles.fieldHeading}>
                <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="calendar" size={15} color={colors.primary} />
                </View>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Repeat</Text>
                <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>
                  {days.length === 0 ? 'Once' : `${days.length} ${days.length === 1 ? 'day' : 'days'}`}
                </Text>
              </View>
              <View style={styles.dayQuickActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="weekdays"
                  onPress={() => setAllDays([0, 1, 2, 3, 4])}
                  style={[
                    styles.quickDayButton,
                    { backgroundColor: days.length === 5 && [0, 1, 2, 3, 4].every((day) => days.includes(day)) ? colors.accent : colors.card },
                  ]}
                >
                  <Text style={[styles.quickDayText, { color: colors.foreground }]}>Weekdays</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="every-day"
                  onPress={() => setAllDays([0, 1, 2, 3, 4, 5, 6])}
                  style={[
                    styles.quickDayButton,
                    { backgroundColor: days.length === 7 ? colors.accent : colors.card },
                  ]}
                >
                  <Text style={[styles.quickDayText, { color: colors.foreground }]}>Every day</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="once"
                  onPress={() => setAllDays([])}
                  style={[
                    styles.quickDayButton,
                    { backgroundColor: days.length === 0 ? colors.accent : colors.card },
                  ]}
                >
                  <Text style={[styles.quickDayText, { color: colors.foreground }]}>Once</Text>
                </Pressable>
              </View>
              <View style={styles.dayRow}>
                {WEEKDAYS.map(({ short, name, day }) => {
                  const selected = days.includes(day);
                  return (
                    <Pressable
                      key={name}
                      accessibilityLabel={name}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      testID={`day-${day}`}
                      onPress={() => chooseDay(day)}
                      style={[
                        styles.dayButton,
                        {
                          backgroundColor: selected ? colors.primary : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.dayLetter, { color: selected ? colors.primaryForeground : colors.mutedForeground }]}>
                        {short}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {hasWeekend(days) ? (
              <View style={styles.formSection}>
                <View style={styles.fieldHeading}>
                  <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                    <Feather name="coffee" size={15} color={colors.primary} />
                  </View>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Weekend sleep-in</Text>
                  <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{sleepInMinutes ? formatSleepIn(sleepInMinutes) : 'Off'}</Text>
                </View>
                <View style={styles.dayQuickActions} accessibilityRole="radiogroup">
                  {[0, ...SLEEP_IN_OPTIONS].map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: sleepInMinutes === value }}
                      accessibilityLabel={value ? `Ring ${formatSleepIn(value).slice(1)} later on weekends` : 'Same time on weekends'}
                      testID={`sleep-in-${value}`}
                      onPress={() => { setSleepInMinutes(value); void Haptics.selectionAsync().catch(() => undefined); }}
                      style={[styles.quickDayButton, styles.snoozeChoice, {
                        backgroundColor: sleepInMinutes === value ? colors.accent : colors.card,
                        borderColor: sleepInMinutes === value ? colors.primary : colors.border,
                      }]}
                    >
                      <Text style={[styles.quickDayText, { color: colors.foreground }]}>{value ? formatSleepIn(value) : 'Off'}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.fieldHelp, { color: colors.mutedForeground, marginTop: 0 }]}>
                  {sleepInMinutes
                    ? `Saturday and Sunday at ${weekendTimeLabel}${days.some((day) => day < 5) ? '; weekdays stay as set' : ''}.`
                    : 'Ring later on Saturday and Sunday, without a second alarm.'}
                </Text>
              </View>
            ) : null}

            {Platform.OS !== 'ios' ? (
              <View style={styles.formSection}>
                <View style={styles.fieldHeading}>
                  <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                    <Feather name="sunrise" size={15} color={colors.primary} />
                  </View>
                  <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Gradual wake</Text>
                  <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{glowMinutes ? `${glowMinutes} min before` : 'Off'}</Text>
                </View>
                <View style={styles.dayQuickActions} accessibilityRole="radiogroup">
                  {GLOW_OPTIONS.map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: glowMinutes === value }}
                      accessibilityLabel={value === 0 ? 'No gradual wake' : `Start waking you gradually ${value} minutes before the alarm`}
                      testID={`glow-${value}`}
                      onPress={() => {
                        // Turning gradual wake on also eases the alarm in, so nothing jumps to full volume.
                        if (value > 0 && glowMinutes === 0 && rampSeconds === 0) setRampSeconds(60);
                        setGlowMinutes(value);
                        void Haptics.selectionAsync().catch(() => undefined);
                      }}
                      style={[styles.quickDayButton, styles.snoozeChoice, {
                        backgroundColor: glowMinutes === value ? colors.accent : colors.card,
                        borderColor: glowMinutes === value ? colors.primary : colors.border,
                      }]}
                    >
                      <Text style={[styles.quickDayText, { color: colors.foreground }]}>{value === 0 ? 'Off' : `${value} min`}</Text>
                    </Pressable>
                  ))}
                </View>
                {glowMinutes > 0 ? (
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: glowSound }}
                    accessibilityLabel="Soft surf sound before the alarm"
                    testID="glow-sound"
                    onPress={() => { setGlowSound(!glowSound); void Haptics.selectionAsync().catch(() => undefined); }}
                    style={styles.glowSoundRow}
                  >
                    <View style={[styles.glowSoundBox, { borderColor: glowSound ? colors.primary : colors.border, backgroundColor: glowSound ? colors.primary : 'transparent' }]}>
                      {glowSound ? <Feather name="check" size={13} color={colors.primaryForeground} /> : null}
                    </View>
                    <Text style={[styles.glowSoundText, { color: colors.foreground }]}>Soft surf sound in the last {Math.min(glowMinutes / 2, 10)} min</Text>
                  </Pressable>
                ) : null}
                <Text style={[styles.fieldHelp, { color: colors.mutedForeground }]}>
                  {glowMinutes === 0
                    ? 'Off: the alarm starts at its set time.'
                    : `From ${glowMinutes} minutes before, the screen glows from dark red to warm light${glowSound ? `, then soft surf fades in from silence for the last ${Math.min(glowMinutes / 2, 10)} minutes` : ''}. Your voice alarm then rings at the set time${rampSeconds ? ', easing in' : ''}. Leave the phone face up where you can see it. Tap the glow to stop it early; the alarm stays on. WakeWord doesn't track sleep stages: this simply wakes you slowly.`}
                </Text>
              </View>
            ) : null}

            <WeatherOption
              enabled={sayWeather}
              onChange={(next) => { setSayWeather(next); void Haptics.selectionAsync().catch(() => undefined); }}
              city={city}
              onCityChange={(next) => { setCity(next); void saveCity(next).catch(() => undefined); }}
              early={earlyMinutes}
              onEarlyChange={(next) => { setEarlyMinutes(next); void Haptics.selectionAsync().catch(() => undefined); }}
              silentReason={recordingUri
                ? 'It isn’t spoken when you use your own recording.'
                : voiceLanguage && !voiceLanguage.toLowerCase().startsWith('en') ? 'It’s only spoken with English voices.' : null}
            />

            <View style={styles.formSection}>
              <View style={styles.fieldHeading}>
                <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="volume-1" size={15} color={colors.primary} />
                </View>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Gentle start</Text>
                <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{rampLabel(rampSeconds)}</Text>
              </View>
              <View style={styles.dayQuickActions} accessibilityRole="radiogroup">
                {RAMP_OPTIONS.map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: rampSeconds === value }}
                    accessibilityLabel={value === 0 ? 'Full volume straight away' : `Fade up to full volume over ${rampLabel(value)}`}
                    testID={`ramp-${value}`}
                    onPress={() => { setRampSeconds(value); void Haptics.selectionAsync().catch(() => undefined); }}
                    style={[styles.quickDayButton, styles.snoozeChoice, {
                      backgroundColor: rampSeconds === value ? colors.accent : colors.card,
                      borderColor: rampSeconds === value ? colors.primary : colors.border,
                    }]}
                  >
                    <Text style={[styles.quickDayText, { color: colors.foreground }]}>{value === 0 ? 'Off' : rampLabel(value)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.fieldHelp, { color: colors.mutedForeground }]}>
                {rampSeconds === 0
                  ? 'Rings at your alarm volume from the first second.'
                  : `Starts quiet and reaches your full alarm volume after ${rampLabel(rampSeconds)}. Your phone's volume setting isn't changed.`}
                {Platform.OS === 'ios' ? ' Android only: the iPhone system alarm uses its own sound.' : ''}
              </Text>
            </View>

            <View style={styles.formSection}>
              <View style={styles.fieldHeading}>
                <View style={[styles.smallIcon, { backgroundColor: colors.accent }]}>
                  <Feather name="moon" size={15} color={colors.primary} />
                </View>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Snooze length</Text>
                <Text style={[styles.optionalText, { color: colors.mutedForeground }]}>{snoozeMinutes} min</Text>
              </View>
              <View style={styles.dayQuickActions} accessibilityRole="radiogroup">
                {[5, 10, 15].map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: snoozeMinutes === value }}
                    accessibilityLabel={`Snooze for ${value} minutes`}
                    testID={`snooze-${value}`}
                    onPress={() => { setSnoozeMinutes(value); void Haptics.selectionAsync().catch(() => undefined); }}
                    style={[styles.quickDayButton, styles.snoozeChoice, {
                      backgroundColor: snoozeMinutes === value ? colors.accent : colors.card,
                      borderColor: snoozeMinutes === value ? colors.primary : colors.border,
                    }]}
                  >
                    <Text style={[styles.quickDayText, { color: colors.foreground }]}>{value} min</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              testID="set-alarm"
              disabled={saving || phrase.trim().length === 0}
              onPress={() => void saveAlarm()}
              style={({ pressed }) => [
                styles.setAlarmButton,
                {
                  backgroundColor: colors.primary,
                  opacity: saving || phrase.trim().length === 0 ? 0.55 : pressed ? 0.88 : 1,
                  transform: [{ scale: pressed ? 0.99 : 1 }],
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <>
                  <Ionicons name={editingId ? 'checkmark-circle-outline' : 'alarm-outline'} size={20} color={colors.primaryForeground} />
                  <Text style={[styles.setAlarmText, { color: colors.primaryForeground }]}>
                    {editingId ? 'Update alarm' : 'Set alarm'}
                  </Text>
                  <Feather name="arrow-up-right" size={18} color={colors.primaryForeground} />
                </>
              )}
            </Pressable>
            {!saving && phrase.trim().length === 0 ? (
              <Text style={[styles.disabledHint, { color: colors.mutedForeground }]}>Add a wake-up phrase first, then set your alarm.</Text>
            ) : null}
            {editingId ? (
              <Pressable
                testID="cancel-edit"
                onPress={() => {
                  setEditingId(null);
                  setPhrase('');
                  setRecordingUri(undefined);
                  setDays([0, 1, 2, 3, 4]);
                  setSnoozeMinutes(5);
                  setRampSeconds(0);
                  setGlowMinutes(0);
                  setGlowSound(true);
                  setSayWeather(false);
                  setEarlyMinutes(0);
                  setSleepInMinutes(0);
                  setHour12(7);
                  setMinute(0);
                  setIsPM(false);
                  setVoiceMode('focused');
                  setVoiceId(undefined);
                  setVoiceLanguage(undefined);
                }}
                style={styles.cancelEdit}
              >
                <Text style={[styles.cancelEditText, { color: colors.mutedForeground }]}>Cancel editing</Text>
              </Pressable>
            ) : null}
            <Text style={[styles.deliveryNote, { color: colors.mutedForeground }]}>
              Android can speak when your alarm goes off, even if the app is in the background. Allow alarm and notification access when prompted.
            </Text>

            </View>

            {alarms.length === 0 ? alarmsSection : null}
            {alarms.length === 0 ? tonightCards : null}
            <View style={styles.footer}>
              <Feather name="shield" size={13} color={colors.mutedForeground} />
              <Text style={[styles.footerText, { color: colors.mutedForeground }]}>Online voices may send phrases to your speech provider.</Text>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>

      {statsOpen && !ringingAlarm ? <SleepStats onClose={() => setStatsOpen(false)} /> : null}

      {nightClockOpen && !ringingAlarm ? (
        <NightClock
          nextAlarmLabel={nextAlarm
            ? `Alarm ${formatClock(nextAlarm.part.hour, nextAlarm.part.minute)} ${nextAlarm.part.hour >= 12 ? 'PM' : 'AM'} · ${formatCountdown(nextAlarm.minutes)}`
            : null}
          onClose={() => setNightClockOpen(false)}
        />
      ) : null}

      {ringingAlarm ? (
        <View style={[styles.ringingScreen, { backgroundColor: colors.ringBackground, paddingTop: headerTop + (ringTight ? 10 : 20), paddingBottom: footerInset + (ringTight ? 10 : 20) }]}>
          <LinearGradient
            pointerEvents="none"
            colors={[colors.ringBackground, colors.ringBackground, colors.ringSurface]}
            locations={[0, 0.5, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.ringTop}>
            <View style={[styles.ringBrandMark, { backgroundColor: colors.ringSurface }]}>
              <Ionicons name="volume-high" size={18} color={colors.ringAccent} />
            </View>
            <Text style={[styles.ringBrand, { color: colors.ringMuted }]}>WAKEWORD</Text>
            <View style={[styles.ringLive, { backgroundColor: colors.ringSurface }]}>
              <View style={[styles.liveDot, { backgroundColor: colors.ringAccent }]} />
              <Text style={[styles.ringLiveText, { color: colors.ringText }]}>{ringingAlarm.isTest ? 'TEST RING' : isEarlyId(ringingAlarm.id) ? 'EARLY RING' : 'ALARM'}</Text>
            </View>
          </View>

          {/* Only this middle part gives way, by scrolling, when a phrase is long or text is large.
              Snooze and Stop below it must never be pushed off the screen. */}
          <ScrollView style={styles.ringMiddle} contentContainerStyle={styles.ringCenter} showsVerticalScrollIndicator={false}>
            {ringCompact ? null : <PulseMark color={colors.ringAccent} iconColor={colors.ringAccentForeground} />}
            <Text maxFontSizeMultiplier={1.3} style={[styles.ringKicker, { color: colors.ringAccent }]}>{timeGreeting(now.getHours()).toUpperCase()}</Text>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1} style={[styles.ringTime, { color: colors.ringText }]}>
              {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
            </Text>
            <Text maxFontSizeMultiplier={1.3} style={[styles.ringDate, { color: colors.ringMuted }]}>
              {now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </Text>
            <View style={[styles.ringPhraseCard, ringCompact && styles.ringPhraseCardCompact, { backgroundColor: colors.ringSurface, borderColor: colors.ringOutline }]}>
              <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} style={[styles.ringPhrase, ringPhraseSize, { color: colors.ringText }]}>“{ringingAlarm.phrase}”</Text>
              {isEarlyId(ringingAlarm.id) ? <Text testID="ring-early" maxFontSizeMultiplier={1.3} style={[styles.ringWeather, { color: colors.ringText }]}>Extra ring for rain or snow. Your {formatClock(ringingAlarm.hour, ringingAlarm.minute)} alarm is still on.</Text> : null}
              {ringWeather ? <Text testID="ring-weather" maxFontSizeMultiplier={1.3} style={[styles.ringWeather, { color: colors.ringText }]}>{ringWeather}</Text> : null}
              <View style={styles.speakingLine}>
                <Ionicons name={ringingAlarm.recordingUri ? 'mic' : 'volume-medium'} size={14} color={colors.ringAccent} />
                <Text maxFontSizeMultiplier={1.3} style={[styles.speakingText, { color: colors.ringMuted }]}>
                  {ringingAlarm.recordingUri ? 'Your recording · repeating' : `${getVoiceMode(ringingAlarm.voiceMode).label} voice · repeating`}
                </Text>
              </View>
            </View>
          </ScrollView>

          <View style={styles.ringActions}>
            {ringingAlarm.isTest ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Snooze ${ringSnoozeMinutes} minutes. Rings again at ${snoozeUntilLabel}`}
                testID="snooze-alarm"
                onPress={() => void snoozeAlarm()}
                style={({ pressed }) => [
                  styles.snoozeButton,
                  { borderColor: colors.ringOutline, backgroundColor: pressed ? colors.ringSurface : 'transparent' },
                ]}
              >
                <Feather name="clock" size={19} color={colors.ringText} />
                <Text maxFontSizeMultiplier={1.3} style={[styles.snoozeText, { color: colors.ringText }]}>Snooze {ringSnoozeMinutes} min</Text>
                <Text maxFontSizeMultiplier={1.3} style={[styles.snoozeUntil, { color: colors.ringMuted }]}>
                  until {snoozeUntilLabel}
                </Text>
              </Pressable>
            )}
            <HoldToStopButton
              key={ringingAlarm.id}
              testID="stop-alarm"
              accessibilityLabel={ringingAlarm.isTest ? 'End test ring' : 'I’m up. Stop the alarm'}
              label={ringingAlarm.isTest ? 'Hold to end test' : 'Hold — I’m up'}
              icon={ringingAlarm.isTest ? 'square' : 'sun'}
              color={colors.ringAccent}
              textColor={colors.ringAccentForeground}
              onComplete={() => void stopAlarm()}
            />
            {ringTight ? null : (
              <Text maxFontSizeMultiplier={1.3} style={[styles.ringFootnote, { color: colors.ringMuted }]}>
                {ringingAlarm.isTest
                  ? 'This is how your alarm will sound. Hold the button to end it; your saved alarms are not changed.'
                  : 'Hold the button for a moment to stop. A quick tap won’t switch it off.'}
              </Text>
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  safeArea: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  themeButton: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  themePanel: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: -14, marginBottom: 24 },
  themeTitle: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  swatchRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  swatchItem: { alignItems: 'center', gap: 6, minWidth: 64 },
  swatch: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatchLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, marginTop: 10 },
  segmentButton: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: 'transparent' },
  segmentText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  nextCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 22, padding: 18, marginBottom: 6 },
  nextEyebrow: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.1, opacity: 0.92 },
  nextTimeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 },
  nextTime: { fontFamily: 'Inter_700Bold', fontSize: 34, letterSpacing: -1 },
  nextPeriod: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  nextPhrase: { fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 2 },
  formTitle: { fontFamily: 'Inter_700Bold', fontSize: 21, letterSpacing: -0.5, marginTop: 34, marginBottom: 14 },
  ideaRow: { gap: 7, paddingTop: 10, paddingRight: 8 },
  ideaChip: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  ideaText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  disabledHint: { fontFamily: 'Inter_500Medium', fontSize: 12, textAlign: 'center', marginTop: 9 },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 22 },
  loadError: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  loadErrorText: { fontFamily: 'Inter_600SemiBold', fontSize: 17, textAlign: 'center' },
  retryButton: { borderRadius: 14, paddingHorizontal: 22, paddingVertical: 13 },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 30 },
  brandMark: { width: 29, height: 29, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: -0.5 },
  brandTag: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto', flexShrink: 1 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  brandTagText: { fontFamily: 'Inter_600SemiBold', fontSize: 9, letterSpacing: 0.8 },
  intro: { marginBottom: 22 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.25, marginBottom: 9 },
  heading: { fontFamily: 'Inter_700Bold', fontSize: 31, letterSpacing: -1.1, lineHeight: 37 },
  dateLine: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 8 },
  timeCard: { borderRadius: 25, padding: 21, marginBottom: 25, overflow: 'hidden' },
  timeCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionEyebrow: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.2 },
  timeHint: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 4 },
  timeIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  timePicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  timeUnit: { alignItems: 'center', width: 94 },
  stepButton: { width: 36, height: 24, alignItems: 'center', justifyContent: 'center' },
  clockDigit: { fontFamily: 'Inter_700Bold', fontSize: 57, lineHeight: 68, letterSpacing: -2.8, fontVariant: ['tabular-nums'] },
  clockColon: { fontFamily: 'Inter_500Medium', fontSize: 45, marginHorizontal: -3, marginTop: -2 },
  periodButton: { alignItems: 'center', flexDirection: 'row', gap: 2, paddingHorizontal: 9, height: 32, borderRadius: 10, marginLeft: 10, marginTop: 7 },
  periodText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  pickerHint: { fontFamily: 'Inter_400Regular', fontSize: 10, textAlign: 'center', marginTop: 5 },
  timeShortcuts: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 12 },
  timeShortcut: { minWidth: 82, minHeight: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  timeShortcutText: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  formSection: { marginBottom: 22 },
  napCard: { marginTop: 14, marginBottom: 8 },
  napActive: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  glowSoundRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  glowSoundBox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  glowSoundText: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  napChoices: { flexWrap: 'wrap', rowGap: 8 },
  napChoice: { width: '31.5%', alignItems: 'center', borderWidth: 1, paddingVertical: 9 },
  napEnds: { fontFamily: 'Inter_600SemiBold', fontSize: 15, flexShrink: 1 },
  optionWidget: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 13, minHeight: 68 },
  widgetIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  widgetTitle: { fontSize: 14, fontWeight: '700' },
  widgetDetail: { fontSize: 12, marginTop: 3 },
  recordingPanel: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 8 },
  fieldHeading: { flexDirection: 'row', alignItems: 'center', marginBottom: 11 },
  smallIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginRight: 9 },
  fieldLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 14, letterSpacing: -0.2 },
  optionalText: { fontFamily: 'Inter_500Medium', fontSize: 11, marginLeft: 'auto' },
  phraseInput: { borderWidth: 1, borderRadius: 15, paddingHorizontal: 15, paddingVertical: 14, minHeight: 51, fontFamily: 'Inter_500Medium', fontSize: 14 },
  fieldHelp: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 7, marginLeft: 2 },
  previewButton: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5, padding: 5 },
  previewText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  voiceOptions: { flexDirection: 'row', gap: 8 },
  voiceOption: { flex: 1, minHeight: 90, borderWidth: 1, borderRadius: 15, paddingHorizontal: 10, paddingTop: 12, paddingBottom: 10, position: 'relative' },
  voiceName: { fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 8 },
  voiceDetail: { fontFamily: 'Inter_400Regular', fontSize: 9, marginTop: 4 },
  voiceCheck: { position: 'absolute', right: 8, top: 8, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dayQuickActions: { flexDirection: 'row', gap: 7, marginBottom: 11 },
  quickDayButton: { borderRadius: 9, paddingHorizontal: 11, paddingVertical: 7 },
  quickDayText: { fontFamily: 'Inter_500Medium', fontSize: 10 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 7 },
  dayButton: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dayLetter: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  setAlarmButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 55, borderRadius: 17, marginTop: 2 },
  setAlarmText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  cancelEdit: { padding: 10, alignItems: 'center' },
  cancelEditText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  deliveryNote: { fontFamily: 'Inter_400Regular', fontSize: 10, textAlign: 'center', lineHeight: 15, marginTop: 11, marginHorizontal: 12 },
  alarmsHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 32, marginBottom: 13 },
  alarmsTitle: { fontFamily: 'Inter_700Bold', fontSize: 19, letterSpacing: -0.45 },
  alarmsSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 11, marginTop: 4 },
  alarmCount: { minWidth: 29, height: 29, paddingHorizontal: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  alarmCountText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  emptyAlarms: { borderWidth: 1, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 15 },
  emptyIcon: { width: 39, height: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  emptyCopy: { flex: 1 },
  emptyTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15, marginTop: 3 },
  alarmList: { gap: 10 },
  alarmCard: { borderWidth: 1, borderRadius: 17, paddingLeft: 15, paddingRight: 10, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  alarmDetails: { flex: 1, minWidth: 0, paddingRight: 8 },
  alarmTimeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  alarmTime: { fontFamily: 'Inter_700Bold', fontSize: 26, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  alarmPeriod: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  alarmStatus: { borderRadius: 6, marginLeft: 3, paddingHorizontal: 6, paddingVertical: 3 },
  alarmStatusText: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.6 },
  alarmPhrase: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 1 },
  alarmMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 },
  alarmRepeat: { fontFamily: 'Inter_400Regular', fontSize: 9 },
  metaDot: { width: 3, height: 3, borderRadius: 2, marginHorizontal: 1, backgroundColor: '#A4AAA4' },
  alarmActions: { alignItems: 'center', gap: 2, marginLeft: 4 },
  bedtimeCard: { borderWidth: 1, borderRadius: 18, padding: 15, marginTop: 12 },
  snoozeChoice: { flex: 1, alignItems: 'center', borderWidth: 1 },
  testButton: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
  testButtonText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  deleteButton: { paddingHorizontal: 12, paddingVertical: 8 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 22 },
  footerText: { fontFamily: 'Inter_400Regular', fontSize: 10 },
  ringingScreen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, paddingHorizontal: 25 },
  ringTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  ringBrandMark: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  ringBrand: { fontFamily: 'Inter_700Bold', fontSize: 12, letterSpacing: 1.4 },
  ringLive: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 6 },
  ringLiveText: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 1.1 },
  ringMiddle: { flex: 1 },
  ringCenter: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 8, paddingBottom: 16 },
  pulseWrap: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  pulseHalo: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 2 },
  pulseCore: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  ringKicker: { fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 2 },
  ringTime: { fontFamily: 'Inter_700Bold', fontSize: 76, letterSpacing: -3, lineHeight: 84, marginTop: 4, fontVariant: ['tabular-nums'] },
  ringPhraseCard: { width: '100%', borderRadius: 26, borderWidth: 1, alignItems: 'center', paddingVertical: 24, paddingHorizontal: 22, marginTop: 26 },
  ringPhraseCardCompact: { paddingVertical: 16, marginTop: 16 },
  ringPhraseMedium: { fontSize: 27, lineHeight: 34 },
  ringPhraseLong: { fontSize: 23, lineHeight: 30 },
  ringWeather: { fontFamily: 'Inter_500Medium', fontSize: 16, textAlign: 'center', marginTop: 12 },
  ringPhrase: { fontFamily: 'Inter_700Bold', fontSize: 30, lineHeight: 38, letterSpacing: -0.6, textAlign: 'center' },
  speakingLine: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 16 },
  speakingText: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  ringDate: { fontFamily: 'Inter_500Medium', fontSize: 14, marginTop: 2 },
  ringActions: { alignItems: 'center', gap: 12 },
  snoozeButton: { width: '100%', height: 58, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: 18 },
  snoozeText: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  snoozeUntil: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  stopButton: { width: '100%', height: 68, flexDirection: 'row', gap: 11, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  stopText: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  ringFootnote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 2, marginBottom: 4 },
});


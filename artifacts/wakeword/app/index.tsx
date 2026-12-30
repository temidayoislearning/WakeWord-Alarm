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
  Animated,
  AppState,
  AppStateStatus,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useColors } from '@/hooks/useColors';
import { useScreenInsets } from '@/hooks/useScreenInsets';
import { AlarmEditor } from '@/components/AlarmEditor';
import { AlarmsTab, type NextAlarm } from '@/components/AlarmsTab';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { HoldToStopButton } from '@/components/HoldToStopButton';
import { NightClock } from '@/components/NightClock';
import { SleepStats } from '@/components/SleepStats';
import { SleepTab } from '@/components/SleepTab';
import { TabBar, type Tab } from '@/components/TabBar';
import { clockLabel, DEFAULT_VOICE, draftOf, formatClock, formatCountdown, minutesUntil, newDraft, nextNaturalVoice, speakerOf, timeGreeting, type AlarmDraft, type WakeAlarm } from '@/lib/alarm';
import { prepareNaturalVoice, refreshNaturalVoices } from '@/lib/naturalVoices';
import { languageOf, napWords } from '@/lib/language';
import { getVoiceMode, speakWithVoiceMode } from '@/lib/voiceModes';
import { baseAlarmId, hasWeekend, partForId, schedulingParts } from '@/lib/sleepIn';
import { earlyId, isEarlyId, nextRing, refreshEarlyRings, withoutEarly, type EarlyRing } from '@/lib/earlyRing';
import { fetchWeatherLine, loadCity, saveCity, syncCity, type City } from '@/lib/weather';
import { recordBedtime, recordRing, recordSnooze, recordStop } from '@/lib/sleepLog';
import { loadNap, NAP_ID, saveNap, type Nap } from '@/lib/nap';
import { NAP_PHRASE } from '@/lib/phrases';
import { nextBedtime, rescheduleBedtimeReminders } from '@/lib/bedtimeReminders';
import { cancelWakeAlarmNative, cancelWakeAlarmNotifications, scheduleWakeAlarm } from '@/lib/alarmNotifications';
import { acknowledgeDismissedOneTimeAlarms, cancelNativeAlarm, getDismissedOneTimeAlarms, getRingingAlarm, openNativeAlarmSettings, restoreNativeAlarms, setNavigationBar, setRingOverLockScreen, snoozeNativeAlarm, startNativeAlarmAudio, stopNativeRinging, syncNativeAlarmAudioSettings, type RingingAlarm } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

const STORAGE_KEY = 'wakeword.alarms.v1';
/** When each alarm last began to ring. */
const RANG_KEY = 'wakeword.rang.v1';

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
  const insets = useScreenInsets();
  const [tab, setTab] = useState<Tab>('alarms');
  /** The alarm editor: open with a saved alarm, or with `alarm: null` for a new one. */
  const [editing, setEditing] = useState<{ alarm: WakeAlarm | null; draft: AlarmDraft } | null>(null);
  /** Something to tell the user, with a way to the phone's alarm settings where that would help. */
  const [notice, setNotice] = useState<{ title: string; detail: string; settings?: boolean } | null>(null);
  const [alarms, setAlarms] = useState<WakeAlarm[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(new Date());
  const [nightClockOpen, setNightClockOpen] = useState(false);
  const [nap, setNap] = useState<Nap | null>(null);
  const napRef = useRef<Nap | null>(null);
  const napRungRef = useRef(false);
  const { height: windowHeight } = useWindowDimensions();

  const [cityLoaded, setCityLoaded] = useState(false);
  const [earlyRings, setEarlyRings] = useState<EarlyRing[]>([]);
  const earlyRingsRef = useRef<EarlyRing[]>([]);
  const [city, setCity] = useState<City | null>(null);
  const [ringWeather, setRingWeather] = useState<string | null>(null);
  const [bedtimeHours, setBedtimeHours] = useState<number | null>(null);
  const [bedtimeBlocked, setBedtimeBlocked] = useState(false);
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
  // Dark screens stay dark right down to the edge.
  const darkScreen = isRinging || nightClockOpen || colors.isDark;
  useEffect(() => { void setNavigationBar(darkScreen).catch(() => undefined); }, [darkScreen]);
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
      const rang = await AsyncStorage.getItem(RANG_KEY).then((saved) => JSON.parse(saved ?? '{}') as Record<string, number>).catch(() => ({}));
      ringStartedRef.current = { ...rang, ...ringStartedRef.current };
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
    // Kept for the next run of the app too: closed and opened again within the minute, it must not ring twice.
    void AsyncStorage.setItem(RANG_KEY, JSON.stringify(ringStartedRef.current)).catch(() => undefined);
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
  const napVoiceFrom = () => alarmsRef.current.find((item) => item.enabled) ?? alarmsRef.current[0];
  const napRingAlarm = (current: Nap): WakeAlarm => {
    const voiceFrom = napVoiceFrom();
    // If its words aren't in the alarm's language, neither is its voice: English words get an English one.
    const sameLanguage = !voiceFrom || languageOf(voiceFrom) === (current.language ?? 'en');
    const end = new Date(current.endsAt);
    return {
      id: NAP_ID, hour: end.getHours(), minute: end.getMinutes(), phrase: current.phrase ?? NAP_PHRASE, language: current.language, days: [], enabled: true, notificationIds: [],
      naturalVoice: nextNaturalVoice(sameLanguage ? voiceFrom : undefined), pace: voiceFrom?.pace, voiceMode: voiceFrom?.voiceMode ?? DEFAULT_VOICE, snoozeMinutes: 5,
      ...(sameLanguage ? { voiceId: voiceFrom?.voiceId, voiceLanguage: voiceFrom?.voiceLanguage } : {}),
    };
  };

  const updateNap = (next: Nap | null) => {
    napRef.current = next;
    setNap(next);
    void saveNap(next).catch(() => undefined);
  };

  const startNap = async (minutes: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    const voiceFrom = napVoiceFrom();
    const language = voiceFrom ? languageOf(voiceFrom) : 'en';
    const words = language === 'en' ? null : await napWords(language);
    const next: Nap = { endsAt: Date.now() + minutes * 60 * 1000, minutes, ...(words ? { phrase: words, language } : {}) };
    napRungRef.current = false;
    updateNap(next);
    const ring = napRingAlarm(next);
    void prepareNaturalVoice(ring);
    await syncNativeAlarmAudioSettings(ring).catch(() => undefined);
    const scheduled = Platform.OS === 'web' ? false : await snoozeNativeAlarm(NAP_ID, ring.phrase, minutes).catch(() => false);
    if (scheduled || Platform.OS === 'web') return;
    // No native alarm here (older iPhone, or exact alarms not allowed): fall back to a notification.
    try {
      const permission = await Notifications.getPermissionsAsync();
      const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!granted) return;
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: { title: 'Nap over', body: ring.phrase, sound: 'default', data: { alarmId: NAP_ID } },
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

  const cancelAlarmReminders = async (alarm: WakeAlarm) => {
    if (alarm.notificationIds.length) await cancelWakeAlarmNotifications(alarm.notificationIds);
    await cancelWakeAlarmNative(alarm.id);
  };

  const saveAlarm = async (draft: AlarmDraft) => {
    if (saving) return;
    setSaving(true);
    try {
      const id = editing?.alarm?.id ?? makeId();
      const previous = alarms.find((alarm) => alarm.id === id);
      if (previous) await cancelAlarmReminders(previous);

      const alarm: WakeAlarm = {
        ...draft,
        id,
        phrase: draft.phrase.trim(),
        days: [...draft.days].sort(),
        sleepInMinutes: hasWeekend(draft.days) ? draft.sleepInMinutes : 0,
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
      void prepareNaturalVoice(alarm);

      const savedAlarm = { ...alarm, notificationIds: notificationResult.notificationIds };
      const next = previous
        ? alarms.map((item) => (item.id === id ? savedAlarm : item))
        : [...alarms, savedAlarm];
      await persistAlarms(next);
      setEditing(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if ((!notificationResult.notificationsAllowed || notificationResult.nativeAlarmReason) && Platform.OS !== 'web') {
        setNotice({
          title: 'Alarm saved',
          detail: notificationResult.nativeAlarmReason ?? 'Allow alarm access in Settings for reliable alerts while WakeWord is closed. Without it, the alarm can only ring while the app is open.',
          settings: true,
        });
      }
    } catch {
      setNotice({ title: 'Couldn’t save alarm', detail: 'Your alarm was not saved. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  /** Rings the alarm as it stands in the editor, saved or not. Changes nothing that is saved. */
  const testRing = async (draft: AlarmDraft) => {
    // The first time, a natural voice needs a moment. A test in the backup voice would be misleading.
    await prepareNaturalVoice(draft);
    if (ringingRef.current) return;
    startRinging({ ...draft, phrase: draft.phrase.trim(), id: `test-${editing?.alarm?.id ?? 'new'}`, enabled: true, notificationIds: [], isTest: true });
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
      if (warning && Platform.OS !== 'web') setNotice({ title: 'Alarm access needed', detail: warning, settings: true });
    } catch {
      setNotice({ title: 'Couldn’t update alarm', detail: 'Please try switching it again.' });
    }
  };

  const removeAlarm = async (alarm: WakeAlarm) => {
    try {
      await cancelAlarmReminders(alarm);
      await persistAlarms(alarms.filter((item) => item.id !== alarm.id));
      setEditing(null);
    } catch {
      setNotice({ title: 'Couldn’t delete alarm', detail: 'Please try again.' });
    }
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

  // Natural voices are made ahead of time, never while something rings. This fills in any clip that
  // is missing, a few seconds after opening so that a ringing alarm shows itself first.
  const voiceKey = JSON.stringify([...alarms.map((a) => [a.phrase, a.naturalVoice ?? null, a.recordingUri ?? null, a.language ?? null, a.pace ?? null]), nap ? 'nap' : null]);
  useEffect(() => {
    if (!loaded || isRinging) return;
    const timer = setTimeout(() => {
      void refreshNaturalVoices([...alarmsRef.current, ...(napRef.current ? [napRingAlarm(napRef.current)] : [])]);
    }, 3000);
    return () => clearTimeout(timer);
  }, [loaded, isRinging, voiceKey]);

  const chooseBedtime = (hours: number | null) => {
    setBedtimeHours(hours);
    void AsyncStorage.setItem('wakeword.bedtime.v1', JSON.stringify({ hours })).catch(() => undefined);
  };

  const ringSnoozeMinutes = ringingAlarm?.snoozeMinutes ?? 5;
  const snoozeUntil = new Date(now.getTime() + ringSnoozeMinutes * 60000);
  const snoozeUntilLabel = formatClock(snoozeUntil.getHours(), snoozeUntil.getMinutes());
  const { top: headerTop, bottom: footerInset } = insets;
  // How much the ring screen can show. Whatever the size, Snooze and Stop stay on it.
  const ringRoom = windowHeight - headerTop - footerInset;
  const ringCompact = ringRoom < 760;
  const ringTight = ringRoom < 620;
  const ringPhraseLength = ringingAlarm?.phrase.length ?? 0;
  const ringPhraseSize = ringPhraseLength > 40 ? styles.ringPhraseLong : ringPhraseLength > 24 ? styles.ringPhraseMedium : null;

  const nextAlarm = alarms
    .filter((alarm) => alarm.enabled)
    .flatMap((alarm) => schedulingParts(alarm).map((part) => ({ alarm, part, minutes: minutesUntil(part, now) })))
    .filter((item): item is NextAlarm => item.minutes !== null)
    .sort((first, second) => first.minutes - second.minutes)[0];
  const nextAlarmTime = nextAlarm ? clockLabel(nextAlarm.part.hour, nextAlarm.part.minute) : null;

  const openEditor = (alarm: WakeAlarm | null) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setEditing({ alarm, draft: alarm ? draftOf(alarm) : newDraft(alarms[alarms.length - 1]) });
  };

  const openNightClock = () => {
    setNightClockOpen(true);
    void recordBedtime();
  };

  // Android's Back button leads home before it leaves the app. The editor and night clock handle their own.
  useEffect(() => {
    if ((tab === 'alarms' && !notice) || isRinging) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (notice) setNotice(null);
      else setTab('alarms');
      return true;
    });
    return () => subscription.remove();
  }, [tab, notice, isRinging]);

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
      {/* While the alarm rings, screen readers skip all of this and go straight to the ring screen. */}
      <View style={styles.shown} collapsable={false} importantForAccessibility={isRinging ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={isRinging}>
        {loadError ? (
          <View style={styles.loadError}>
            <Ionicons name="alert-circle-outline" size={30} color={colors.destructive} />
            <Text style={[styles.loadErrorText, { color: colors.foreground }]}>
              Your saved alarms couldn’t be loaded.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void loadAlarms()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
              <Text style={[styles.retryText, { color: colors.primaryForeground }]}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <View style={editing ? styles.hidden : styles.shown}>
            <View style={tab === 'alarms' ? styles.shown : styles.hidden}>
              <AlarmsTab
                alarms={alarms}
                next={nextAlarm}
                earlyRings={earlyRings}
                nap={nap}
                now={now}
                onNew={() => openEditor(null)}
                onEdit={openEditor}
                onToggle={(alarm, enabled) => void toggleAlarm(alarm, enabled)}
                onCancelNap={() => void cancelNap()}
              />
            </View>
            {/* Hidden, never unmounted, behind the other tabs: its wind-down sound must play on. */}
            <View style={tab === 'sleep' ? styles.shown : styles.hidden}>
              <SleepTab
                nextAlarmLabel={nextAlarm ? `${nextAlarmTime}, ${formatCountdown(nextAlarm.minutes)}` : null}
                now={now}
                nap={nap}
                onStartNap={(minutes) => void startNap(minutes)}
                onCancelNap={() => void cancelNap()}
                bedtimeHours={bedtimeHours}
                bedtimeBlocked={bedtimeBlocked}
                nextReminder={bedtimeHours ? nextBedtime(alarms.flatMap((alarm) => schedulingParts(alarm)), bedtimeHours, now) : null}
                onBedtimeChange={chooseBedtime}
                alarmRinging={isRinging}
                onOpenNightClock={openNightClock}
              />
            </View>
            {/* Read afresh each time it is opened, and after a ring. */}
            <View style={tab === 'mornings' ? styles.shown : styles.hidden}>{tab === 'mornings' && !ringingAlarm ? <SleepStats /> : null}</View>
            <TabBar value={tab} onChange={setTab} />
          </View>
        )}

        {editing ? (
          <AlarmEditor
            key={editing.alarm?.id ?? 'new'}
            alarm={editing.alarm}
            initial={editing.draft}
            now={now}
            saving={saving}
            covered={isRinging}
            city={city}
            languagesInUse={alarms.map(languageOf)}
            onCityChange={(next) => { setCity(next); void saveCity(next).catch(() => undefined); }}
            onSave={(draft) => void saveAlarm(draft)}
            onTest={testRing}
            onDelete={(alarm) => void removeAlarm(alarm)}
            onClose={() => setEditing(null)}
          />
        ) : null}

        {nightClockOpen && !ringingAlarm ? (
          <NightClock
            nextAlarmLabel={nextAlarm ? `Alarm ${nextAlarmTime} · ${formatCountdown(nextAlarm.minutes)}` : null}
            onClose={() => setNightClockOpen(false)}
          />
        ) : null}

        {notice ? (
          <ConfirmSheet title={notice.title} detail={notice.detail} confirm={notice.settings ? 'Open settings' : 'OK'} cancel={notice.settings ? 'Later' : undefined}
            onConfirm={() => { setNotice(null); if (notice.settings) void openNativeAlarmSettings(); }} onDismiss={() => setNotice(null)} />
        ) : null}
      </View>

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
                  {speakerOf(ringingAlarm)} · repeating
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
  shown: { flex: 1 },
  hidden: { display: 'none' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadError: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  loadErrorText: { fontFamily: 'Inter_600SemiBold', fontSize: 17, textAlign: 'center' },
  retryButton: { borderRadius: 14, paddingHorizontal: 22, paddingVertical: 13 },
  retryText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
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
  ringFootnote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 2, marginBottom: 4 },
});


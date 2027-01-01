const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

const withWakeWordAndroidAlarmManifest = (config) =>
  withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults;
    // Android 11+ requires package visibility for text-to-speech engines.
    manifest.manifest.queries = manifest.manifest.queries ?? [];
    manifest.manifest.queries.push({ intent: [{ action: [{ $: { 'android:name': 'android.intent.action.TTS_SERVICE' } }] }] });
    const permissions = manifest.manifest['uses-permission'] ?? [];
    const requiredPermissions = [
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.USE_EXACT_ALARM',
      'android.permission.WAKE_LOCK',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.VIBRATE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_SYSTEM_EXEMPTED', // ringing alarms
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', // wind-down sounds
    ];
    for (const name of requiredPermissions) {
      if (!permissions.some((item) => item.$['android:name'] === name)) {
        permissions.push({ $: { 'android:name': name } });
      }
    }
    // Android 13+ grants USE_EXACT_ALARM automatically to alarm-clock apps, so users
    // don't have to find the "Alarms & reminders" setting. Older versions still use
    // SCHEDULE_EXACT_ALARM, which Android 12L and below grant by default.
    const scheduleExact = permissions.find((item) => item.$['android:name'] === 'android.permission.SCHEDULE_EXACT_ALARM');
    if (scheduleExact) scheduleExact.$['android:maxSdkVersion'] = '32';
    manifest.manifest['uses-permission'] = permissions;

    const application = manifest.manifest.application?.[0];
    if (!application) return mod;
    application.service = application.service ?? [];
    if (!application.service.some((service) => service.$?.['android:name'] === 'expo.modules.wakewordalarms.WakeWordAlarmAudioService')) {
      application.service.push({ $: {
        'android:name': 'expo.modules.wakewordalarms.WakeWordAlarmAudioService',
        'android:exported': 'false',
        'android:foregroundServiceType': 'systemExempted|mediaPlayback',
      } });
    }
    // Silent sunrise glow before an alarm. Only this small screen may appear over the lock
    // screen; it shows no alarms or settings, just the glow and the alarm time.
    application.activity = application.activity ?? [];
    if (!application.activity.some((activity) => activity.$?.['android:name'] === 'expo.modules.wakewordalarms.SunriseGlowActivity')) {
      application.activity.push({ $: {
        'android:name': 'expo.modules.wakewordalarms.SunriseGlowActivity',
        'android:exported': 'false',
        'android:showWhenLocked': 'true',
        'android:turnScreenOn': 'true',
        'android:excludeFromRecents': 'true',
        'android:taskAffinity': '',
        'android:launchMode': 'singleInstance',
        'android:screenOrientation': 'portrait',
        'android:theme': '@android:style/Theme.Black.NoTitleBar.Fullscreen',
      } });
    }
    // Google's translator would start with the app, so also whenever an alarm rings. Translate.kt
    // starts it instead, the first time someone picks another language.
    manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    application.provider = application.provider ?? [];
    if (!application.provider.some((provider) => provider.$?.['android:name'] === 'com.google.mlkit.common.internal.MlKitInitProvider')) {
      application.provider.push({ $: {
        'android:name': 'com.google.mlkit.common.internal.MlKitInitProvider',
        'android:authorities': '${applicationId}.mlkitinitprovider',
        'tools:node': 'remove',
      } });
    }
    application.receiver = application.receiver ?? [];
    const receivers = [
      {
        name: 'expo.modules.wakewordalarms.WakeWordAlarmReceiver',
        exported: 'false',
      },
      {
        name: 'expo.modules.wakewordalarms.WakeWordAlarmBootReceiver',
        exported: 'false',
        filter: [{ action: [
          { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
          { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
          { $: { 'android:name': 'android.intent.action.TIME_SET' } },
          { $: { 'android:name': 'android.intent.action.TIMEZONE_CHANGED' } },
          { $: { 'android:name': 'android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED' } },
        ] }],
      },
    ];
    for (const item of receivers) {
      const existing = application.receiver.find((receiver) => receiver.$?.['android:name'] === item.name);
      if (!existing) {
        const { filter, ...attributes } = item;
        const receiver = {
          $: { 'android:name': attributes.name, 'android:exported': attributes.exported },
        };
        if (filter) receiver['intent-filter'] = filter;
        application.receiver.push(receiver);
      }
    }
    return mod;
  });

const withWakeWordIOSAlarmUsage = (config) =>
  withInfoPlist(config, (mod) => {
    mod.modResults.NSAlarmKitUsageDescription =
      'WakeWord uses AlarmKit to show reliable alarms on your Lock Screen.';
    mod.modResults.NSSupportsLiveActivities = true;
    return mod;
  });

module.exports = function withWakeWordNativeAlarms(config) {
  return withWakeWordIOSAlarmUsage(withWakeWordAndroidAlarmManifest(config));
};

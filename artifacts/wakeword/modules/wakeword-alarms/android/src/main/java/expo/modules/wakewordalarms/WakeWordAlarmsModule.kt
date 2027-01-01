package expo.modules.wakewordalarms

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.WindowInsetsControllerCompat
import expo.modules.kotlin.Promise
import android.speech.tts.TextToSpeech
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Calendar

class WakeWordAlarmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WakeWordAlarms")

    OnActivityEntersBackground {
      appContext.reactContext?.let { keepAlarmsArmed(it, leavingApp = true) }
    }

    AsyncFunction("scheduleAlarm") { input: Map<String, Any?> ->
      val context = appContext.reactContext ?: throw Exception("App context is unavailable")
      val id = input["id"] as? String ?: throw Exception("Alarm ID is required")
      val hour = (input["hour"] as? Number)?.toInt() ?: throw Exception("Alarm hour is required")
      val minute = (input["minute"] as? Number)?.toInt() ?: throw Exception("Alarm minute is required")
      val phrase = input["phrase"] as? String ?: "Wake up"
      val days = (input["days"] as? List<*>)?.mapNotNull { (it as? Number)?.toInt() } ?: emptyList()
      val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val normalizedDays = days.distinct().filter { it in 0..6 }.sorted()
      val allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()
      synchronized(alarmsLock) {
        cancelStored(context, id)
        clearDismissedMarker(context, id)
        saveAudioSettings(context, id, input)
        persist(context, id, hour, minute, phrase, normalizedDays, if (normalizedDays.isEmpty()) nextOccurrence(System.currentTimeMillis(), hour, minute, -1) else 0L)
        val records = if (normalizedDays.isEmpty()) listOf(-1) else normalizedDays
        val now = System.currentTimeMillis()
        if (allowed) for (day in records) {
          val triggerAt = nextOccurrence(now, hour, minute, day)
          val requestCode = stableRequestCode(id, day)
          val fire = Intent(context, WakeWordAlarmReceiver::class.java).apply {
            action = "${context.packageName}.WAKEWORD_ALARM"
            data = Uri.parse("wakeword-alarm://$id/$day")
            putExtra("alarmId", id)
            putExtra("phrase", phrase)
            putExtra("hour", hour)
            putExtra("minute", minute)
            putExtra("day", day)
          }
          val pending = PendingIntent.getBroadcast(
            context,
            requestCode,
            fire,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
          )
          val show = PendingIntent.getActivity(
            context,
            requestCode + 1,
            ringIntent(context, id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
          )
          armAlarm(manager, id, triggerAt, show, pending)
        }
      }
      if (!allowed) {
        return@AsyncFunction mapOf(
          "available" to true,
          "scheduled" to false,
          "permissionGranted" to false,
          "platform" to "android",
          "reason" to "Allow alarms and reminders in Android Settings to schedule an exact alarm."
        )
      }
      keepAlarmsArmed(context)
      val fullScreenAllowed = Build.VERSION.SDK_INT < 34 ||
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).canUseFullScreenIntent()
      mapOf(
        "available" to true,
        "scheduled" to true,
        "permissionGranted" to true,
        "platform" to "android",
        "reason" to when {
          (context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager).getStreamVolume(android.media.AudioManager.STREAM_ALARM) == 0 ->
            "The alarm is scheduled, but your phone's alarm volume is turned all the way down, so it will be silent. Raise it in Sound settings."
          !fullScreenAllowed -> "The alarm is scheduled, but Android full-screen access is off. Enable it for WakeWord to open its spoken alarm over the lock screen."
          else -> null
        }
      )
    }

    AsyncFunction("getAccentVoices") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(emptyList<Map<String, Any>>())
      } else {
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        val done = java.util.concurrent.atomic.AtomicBoolean(false)
        var engine: TextToSpeech? = null
        handler.postDelayed({
          if (done.compareAndSet(false, true)) {
            promise.resolve(emptyList<Map<String, String>>())
            engine?.shutdown()
          }
        }, 8000)
        engine = TextToSpeech(context) { status ->
          handler.post {
            if (done.compareAndSet(false, true)) {
              val choices = if (status == TextToSpeech.SUCCESS) {
                // Every language the phone's speech engine has, not just English. Names come from
                // Android so they are correct for any language without a hand-written list.
                engine?.voices?.filter {
                  it.locale.language.isNotBlank() && (it.isNetworkConnectionRequired || it.features?.contains("notInstalled") != true)
                }?.sortedWith(compareBy({ it.locale.toLanguageTag() }, { -it.quality }, { it.name }))
                  ?.map {
                    mapOf(
                      "id" to it.name,
                      "language" to it.locale.toLanguageTag(),
                      "requiresNetwork" to it.isNetworkConnectionRequired,
                      "quality" to it.quality,
                      "languageName" to it.locale.getDisplayLanguage(java.util.Locale.ENGLISH),
                      "nativeLanguageName" to it.locale.getDisplayLanguage(it.locale),
                      "regionName" to it.locale.getDisplayCountry(java.util.Locale.ENGLISH)
                    )
                  } ?: emptyList()
              } else emptyList()
              promise.resolve(choices)
              engine?.shutdown()
            }
          }
        }
      }
    }

    AsyncFunction("syncAlarmAudioSettings") { input: Map<String, Any?> ->
      val context = appContext.reactContext ?: return@AsyncFunction
      val id = input["id"] as? String ?: return@AsyncFunction
      saveAudioSettings(context, id, input)
    }

    // Natural voices: make the clip for an alarm ahead of time. Resolves to its file, or null if
    // this phone can't make it (the alarm then uses the phone's own voice).
    AsyncFunction("makeNaturalVoice") { phrase: String, spoken: String, voice: Int, language: String?, pace: String?, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) promise.resolve(null)
      else NaturalVoice.make(context, NaturalVoice.Words(phrase, voice, language, relaxed = pace != "normal"), spoken) { clip -> promise.resolve(clip?.let { Uri.fromFile(it).toString() }) }
    }

    AsyncFunction("keepNaturalVoices") { wanted: List<Map<String, Any?>> ->
      val context = appContext.reactContext ?: return@AsyncFunction
      NaturalVoice.keepOnly(context, wanted.mapNotNull { item ->
        val phrase = item["phrase"] as? String ?: return@mapNotNull null
        val voice = (item["voice"] as? Number)?.toInt() ?: return@mapNotNull null
        NaturalVoice.Words(phrase, voice, item["language"] as? String, relaxed = item["pace"] != "normal")
      })
    }

    // Another language (Translate.kt). A ringing alarm never asks for these: it says what was saved.
    AsyncFunction("identifyLanguage") { text: String, likely: List<String>, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) promise.resolve(null) else Translate.identify(context, text, likely) { promise.resolve(it) }
    }

    AsyncFunction("translate") { text: String, to: String, fetch: String, keep: List<String>, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) promise.resolve(mapOf("problem" to "failed")) else Translate.translate(context, text, to, fetch, keep) { promise.resolve(it) }
    }

    AsyncFunction("startAlarmAudio") { input: Map<String, Any?> ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val id = input["id"] as? String ?: return@AsyncFunction false
      val phrase = input["phrase"] as? String ?: "Wake up"
      try {
        startWakeWordAudio(context, id, phrase, input["voiceMode"] as? String, input["recordingUri"] as? String, input["voiceId"] as? String, input["voiceLanguage"] as? String, ((input["rampSeconds"] as? Number)?.toInt() ?: 0).coerceIn(0, 300), input["sayWeather"] as? Boolean ?: false, (input["naturalVoice"] as? Number)?.toInt() ?: -1, input["language"] as? String, input["pace"] as? String)
        true
      } catch (_: Exception) { false }
    }

    AsyncFunction("getDismissedOneTimeAlarms") {
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<String>()
      context.getSharedPreferences("wakeword-dismissed-alarms", Context.MODE_PRIVATE)
        .getStringSet("ids", emptySet())?.toList() ?: emptyList<String>()
    }

    AsyncFunction("acknowledgeDismissedOneTimeAlarms") { ids: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction
      val prefs = context.getSharedPreferences("wakeword-dismissed-alarms", Context.MODE_PRIVATE)
      val remaining = prefs.getStringSet("ids", emptySet())?.toMutableSet() ?: mutableSetOf()
      remaining.removeAll(ids.toSet())
      prefs.edit().putStringSet("ids", remaining).apply()
    }

    AsyncFunction("setRingOverLockScreen") { on: Boolean ->
      RingOverLockScreenListener.requestedByApp = on
      val activity = appContext.currentActivity ?: RingOverLockScreenListener.activity ?: return@AsyncFunction
      activity.runOnUiThread { applyRingOverLockScreen(activity, on) }
    }

    AsyncFunction("setWeatherLocation") { latitude: Double?, longitude: Double? ->
      val context = appContext.reactContext ?: return@AsyncFunction
      WeatherLine.saveLocation(context, latitude, longitude)
    }

    // Phones with navigation buttons put them on a strip that follows the phone's light or dark style, not
    // the app's: a bright bar under the ring screen at night. This makes the strip see-through. It isn't
    // hidden on the night clock, because then Android covers the clock with "Viewing full screen".
    AsyncFunction("setNavigationBar") { darkScreen: Boolean ->
      val activity = appContext.currentActivity ?: RingOverLockScreenListener.activity ?: return@AsyncFunction
      activity.runOnUiThread {
        val window = activity.window
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
        // Android 7 can only draw white buttons, so a light screen keeps a dark strip behind them.
        @Suppress("DEPRECATION")
        window.navigationBarColor = if (darkScreen || Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Color.TRANSPARENT else 0x801B1B1B.toInt()
        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightNavigationBars = !darkScreen
      }
    }

    // Night clock: keep the screen on and dim this window only. The phone's own brightness
    // setting is untouched, and leaving the window restores it automatically.
    AsyncFunction("setNightScreen") { on: Boolean, brightness: Double? ->
      val activity = appContext.currentActivity ?: return@AsyncFunction
      activity.runOnUiThread {
        val window = activity.window
        if (on) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.attributes = window.attributes.apply {
          screenBrightness = if (on && brightness != null) brightness.toFloat().coerceIn(0.01f, 1f)
            else android.view.WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        }
      }
    }

    AsyncFunction("cancelAlarm") { id: String ->
      val context = appContext.reactContext ?: return@AsyncFunction
      cancelStored(context, id)
      if (isGlowId(id)) endSunriseGlow(context, id.removeSuffix("~glow"))
    }

    AsyncFunction("snoozeAlarm") { id: String, phrase: String, minutes: Int? ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) return@AsyncFunction false
      // Snooze length is chosen per alarm (5, 10 or 15 min); older callers send none and get 5.
      val snoozeMinutes = (minutes ?: 5).coerceIn(1, 180) // up to 180 so a 90-minute nap fits
      scheduleSnoozeAt(context, id, phrase, System.currentTimeMillis() + snoozeMinutes * 60 * 1000L)
      true
    }

    AsyncFunction("restoreAlarms") {
      appContext.reactContext?.let {
        restoreAlarms(it, graceMs = 2 * 60_000L)
        keepAlarmsArmed(it)
      }
    }

    AsyncFunction("getRingingAlarm") {
      appContext.reactContext?.let { Ringing.current(it) }
    }

    AsyncFunction("stopRinging") { id: String ->
      val context = appContext.reactContext ?: return@AsyncFunction
      if (WakeWordAlarmAudioService.currentAlarmId == id) {
        context.stopService(Intent(context, WakeWordAlarmAudioService::class.java))
      }
      Ringing.ended(context, id)
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
      manager.cancel(id.hashCode())
    }

    AsyncFunction("requestAlarmPermission") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (!manager.canScheduleExactAlarms()) {
          context.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          })
          return@AsyncFunction false
        }
      }
      true
    }

    AsyncFunction("openAlarmSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction null
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val notifications = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        val action = when {
          !manager.canScheduleExactAlarms() -> Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM
          Build.VERSION.SDK_INT >= 34 && !notifications.canUseFullScreenIntent() -> "android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT"
          !NotificationManagerCompat.from(context).areNotificationsEnabled() -> "android.settings.APP_NOTIFICATION_SETTINGS"
          else -> "android.settings.APPLICATION_DETAILS_SETTINGS"
        }
        context.startActivity(Intent(action).apply {
          if (action == "android.settings.APP_NOTIFICATION_SETTINGS") {
            putExtra("android.provider.extra.APP_PACKAGE", context.packageName)
          } else {
            data = Uri.parse("package:${context.packageName}")
          }
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        })
      }
      null
    }
  }

  /** How this alarm sounds. The receiver reads it back when the alarm fires, without the app. */
  private fun saveAudioSettings(context: Context, id: String, input: Map<String, Any?>) {
    fun number(key: String, missing: Int = 0) = (input[key] as? Number)?.toInt() ?: missing
    val settings = org.json.JSONObject()
      .put("voiceMode", input["voiceMode"] as? String ?: "focused")
      .put("recordingUri", input["recordingUri"] as? String ?: "")
      .put("naturalVoice", number("naturalVoice", -1))
      .put("language", input["language"] as? String ?: "")
      .put("pace", input["pace"] as? String ?: "")
      .put("voiceId", input["voiceId"] as? String ?: "")
      .put("voiceLanguage", input["voiceLanguage"] as? String ?: "")
      .put("rampSeconds", number("rampSeconds").coerceIn(0, 300))
      .put("sayWeather", input["sayWeather"] as? Boolean ?: false)
      .put("glowMinutes", number("glowMinutes").coerceIn(0, 60))
      .put("glowSound", input["glowSound"] as? Boolean ?: false)
    context.getSharedPreferences("wakeword-audio-settings", Context.MODE_PRIVATE).edit().putString(id, settings.toString()).apply()
  }

  private fun nextOccurrence(now: Long, hour: Int, minute: Int, weekdayMondayFirst: Int): Long {
    val cal = Calendar.getInstance().apply { timeInMillis = now }
    cal.set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
    cal.set(Calendar.MINUTE, minute.coerceIn(0, 59))
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    if (weekdayMondayFirst < 0) {
      if (cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
      return cal.timeInMillis
    }
    val targetAndroidDay = (weekdayMondayFirst + 1) % 7 + 1 // Monday-first 0..6 to Calendar.SUNDAY=1
    while (cal.get(Calendar.DAY_OF_WEEK) != targetAndroidDay || cal.timeInMillis <= now) {
      cal.add(Calendar.DAY_OF_YEAR, 1)
    }
    return cal.timeInMillis
  }

  private fun stableRequestCode(id: String, day: Int) = 31 * id.hashCode() + day + 1

  private fun ringIntent(context: Context, id: String): Intent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: Intent(context, Class.forName("${context.packageName}.MainActivity"))
    return launch.apply {
    action = Intent.ACTION_VIEW
    data = Uri.parse("wakeword:///?alarmId=${Uri.encode(id)}")
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
  }

  private fun clearDismissedMarker(context: Context, id: String) {
    val prefs = context.getSharedPreferences("wakeword-dismissed-alarms", Context.MODE_PRIVATE)
    val ids = prefs.getStringSet("ids", emptySet())?.toMutableSet() ?: return
    if (ids.remove(id)) prefs.edit().putStringSet("ids", ids).apply()
  }

  private fun persist(context: Context, id: String, hour: Int, minute: Int, phrase: String, days: List<Int>, triggerAt: Long) {
    val prefs = context.getSharedPreferences("wakeword-native-alarms", Context.MODE_PRIVATE)
    val item = org.json.JSONObject().put("hour", hour).put("minute", minute).put("phrase", phrase)
      .put("days", org.json.JSONArray(days)).put("triggerAt", triggerAt)
    prefs.edit().putString(id, item.toString()).apply()
  }

  private fun cancelStored(context: Context, id: String): Unit = synchronized(alarmsLock) {
    val prefs = context.getSharedPreferences("wakeword-native-alarms", Context.MODE_PRIVATE)
    // Disabling or deleting an alarm must also cancel any pending snooze.
    val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val snooze = Intent(context, WakeWordAlarmReceiver::class.java).apply {
      action = "${context.packageName}.WAKEWORD_SNOOZE"
      data = Uri.parse("wakeword-snooze://$id")
    }
    PendingIntent.getBroadcast(context, stableRequestCode("$id-snooze", -1), snooze,
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let(manager::cancel)
    context.getSharedPreferences("wakeword-snoozes", Context.MODE_PRIVATE).edit().remove(id).apply()
    val raw = prefs.getString(id, null) ?: return@synchronized
    val item = org.json.JSONObject(raw)
    val days = item.optJSONArray("days")
    val records = if (days == null || days.length() == 0) listOf(-1) else (0 until days.length()).map { days.getInt(it) }
    for (day in records) {
      val requestCode = stableRequestCode(id, day)
      val fire = Intent(context, WakeWordAlarmReceiver::class.java).apply {
        action = "${context.packageName}.WAKEWORD_ALARM"
        data = Uri.parse("wakeword-alarm://$id/$day")
      }
      PendingIntent.getBroadcast(context, requestCode, fire, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let(manager::cancel)
    }
    prefs.edit().remove(id).apply()
  }
}

internal fun stableRequestCodeFor(id: String, day: Int) = 31 * id.hashCode() + day + 1

internal fun nextOccurrenceFor(now: Long, hour: Int, minute: Int, weekdayMondayFirst: Int): Long {
  val cal = Calendar.getInstance().apply {
    timeInMillis = now
    set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
    set(Calendar.MINUTE, minute.coerceIn(0, 59))
    set(Calendar.SECOND, 0)
    set(Calendar.MILLISECOND, 0)
  }
  if (weekdayMondayFirst < 0) {
    if (cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
    return cal.timeInMillis
  }
  val target = (weekdayMondayFirst + 1) % 7 + 1
  while (cal.get(Calendar.DAY_OF_WEEK) != target || cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
  return cal.timeInMillis
}

internal fun ringIntentFor(context: Context, id: String): Intent {
  val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    ?: Intent(context, Class.forName("${context.packageName}.MainActivity"))
  return launch.apply {
    action = Intent.ACTION_VIEW
    data = Uri.parse("wakeword:///?alarmId=${Uri.encode(id)}")
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  }
}


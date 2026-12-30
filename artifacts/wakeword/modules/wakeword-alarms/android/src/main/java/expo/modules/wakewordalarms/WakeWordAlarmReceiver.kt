package expo.modules.wakewordalarms

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationManagerCompat
import kotlin.concurrent.thread

class WakeWordAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra("alarmId") ?: return
    val phrase = intent.getStringExtra("phrase") ?: "Wake up"
    runCatching { synchronized(alarmsLock) { noteFired(context, intent, id, phrase) } } // whatever happens here, it must ring
    val settings = runCatching {
      org.json.JSONObject(context.getSharedPreferences("wakeword-audio-settings", Context.MODE_PRIVATE).getString(id, "{}") ?: "{}")
    }.getOrNull()
    if (isGlowId(id)) {
      // A sunrise glow is silent and never rings: it only lights the screen before the alarm.
      // Don't cover the ring screen if an extra early ring is already sounding.
      if (WakeWordAlarmAudioService.currentAlarmId != null) return
      runCatching { startSunriseGlow(context, id, settings?.optInt("glowMinutes", 20) ?: 20, settings?.optBoolean("glowSound", false) ?: false) }
      return
    }
    try {
      startWakeWordAudio(context, id, phrase, settings?.optString("voiceMode", "focused"), settings?.optString("recordingUri", ""), settings?.optString("voiceId", ""), settings?.optString("voiceLanguage", ""), settings?.optInt("rampSeconds", 0) ?: 0, settings?.optBoolean("sayWeather", false) ?: false, settings?.optInt("naturalVoice", -1) ?: -1, settings?.optString("language", ""), settings?.optString("pace", ""))
    } catch (_: Exception) {
      // Keep the alarm notification as a fallback if Android refuses the service.
      Ringing.notificationOnly(context, id, phrase)
      postAlarmNotification(context, id, phrase)
    }
  }

  /** Sets a weekly alarm for next week, or crosses off one that rings once. */
  private fun noteFired(context: Context, intent: Intent, id: String, phrase: String) {
    if (intent.action == "${context.packageName}.WAKEWORD_SNOOZE") {
      context.getSharedPreferences("wakeword-snoozes", Context.MODE_PRIVATE).edit().remove(id).apply()
    }
    val hour = intent.getIntExtra("hour", -1)
    val minute = intent.getIntExtra("minute", -1)
    val day = intent.getIntExtra("day", -1)
    if (day >= 0 && hour >= 0 && minute >= 0) {
      scheduleNextWeekly(context, id, phrase, hour, minute, day)
    } else if (intent.action == "${context.packageName}.WAKEWORD_ALARM") {
      // A one-time alarm has fired. Do not restore it after a reboot or time change.
      val prefs = context.getSharedPreferences("wakeword-native-alarms", Context.MODE_PRIVATE)
      val raw = prefs.getString(id, null)
      val isOneTime = raw != null && runCatching {
        val days = org.json.JSONObject(raw).optJSONArray("days")
        days == null || days.length() == 0
      }.getOrDefault(false)
      if (isOneTime && (isGlowId(id) || isEarlyId(id))) {
        prefs.edit().remove(id).apply()
      } else if (isOneTime) {
        prefs.edit().remove(id).apply()
        // Let the app switch this alarm off the next time it opens.
        val dismissedPrefs = context.getSharedPreferences("wakeword-dismissed-alarms", Context.MODE_PRIVATE)
        val dismissed = dismissedPrefs.getStringSet("ids", emptySet())?.toMutableSet() ?: mutableSetOf()
        dismissed.add(id)
        dismissedPrefs.edit().putStringSet("ids", dismissed).apply()
      }
    }
  }

  private fun scheduleNextWeekly(context: Context, id: String, phrase: String, hour: Int, minute: Int, day: Int) {
    val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) return
    val triggerAt = nextOccurrenceFor(System.currentTimeMillis(), hour, minute, day)
    val requestCode = stableRequestCodeFor(id, day)
    val fire = Intent(context, WakeWordAlarmReceiver::class.java).apply {
      action = "${context.packageName}.WAKEWORD_ALARM"
      data = Uri.parse("wakeword-alarm://$id/$day")
      putExtra("alarmId", id)
      putExtra("phrase", phrase)
      putExtra("hour", hour)
      putExtra("minute", minute)
      putExtra("day", day)
    }
    val pending = PendingIntent.getBroadcast(context, requestCode, fire, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val show = PendingIntent.getActivity(context, requestCode + 1, ringIntentFor(context, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    armAlarm(manager, id, triggerAt, show, pending)
  }

  private fun postAlarmNotification(context: Context, id: String, phrase: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val channelId = "wakeword-native-alarms"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(channelId, "WakeWord alarms", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Native alarm alerts"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setBypassDnd(false)
        setSound(android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
      }
      manager.createNotificationChannel(channel)
    }
    val open = PendingIntent.getActivity(context, id.hashCode(), ringIntentFor(context, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, channelId)
    } else {
      Notification.Builder(context)
        .setPriority(Notification.PRIORITY_MAX)
        .setSound(android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI)
    }
    val notification = builder
      .setSmallIcon(R.drawable.wakeword_notification)
      .setContentTitle("WakeWord alarm")
      .setContentText(phrase)
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setAutoCancel(false)
      .setOngoing(true)
      .setFullScreenIntent(open, true)
      .setContentIntent(open)
      .setVibrate(longArrayOf(0, 450, 180, 450))
      .build()
    try {
      if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
        manager.notify(id.hashCode(), notification)
      }
    } catch (_: SecurityException) {
      // Android 13+ may revoke notification access after an alarm has already been set.
    }
  }
}

class WakeWordAlarmBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in setOf(
      Intent.ACTION_BOOT_COMPLETED,
      "android.intent.action.MY_PACKAGE_REPLACED",
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED,
      AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
    )) return
    restoreAlarms(context)
  }
}

/**
 * Real alarms use setAlarmClock (shown as the phone's next alarm, highest reliability).
 * A sunrise glow is not an alarm, so it uses a plain exact alarm and doesn't replace the
 * real alarm time in the status bar or on the lock screen.
 */
internal fun armAlarm(manager: AlarmManager, id: String, triggerAt: Long, show: PendingIntent, pending: PendingIntent) {
  if (isGlowId(id)) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
  else manager.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, show), pending)
}

/** Held while the stored alarms are read or changed, so that restoring them can't bring back one that is being deleted. */
internal val alarmsLock = Any()

private val again = Handler(Looper.getMainLooper())

/**
 * Hands the alarms to Android again, several times over the next five minutes.
 *
 * When an app is force-stopped, which some phones do when it is swiped away, Android tells its alarm
 * service so in the background. On a busy phone that comes late (more than 25 seconds, on an Android 14
 * emulator), and it wipes every alarm the app has. If the app has been opened again by then, those are
 * the alarms it has just put back: the list says ON, nothing would ring, and nobody is told.
 */
internal fun keepAlarmsArmed(context: Context, leavingApp: Boolean = false) {
  val app = context.applicationContext
  again.removeCallbacksAndMessages(null)
  // Android may freeze an app 10 seconds after it was left. What is still waiting then runs when it is opened again.
  val seconds = if (leavingApp) listOf(0, 4, 9, 45, 120, 300) else listOf(5, 20, 45, 120, 300)
  for (delay in seconds) again.postDelayed({
    thread { runCatching { restoreAlarms(app, graceMs = 2 * 60_000L) } }
  }, delay * 1000L)
}

/**
 * Hand every saved alarm and pending snooze back to Android, which forgets them after a restart
 * and also after a force stop (some phones force-stop apps when they are swiped away). Safe to
 * repeat: each alarm replaces its own earlier copy.
 *
 * [graceMs] leaves alone anything due in the last moments or the very next, because it may be about
 * to ring: setting it again would move it to next week.
 */
internal fun restoreAlarms(context: Context, graceMs: Long = 0L) = synchronized(alarmsLock) {
  val prefs = context.getSharedPreferences("wakeword-native-alarms", Context.MODE_PRIVATE)
  val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) return@synchronized
  val now = System.currentTimeMillis()
  // Restore snoozes that are still pending; tell the user about ones that were missed.
  val snoozePrefs = context.getSharedPreferences("wakeword-snoozes", Context.MODE_PRIVATE)
  for ((id, raw) in snoozePrefs.all) {
    if (raw !is String) continue
    runCatching {
      val item = org.json.JSONObject(raw)
      val triggerAt = item.getLong("triggerAt")
      val phrase = item.optString("phrase", "Wake up")
      if (triggerAt > now) {
        scheduleSnoozeAt(context, id, phrase, triggerAt)
      } else if (now - triggerAt >= graceMs) {
        snoozePrefs.edit().remove(id).apply()
        postMissedAlarmNotification(context, id, phrase)
      }
    }
  }
  for ((id, raw) in prefs.all) {
    if (raw !is String) continue
    runCatching {
      val item = org.json.JSONObject(raw)
      val days = item.optJSONArray("days")
      val triggerAt = item.optLong("triggerAt", 0L)
      if ((days == null || days.length() == 0) && triggerAt in 1 until now) {
        if (now - triggerAt < graceMs) return@runCatching
        // A one-time alarm passed while the phone was off. Don't silently move it to tomorrow.
        prefs.edit().remove(id).apply()
        // A missed glow or extra early ring needs no notice; the real alarm has its own.
        if (isGlowId(id) || isEarlyId(id)) return@runCatching
        val dismissedPrefs = context.getSharedPreferences("wakeword-dismissed-alarms", Context.MODE_PRIVATE)
        val dismissed = dismissedPrefs.getStringSet("ids", emptySet())?.toMutableSet() ?: mutableSetOf()
        dismissed.add(id)
        dismissedPrefs.edit().putStringSet("ids", dismissed).apply()
        postMissedAlarmNotification(context, id, item.optString("phrase", "Wake up"))
        return@runCatching
      }
      val records = if (days == null || days.length() == 0) listOf(-1) else (0 until days.length()).map { days.getInt(it) }
      for (day in records) {
        if (graceMs > 0 && nextOccurrenceFor(now - graceMs, item.optInt("hour"), item.optInt("minute"), day) < now + 3_000) continue
        val code = stableRequestCodeFor(id, day)
        val fire = Intent(context, WakeWordAlarmReceiver::class.java).apply {
          action = "${context.packageName}.WAKEWORD_ALARM"
          data = Uri.parse("wakeword-alarm://$id/$day")
          putExtra("alarmId", id)
          putExtra("phrase", item.optString("phrase", "Wake up"))
          putExtra("hour", item.optInt("hour"))
          putExtra("minute", item.optInt("minute"))
          putExtra("day", day)
        }
        val pending = PendingIntent.getBroadcast(context, code, fire, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val show = PendingIntent.getActivity(context, code + 1, ringIntentFor(context, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val next = nextOccurrenceFor(System.currentTimeMillis(), item.optInt("hour"), item.optInt("minute"), day)
        armAlarm(manager, id, next, show, pending)
        // Keep a one-time alarm's stored time in step after a time-zone or clock change,
        // so a later reboot does not mistake a still-pending alarm for a missed one.
        if (day == -1) prefs.edit().putString(id, item.put("triggerAt", next).toString()).apply()
      }
    }
  }
}

/** The extra ring for rain or snow (lib/earlyRing.ts). It rings normally but isn't the user's alarm. */
internal fun isEarlyId(id: String) = id.endsWith("~early")

internal fun scheduleSnoozeAt(context: Context, id: String, phrase: String, triggerAt: Long): Unit = synchronized(alarmsLock) {
  val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
  val requestCode = stableRequestCodeFor("$id-snooze", -1)
  val fire = Intent(context, WakeWordAlarmReceiver::class.java).apply {
    action = "${context.packageName}.WAKEWORD_SNOOZE"
    data = Uri.parse("wakeword-snooze://$id")
    putExtra("alarmId", id)
    putExtra("phrase", phrase)
    putExtra("day", -1)
  }
  val pending = PendingIntent.getBroadcast(context, requestCode, fire, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val show = PendingIntent.getActivity(context, requestCode + 1, ringIntentFor(context, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  manager.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, show), pending)
  context.getSharedPreferences("wakeword-snoozes", Context.MODE_PRIVATE).edit()
    .putString(id, org.json.JSONObject().put("triggerAt", triggerAt).put("phrase", phrase).toString()).apply()
}

internal fun postMissedAlarmNotification(context: Context, id: String, phrase: String) {
  val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  val channelId = "wakeword-missed-alarms"
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    manager.createNotificationChannel(NotificationChannel(channelId, "Missed alarms", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Tells you when an alarm time passed while your phone was off"
    })
  }
  val open = PendingIntent.getActivity(context, ("missed-$id").hashCode(), ringIntentFor(context, id).apply { data = null; action = Intent.ACTION_MAIN }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, channelId) else Notification.Builder(context)
  val notification = builder
    .setSmallIcon(R.drawable.wakeword_notification)
    .setContentTitle("Missed WakeWord alarm")
    .setContentText(phrase)
    .setAutoCancel(true)
    .setContentIntent(open)
    .build()
  try {
    if (NotificationManagerCompat.from(context).areNotificationsEnabled()) manager.notify(("missed-$id").hashCode(), notification)
  } catch (_: SecurityException) {}
}

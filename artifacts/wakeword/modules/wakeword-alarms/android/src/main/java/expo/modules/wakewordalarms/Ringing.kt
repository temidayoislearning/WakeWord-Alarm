package expo.modules.wakewordalarms

import android.content.Context
import org.json.JSONObject

/**
 * What the phone is sounding right now. The app asks this instead of guessing from its saved
 * alarms (a one-time alarm is already switched off there by the time the app opens) or from the
 * link it was opened with (Android can replay that link hours later).
 */
internal object Ringing {
  private const val PREFS = "wakeword-ringing"
  private const val NOTIFICATION_ONLY = "notification-only"
  private const val NOTIFICATION_ONLY_MS = 10 * 60_000L

  /** Android refused the audio service, so only a notification is calling until the app opens. */
  fun notificationOnly(context: Context, id: String, phrase: String) {
    val item = JSONObject().put("id", id).put("phrase", phrase).put("at", System.currentTimeMillis())
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(NOTIFICATION_ONLY, item.toString()).apply()
  }

  fun current(context: Context): Map<String, String>? {
    WakeWordAlarmAudioService.currentAlarmId?.let { id ->
      return mapOf("id" to id, "phrase" to WakeWordAlarmAudioService.currentPhrase)
    }
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(NOTIFICATION_ONLY, null) ?: return null
    return runCatching {
      val item = JSONObject(raw)
      val age = System.currentTimeMillis() - item.getLong("at")
      if (age in 0..NOTIFICATION_ONLY_MS) mapOf("id" to item.getString("id"), "phrase" to item.optString("phrase", "Wake up")) else null
    }.getOrNull()
  }

  /** Stopped or snoozed. Takes effect at once, before the audio service has finished closing. */
  fun ended(context: Context, id: String) {
    if (WakeWordAlarmAudioService.currentAlarmId == id) WakeWordAlarmAudioService.currentAlarmId = null
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(NOTIFICATION_ONLY).apply()
  }
}

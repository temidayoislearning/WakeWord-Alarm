package expo.modules.wakewordalarms

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.WindowManager
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

/**
 * Lets the ring screen appear over the lock screen, but only while an alarm is ringing.
 *
 * Android hides an app behind the lock screen unless its window says otherwise. Allowing that
 * permanently would let anyone pick up a locked phone and see or change alarms, so it is
 * switched on only when the ring screen is opened for a ringing alarm (or the app asks for it
 * while showing the ring screen) and switched off again at Stop or Snooze.
 */
class WakeWordAlarmsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(RingOverLockScreenListener)
}

internal object RingOverLockScreenListener : ReactActivityLifecycleListener {
  private var activityRef: WeakReference<Activity>? = null
  /** Set by the app while its ring screen is showing. */
  @Volatile var requestedByApp = false

  val activity: Activity? get() = activityRef?.get()

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    activityRef = WeakReference(activity)
    // Applied before the first frame, so a cold start from the alarm shows over the lock screen.
    if (opensRingingAlarm(activity, activity.intent)) applyRingOverLockScreen(activity, true)
  }

  override fun onNewIntent(intent: Intent): Boolean {
    val activity = activity ?: return false
    if (opensRingingAlarm(activity, intent)) activity.runOnUiThread { applyRingOverLockScreen(activity, true) }
    return false
  }

  override fun onResume(activity: Activity) {
    activityRef = WeakReference(activity)
    // Safety net: never stay above the lock screen once nothing is ringing.
    if (!requestedByApp && Ringing.current(activity) == null) applyRingOverLockScreen(activity, false)
  }

  override fun onDestroy(activity: Activity) {
    if (activityRef?.get() === activity) activityRef = null
  }

  private fun opensRingingAlarm(context: Context, intent: Intent?): Boolean {
    val alarmId = runCatching { intent?.data?.getQueryParameter("alarmId") }.getOrNull()
    return !alarmId.isNullOrBlank() && Ringing.current(context) != null
  }
}

internal fun applyRingOverLockScreen(activity: Activity, on: Boolean) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
    activity.setShowWhenLocked(on)
    activity.setTurnScreenOn(on)
  } else {
    @Suppress("DEPRECATION")
    val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
    if (on) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
  }
  if (on) lightScreen(activity)
}

/**
 * The flag above should switch the screen on, but Android 11 and older can leave it dark. This waits for
 * the ring screen to be open: with the screen on and no PIN, Android doesn't open it, and shows the alarm
 * as a small notification.
 */
private fun lightScreen(context: Context) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
  val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
  if (power.isInteractive) return
  @Suppress("DEPRECATION")
  runCatching { power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "WakeWord:screen").acquire(10_000L) }
}

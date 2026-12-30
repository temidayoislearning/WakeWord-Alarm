package expo.modules.wakewordalarms

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.app.NotificationManagerCompat
import java.lang.ref.WeakReference
import java.text.DateFormat
import java.util.Date

/**
 * Silent "sunrise" before an alarm: the screen fades from black through deep red and orange
 * to warm light while its brightness rises from almost off to full.
 *
 * It is a small native screen rather than part of the React app so that it is dim from the
 * very first frame (no bright splash screen in a dark room) and so that showing it over the
 * lock screen exposes nothing: it holds no alarms, phrases or settings. Tapping it closes the
 * glow only; the alarm itself stays set. The alarm ringing closes it automatically.
 */
class SunriseGlowActivity : Activity() {
  companion object {
    @Volatile private var current: WeakReference<SunriseGlowActivity>? = null
    private const val EXTRA_ALARM_AT = "alarmAt"
    private const val EXTRA_DURATION = "durationMs"
    private const val EXTRA_SOUND = "withSound"
    /** Soft surf covers the last half of the glow, at most the last 10 minutes. */
    private const val MAX_SOUND_MS = 10 * 60_000L

    fun intent(context: Context, alarmAt: Long, durationMs: Long, withSound: Boolean = false): Intent =
      Intent(context, SunriseGlowActivity::class.java).apply {
        putExtra(EXTRA_ALARM_AT, alarmAt)
        putExtra(EXTRA_DURATION, durationMs)
        putExtra(EXTRA_SOUND, withSound)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
      }

    fun finishIfShowing() {
      current?.get()?.let { activity -> activity.runOnUiThread { activity.finish() } }
    }

    /**
     * Called when alarm [id] starts ringing: the ring screen takes the glow's place. The glow has to open
     * it, because with the screen on and no PIN, Android would only show the alarm as a small notification.
     */
    fun handOver(id: String) {
      val glow = current?.get() ?: return
      glow.runOnUiThread {
        if (glow.inFront) runCatching { glow.startActivity(ringIntentFor(glow, id)) }
        glow.finish()
      }
    }

    // Sky colours from night to sunrise, at progress 0..1.
    private val STOPS = floatArrayOf(0f, 0.15f, 0.35f, 0.55f, 0.75f, 0.9f, 1f)
    private val COLORS = intArrayOf(
      Color.rgb(0, 0, 0), Color.rgb(26, 5, 5), Color.rgb(74, 18, 8), Color.rgb(163, 54, 15),
      Color.rgb(232, 118, 43), Color.rgb(255, 180, 94), Color.rgb(255, 226, 168)
    )

    internal fun skyColor(progress: Float): Int {
      val p = progress.coerceIn(0f, 1f)
      var i = 0
      while (i < STOPS.size - 2 && p > STOPS[i + 1]) i++
      val t = ((p - STOPS[i]) / (STOPS[i + 1] - STOPS[i])).coerceIn(0f, 1f)
      val a = COLORS[i]
      val b = COLORS[i + 1]
      return Color.rgb(
        (Color.red(a) + (Color.red(b) - Color.red(a)) * t).toInt(),
        (Color.green(a) + (Color.green(b) - Color.green(a)) * t).toInt(),
        (Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t).toInt()
      )
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private val background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.BLACK, Color.BLACK))
  private lateinit var label: TextView
  private var alarmAt = 0L
  private var durationMs = 1L
  private var withSound = false
  private var inFront = false
  private var surf: SoftSurf? = null

  private val tick = object : Runnable {
    override fun run() {
      val now = System.currentTimeMillis()
      // Safety net: never keep the screen on long after the alarm time.
      if (now > alarmAt + 5 * 60_000L) { finish(); return }
      render(((now - (alarmAt - durationMs)).toFloat() / durationMs).coerceIn(0f, 1f))
      handler.postDelayed(this, 500)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    readExtras(intent)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.statusBarColor = Color.BLACK
    window.navigationBarColor = Color.BLACK

    label = TextView(this).apply {
      textSize = 15f
      gravity = Gravity.CENTER
      setPadding(48, 0, 48, 96)
      text = "Waking you gently · alarm at ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(alarmAt))}\nTap to close the glow. Your alarm stays on."
    }
    val root = FrameLayout(this).apply {
      this.background = this@SunriseGlowActivity.background
      addView(label, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
      setOnClickListener { finish() }
      contentDescription = "Sunrise glow before your alarm. Tap to close the glow; the alarm stays on."
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
    }
    // Render the first frame dark before the window is shown.
    render(((System.currentTimeMillis() - (alarmAt - durationMs)).toFloat() / durationMs).coerceIn(0f, 1f))
    setContentView(root)
    current = WeakReference(this)
    startSoundIfWanted()
  }

  private fun startSoundIfWanted() {
    if (!withSound || surf != null) return
    val soundMs = minOf(durationMs / 2, MAX_SOUND_MS)
    surf = SoftSurf(applicationContext, alarmAt - soundMs, alarmAt).also { it.start() }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    readExtras(intent)
    startSoundIfWanted()
  }

  override fun onResume() {
    super.onResume()
    inFront = true
    handler.removeCallbacks(tick)
    handler.post(tick)
  }

  override fun onPause() {
    inFront = false
    handler.removeCallbacks(tick)
    super.onPause()
  }

  override fun onDestroy() {
    surf?.stop()
    surf = null
    handler.removeCallbacksAndMessages(null)
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun readExtras(source: Intent?) {
    durationMs = (source?.getLongExtra(EXTRA_DURATION, 0L) ?: 0L).coerceAtLeast(60_000L)
    alarmAt = source?.getLongExtra(EXTRA_ALARM_AT, 0L)?.takeIf { it > 0 } ?: (System.currentTimeMillis() + durationMs)
    withSound = source?.getBooleanExtra(EXTRA_SOUND, false) ?: false
  }

  private fun render(progress: Float) {
    // The sky brightens from the bottom, like a horizon.
    background.colors = intArrayOf(skyColor(progress * 0.55f), skyColor(progress))
    // Brightness stays very low for the first half and rises faster near the alarm.
    val brightness = (0.01f + 0.99f * progress * progress).coerceIn(0.01f, 1f)
    window.attributes = window.attributes.apply { screenBrightness = brightness }
    label.setTextColor(Color.argb((60 + 140 * progress).toInt(), 255, 255, 255))
  }
}

internal fun isGlowId(id: String) = id.endsWith("~glow")

private fun glowNotificationId(partId: String) = ("glow-$partId").hashCode()

/** Starts the glow for the alarm part this glow belongs to, via a silent full-screen notification. */
internal fun startSunriseGlow(context: Context, glowId: String, glowMinutes: Int, withSound: Boolean = false) {
  val minutes = glowMinutes.coerceIn(1, 60)
  val durationMs = minutes * 60_000L
  val now = System.currentTimeMillis()
  val alarmAt = now - now % 60_000L + durationMs
  val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  val channelId = "wakeword-sunrise-glow"
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    manager.createNotificationChannel(NotificationChannel(channelId, "Sunrise glow", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Silently lights the screen before an alarm"
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setSound(null, null)
      enableVibration(false)
    })
  }
  val open = PendingIntent.getActivity(
    context, glowNotificationId(glowId.removeSuffix("~glow")),
    SunriseGlowActivity.intent(context, alarmAt, durationMs, withSound),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )
  val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, channelId) else Notification.Builder(context)
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(durationMs + 5 * 60_000L)
  val notification = builder
    .setSmallIcon(R.drawable.wakeword_notification)
    .setContentTitle("Sunrise glow")
    .setContentText("Your alarm rings at ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(alarmAt))}")
    .setCategory(Notification.CATEGORY_ALARM)
    .setVisibility(Notification.VISIBILITY_PUBLIC)
    .setOnlyAlertOnce(true)
    .setAutoCancel(true)
    .setContentIntent(open)
    .setFullScreenIntent(open, true)
    .build()
  try {
    if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      manager.notify(glowNotificationId(glowId.removeSuffix("~glow")), notification)
    }
  } catch (_: SecurityException) {}
}

/** Ends any glow for this alarm part and removes its notification. If the alarm is [ringing], its screen takes over. */
internal fun endSunriseGlow(context: Context, partId: String, ringing: Boolean = false) {
  if (ringing) SunriseGlowActivity.handOver(partId) else SunriseGlowActivity.finishIfShowing()
  (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(glowNotificationId(partId))
}

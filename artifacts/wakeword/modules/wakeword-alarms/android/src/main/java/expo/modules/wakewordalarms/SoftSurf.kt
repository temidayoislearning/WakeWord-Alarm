package expo.modules.wakewordalarms

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlin.math.pow

/**
 * Soft surf for a gradual wake: the wind-down's ocean waves, starting from silence at
 * [soundStart] and rising to [MAX_GAIN] of the alarm volume by [alarmAt]. It plays on the alarm
 * stream, like the alarm itself, and is stopped when the glow screen closes, which happens as
 * soon as the real alarm starts ringing. If it can't play, the glow is silent and the alarm is unaffected.
 */
internal class SoftSurf(private val context: Context, private val soundStart: Long, private val alarmAt: Long) {
  companion object {
    /** The pre-alarm sound tops out well below the alarm so the alarm is still the wake-up. */
    private const val MAX_GAIN = 0.35f
    private const val STEP_MS = 100L
  }

  private val handler = Handler(Looper.getMainLooper())
  private var player: MediaPlayer? = null
  private val rise = object : Runnable {
    override fun run() {
      val gain = gainAt(System.currentTimeMillis())
      runCatching { player?.setVolume(gain, gain) }
      handler.postDelayed(this, STEP_MS)
    }
  }

  /** 0 before [soundStart], rising slowly then faster, [MAX_GAIN] from [alarmAt] on. */
  fun gainAt(now: Long): Float {
    if (now <= soundStart) return 0f
    val progress = ((now - soundStart).toFloat() / (alarmAt - soundStart).coerceAtLeast(1L)).coerceIn(0f, 1f)
    return MAX_GAIN * progress.pow(1.6f)
  }

  /** Call this and [stop] on the main thread. */
  fun start() {
    if (player != null) return
    player = runCatching {
      // assets/sounds/ocean-waves.m4a, under the name React Native gives it in the app.
      val waves = context.resources.getIdentifier("assets_sounds_oceanwaves", "raw", context.packageName)
      val asAlarm = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
      MediaPlayer.create(context, waves, asAlarm, AudioManager.AUDIO_SESSION_ID_GENERATE)?.apply {
        isLooping = true
        setVolume(0f, 0f)
        start()
      }
    }.getOrNull()
    Log.i("WakeWordSurf", if (player != null) "plays the ocean waves" else "could not play")
    if (player != null) handler.post(rise)
  }

  fun stop() {
    handler.removeCallbacks(rise)
    player?.let { runCatching { it.stop() }; it.release() }
    player = null
  }
}

package expo.modules.wakewordalarms

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.util.Log
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.random.Random

/**
 * Soft surf for a gradual wake: the wind-down's ocean waves, starting from silence at
 * [soundStart] and rising to [MAX_GAIN] of the alarm volume by [alarmAt]. It plays on the alarm
 * stream, like the alarm itself, and is stopped when the glow screen closes, which happens as
 * soon as the real alarm starts ringing.
 */
internal class SoftSurf(private val context: Context, private val soundStart: Long, private val alarmAt: Long) {
  companion object {
    private const val RATE = 22050
    private const val CHUNK = RATE / 10 // 100 ms per write
    private const val WAV_HEADER = 44 // bytes
    /** The pre-alarm sound tops out well below the alarm so the alarm is still the wake-up. */
    private const val MAX_GAIN = 0.35f
  }

  @Volatile private var running = false
  private var thread: Thread? = null

  /** 0 before [soundStart], rising slowly then faster, [MAX_GAIN] from [alarmAt] on. */
  fun gainAt(now: Long): Float {
    if (now <= soundStart) return 0f
    val progress = ((now - soundStart).toFloat() / (alarmAt - soundStart).coerceAtLeast(1L)).coerceIn(0f, 1f)
    return MAX_GAIN * progress.pow(1.6f)
  }

  fun start() {
    if (running) return
    running = true
    thread = Thread({ play() }, "wakeword-soft-surf").apply { isDaemon = true; start() }
  }

  fun stop() {
    running = false
    thread?.join(500)
    thread = null
  }

  /** assets/sounds/ocean-waves.wav: mono, 16 bits, at [RATE]. Null if it can't be read, and then simple surf is made up on the spot. */
  private fun waves(): ShortArray? = runCatching {
    val id = context.resources.getIdentifier("assets_sounds_oceanwaves", "raw", context.packageName)
    val bytes = context.resources.openRawResource(id).use { it.readBytes() }
    val sound = ByteBuffer.wrap(bytes, WAV_HEADER, bytes.size - WAV_HEADER).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    ShortArray(sound.remaining()).also { sound.get(it) }.takeIf { it.size > RATE }
  }.getOrNull()

  private fun play() {
    val waves = waves()
    Log.i("WakeWordSurf", if (waves != null) "plays the ocean waves" else "made up on the spot")
    val minBuffer = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val track = runCatching {
      AudioTrack.Builder()
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
        .setBufferSizeInBytes(maxOf(minBuffer, CHUNK * 2 * 2))
        .setTransferMode(AudioTrack.MODE_STREAM)
        .build()
    }.getOrNull() ?: return
    val buffer = ShortArray(CHUNK)
    val random = Random(System.nanoTime())
    var brown = 0.0
    var smooth = 0.0
    var sample = 0L
    var lastGain = gainAt(System.currentTimeMillis())
    try {
      track.play()
      while (running) {
        val targetGain = gainAt(System.currentTimeMillis())
        for (i in 0 until CHUNK) {
          val sound = if (waves != null) {
            waves[(sample % waves.size).toInt()] / 32768.0
          } else {
            // Brown noise (deep rumble), softened again so it sounds like distant surf.
            brown = (brown + 0.02 * (random.nextDouble() * 2 - 1)) / 1.02
            smooth += 0.25 * (brown * 3.5 - smooth)
            // Two slow swells (about 9.5 s and 13.7 s) so the waves don't sound mechanical.
            val t = sample.toDouble() / RATE
            val swellA = 0.5 - 0.5 * cos(2 * PI * t / 9.5)
            val swellB = 0.5 - 0.5 * cos(2 * PI * t / 13.7 + 1.3)
            val swell = 0.25 + 0.5 * swellA.pow(1.5) + 0.25 * swellB
            smooth * swell
          }
          // Glide the gain across the chunk so volume changes never click.
          val gain = lastGain + (targetGain - lastGain) * (i.toFloat() / CHUNK)
          buffer[i] = (sound * gain * 32767).coerceIn(-32767.0, 32767.0).toInt().toShort()
          sample++
        }
        lastGain = targetGain
        track.write(buffer, 0, CHUNK)
      }
    } catch (_: Exception) {
      // Sound is a nicety here; the alarm itself is unaffected.
    } finally {
      runCatching { track.stop() }
      track.release()
    }
  }
}

package expo.modules.wakewordalarms

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Natural voices: speech made on the phone by a model inside the app (see NOTICE.md).
 *
 * Making speech takes seconds and a lot of memory, so it never happens while an alarm rings. Each
 * clip is made when its alarm is saved and kept as a file, and ringing only plays that file. If the
 * clip is missing for any reason, the alarm uses the phone's own voice, and then the alarm tone.
 */
internal object NaturalVoice {
  /** Part of every clip's name. Raise it when the voices or lib/speakable.ts change, to make clips again. */
  private const val VERSION = 1
  private const val FOLDER = "natural-voice" // the model in the app's assets, and the clips on the phone
  private const val STEPS = 10 // fewer is faster but drops words: at 5, "take your medicine" lost its "your"
  private const val PAUSE_SECONDS = 0.9f // of quiet at the end of a clip, because alarms loop it
  private const val LOUDNESS = 0.2f // average level of the speech, the same for every voice
  private const val WAV_HEADER = 44
  private const val KEEP_LOADED_SECONDS = 45L
  private const val DAY_MS = 24 * 60 * 60 * 1000L
  private const val TAG = "WakeWordVoice"

  private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "natural-voice") }
  private var engine: OfflineTts? = null
  private var unloading: ScheduledFuture<*>? = null

  /** The clip for these words, if this phone has it. Quick enough for a ringing alarm. */
  fun clip(context: Context, phrase: String, voice: Int, language: String?): File? =
    ready(context, phrase, voice, language) ?: ready(context, phrase, voice, null)

  private fun ready(context: Context, phrase: String, voice: Int, language: String?): File? =
    file(context, phrase, voice, language).takeIf { it.length() > WAV_HEADER }

  /**
   * Makes the clip unless the phone already has it, then calls [done] with it, or with null if it
   * can't be made. [spoken] is [phrase] with shorthand written out for the voice (lib/speakable.ts).
   * [language] is the one the words are in, if someone chose it. Otherwise the voice works it out.
   */
  fun make(context: Context, phrase: String, spoken: String, voice: Int, language: String?, done: (File?) -> Unit) {
    val app = context.applicationContext
    worker.execute {
      done(ready(app, phrase, voice, language) ?: runCatching { create(app, file(app, phrase, voice, language), spoken, voice, language) }
        .onFailure { Log.w(TAG, "could not make a clip", it) }.getOrNull())
    }
  }

  /** Deletes clips that no alarm uses any more. Recent ones stay: an alarm may be being edited. */
  fun keepOnly(context: Context, wanted: List<Triple<String, Int, String?>>) {
    val app = context.applicationContext
    worker.execute {
      val names = wanted.map { (phrase, voice, language) -> file(app, phrase, voice, language).name }.toSet()
      val yesterday = System.currentTimeMillis() - DAY_MS
      folder(app).listFiles()?.filter { it.name.substringBefore(".wav") + ".wav" !in names && it.lastModified() < yesterday }?.forEach { it.delete() }
    }
  }

  private fun folder(context: Context) = File(context.filesDir, FOLDER)

  private fun file(context: Context, phrase: String, voice: Int, language: String?): File {
    val name = "$VERSION|$voice|${phrase.trim()}" + if (language.isNullOrBlank()) "" else "|$language"
    val key = MessageDigest.getInstance("SHA-256").digest(name.toByteArray())
    return File(folder(context), key.take(16).joinToString("") { "%02x".format(it) } + ".wav")
  }

  private fun create(context: Context, target: File, spoken: String, voice: Int, language: String?): File? {
    if (spoken.isBlank() || WakeWordAlarmAudioService.currentAlarmId != null) return null
    val memory = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    if (memory.isLowRamDevice || ActivityManager.MemoryInfo().also(memory::getMemoryInfo).lowMemory) return null
    target.parentFile?.mkdirs()
    // Native code can take the whole app down, and after two crashes in a row Android may not start the
    // app for its alarms any more. So one crash is enough to use the phone's own voice for a day.
    val unfinished = File(target.parentFile, "unfinished") // holds the time a clip was begun, until it is done
    val begun = runCatching { unfinished.readText().toLong() }.getOrNull()
    if (begun != null && abs(System.currentTimeMillis() - begun) < DAY_MS && !wasClosed(memory, begun)) return null

    val started = System.currentTimeMillis()
    unfinished.writeText("$started")
    val speech = load(context).generateWithConfig(spoken, GenerationConfig().apply {
      sid = voice
      speed = 1f
      numSteps = STEPS
      // The same words always sound the same. The model can work out the language itself ("na"), but
      // not always from a few words: it read the Dutch "Je les begint om 9 uur" as if it were French.
      extra = mapOf("seed" to "1", "lang" to if (language.isNullOrBlank()) "na" else language)
    })
    unloadLater()
    unfinished.delete()
    val wav = wav(speech.samples, speech.sampleRate) ?: return null
    // Written under another name first, so an alarm can never find half a clip.
    val part = File(target.path + ".part")
    FileOutputStream(part).use { it.write(wav); it.fd.sync() }
    if (!part.renameTo(target)) return null
    Log.i(TAG, "made ${speech.samples.size * 1000L / speech.sampleRate} ms of speech in ${System.currentTimeMillis() - started} ms")
    return target
  }

  /** Whether the clip begun at [since] was cut short only because someone closed the app. Before Android 11 there is no telling, so no. */
  private fun wasClosed(manager: ActivityManager, since: Long): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
    val exit = manager.getHistoricalProcessExitReasons(null, 0, 0).lastOrNull { it.timestamp >= since } ?: return false
    return when (exit.reason) {
      ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_LOW_MEMORY -> false
      ApplicationExitInfo.REASON_SIGNALED -> ActivityManager.isLowMemoryKillReportSupported()
      // Android 17 also closes apps that use too much memory, and has two ways of saying so.
      else -> exit.reason != 17 && exit.description?.contains("MemoryLimiter") != true
    }
  }

  private fun load(context: Context): OfflineTts {
    unloading?.cancel(false)
    return engine ?: OfflineTts(context.assets, OfflineTtsConfig().apply {
      model = OfflineTtsModelConfig().apply {
        supertonic = OfflineTtsSupertonicModelConfig(
          durationPredictor = "$FOLDER/duration_predictor.int8.onnx",
          textEncoder = "$FOLDER/text_encoder.int8.onnx",
          vectorEstimator = "$FOLDER/vector_estimator.int8.onnx",
          vocoder = "$FOLDER/vocoder.int8.onnx",
          ttsJson = "$FOLDER/tts.json",
          unicodeIndexer = "$FOLDER/unicode_indexer.bin",
          voiceStyle = "$FOLDER/voice.bin",
        )
        numThreads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)
      }
    }).also { engine = it }
  }

  /** The model holds about 200 MB, so it goes as soon as nobody seems to be trying voices. */
  private fun unloadLater() {
    unloading = worker.schedule({ engine?.release(); engine = null }, KEEP_LOADED_SECONDS, TimeUnit.SECONDS)
  }

  /** A 16-bit WAV file: quiet edges trimmed, evened out to a loud, steady level, with a pause at the end. */
  private fun wav(samples: FloatArray, rate: Int): ByteArray? {
    val quiet = (samples.maxOfOrNull { abs(it) } ?: 0f) * 0.02f
    if (quiet < 0.0002f) return null
    val from = (samples.indexOfFirst { abs(it) > quiet } - rate / 20).coerceAtLeast(0)
    val to = (samples.indexOfLast { abs(it) > quiet } + rate / 10).coerceAtMost(samples.size)
    var energy = 0.0
    var count = 0
    for (i in from until to) if (abs(samples[i]) > quiet) { energy += samples[i] * samples[i]; count++ }
    if (count < rate / 10) return null
    val gain = LOUDNESS / sqrt(energy / count).toFloat()
    val bytes = (to - from + (rate * PAUSE_SECONDS).toInt()) * 2
    val out = ByteBuffer.allocate(WAV_HEADER + bytes).order(ByteOrder.LITTLE_ENDIAN)
    out.put("RIFF".toByteArray()).putInt(36 + bytes).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1)
      .putInt(rate).putInt(rate * 2).putShort(2).putShort(16).put("data".toByteArray()).putInt(bytes)
    for (i in from until to) out.putShort((tanh(samples[i] * gain) * 32000f).toInt().toShort()) // rounds off peaks, never clips
    return out.array() // the rest is already zeros: the pause
  }
}

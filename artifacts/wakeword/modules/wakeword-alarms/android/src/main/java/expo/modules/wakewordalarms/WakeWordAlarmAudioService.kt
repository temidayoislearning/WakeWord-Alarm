package expo.modules.wakewordalarms

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.PowerManager
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale

class WakeWordAlarmAudioService : Service() {
  companion object {
    private const val RAMP_START = 0.2f
    private const val PAUSE_MS = 800L // just inside the quiet end of a natural voice's clip
    @Volatile var currentAlarmId: String? = null
    @Volatile var currentPhrase: String = "Wake up"
  }

  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var weatherTurn: (() -> Unit)? = null
  private var player: MediaPlayer? = null
  private var active = false
  private var phrase = ""
  /** Optional weather sentence; null until it arrives, and never waited for. */
  @Volatile private var weatherLine: String? = null
  private var timesSpoken = 0
  private var delayMs = 900L
  private var utteranceSequence = 0
  @Volatile private var speechStarted = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var focusRequest: AudioFocusRequest? = null
  // Gentle wake-up: WakeWord's own playback fades from RAMP_START to full over rampMs.
  // The phone's alarm volume setting is never changed, so nothing is left altered if
  // the app is killed mid-ring. 0 means full volume from the first second, as before.
  private val rampHandler = Handler(Looper.getMainLooper())
  private var rampStartMs = 0L
  private var rampMs = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val id = intent?.getStringExtra("alarmId") ?: run { stopSelf(); return START_NOT_STICKY }
    if (active && currentAlarmId == id) return START_NOT_STICKY
    stopAudio()
    currentAlarmId = id
    active = true
    phrase = intent.getStringExtra("phrase") ?: "Wake up"
    currentPhrase = phrase
    val mode = intent.getStringExtra("voiceMode") ?: "focused"
    val uri = intent.getStringExtra("recordingUri")
    val voiceId = intent.getStringExtra("voiceId")
    val voiceLanguage = intent.getStringExtra("voiceLanguage")
    val naturalVoice = intent.getIntExtra("naturalVoice", -1)
    // The weather sentence is English, so it is only added to an English voice.
    val sayWeather = intent.getBooleanExtra("sayWeather", false) && (voiceLanguage.isNullOrBlank() || voiceLanguage.lowercase().startsWith("en"))
    weatherLine = null
    timesSpoken = 0
    rampMs = intent.getIntExtra("rampSeconds", 0).coerceIn(0, 300) * 1000L
    rampStartMs = android.os.SystemClock.elapsedRealtime()
    val channelId = "wakeword-voice-alarm"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.createNotificationChannel(NotificationChannel(channelId, "Spoken alarms", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Shows the controls for a sounding WakeWord alarm"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(null, null)
      })
    }
    val open = PendingIntent.getActivity(this, id.hashCode(), ringIntentFor(this, id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, channelId) else Notification.Builder(this)
    // The ring screen opens from this notification, and Android may otherwise hold it back for 10 seconds.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    val notification = builder.setSmallIcon(R.drawable.wakeword_notification)
      .setContentTitle("WakeWord alarm")
      .setContentText(phrase)
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setContentIntent(open)
      .setFullScreenIntent(open, true)
      .build()
    showWhileRinging(id.hashCode().let { if (it == 0) 1 else it }, notification)

    // The alarm is ringing now, so any sunrise glow that led up to it makes way for the ring screen.
    runCatching { endSunriseGlow(this, id, ringing = true) }
    acquireWakeLock()
    requestAudioFocus()
    if (rampMs > 0) rampHandler.post(rampTick)
    if (!uri.isNullOrBlank() && playRecording(uri)) return START_NOT_STICKY
    val clip = if (naturalVoice >= 0) NaturalVoice.clip(this, NaturalVoice.Words(phrase, naturalVoice, intent.getStringExtra("language"), relaxed = intent.getStringExtra("pace") != "normal")) else null
    if (clip != null && playRecording(Uri.fromFile(clip).toString())) {
      if (sayWeather) fetchWeather { sayWeatherBetween(it) }
      return START_NOT_STICKY
    }
    if (sayWeather) fetchWeather { weatherLine = it }
    startSpeech(mode, voiceId, voiceLanguage)
    return START_NOT_STICKY
  }

  /**
   * Makes this a foreground service, without which Android would silence it. "System exempted" is the
   * type Android keeps for exact alarms. "Media playback" is meant for sound that someone starts by
   * hand, so it is only the fallback, for a phone that refuses the first.
   */
  private fun showWhileRinging(id: Int, notification: Notification) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return startForeground(id, notification)
    try {
      startForeground(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
    } catch (_: Exception) {
      startForeground(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    }
  }

  /** Calls [then] on the main thread if the weather arrives while this alarm still rings. */
  private fun fetchWeather(then: (String) -> Unit) {
    val app = applicationContext
    val id = currentAlarmId
    Thread {
      runCatching { WeatherLine.fetch(app) }.getOrNull()?.let { line -> handler.post { if (active && currentAlarmId == id) then(line) } }
    }.apply { isDaemon = true }.start()
  }

  /**
   * A natural voice can't make new speech while the alarm rings, so the phone's own voice reads the
   * weather in a pause of the looping clip, then after every fourth repeat. The clip is always
   * started again, whatever the phone's voice does, so the weather can never silence the alarm.
   */
  private fun sayWeatherBetween(weather: String) {
    tts = TextToSpeech(this) { status ->
      handler.post {
        val voice = tts
        if (!active || voice == null || status != TextToSpeech.SUCCESS) return@post
        voice.language = Locale.US
        voice.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        var speaking = false
        var turns = 0
        fun carryOn(turn: Int = turns) {
          if (!speaking || turn != turns) return
          speaking = false
          voice.stop()
          val clip = player ?: return
          runCatching { clip.seekTo(0); clip.start() }
          handler.postDelayed({ weatherTurn?.invoke() }, clip.duration * 4L - PAUSE_MS)
        }
        voice.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) { speechStarted = true }
          override fun onDone(utteranceId: String?) { handler.post { carryOn() } }
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) { handler.post { carryOn() } }
        })
        weatherTurn = turn@{
          val clip = player
          if (!active || clip == null) return@turn
          speaking = true
          speechStarted = false
          val thisTurn = ++turns
          runCatching { clip.pause() }
          val volume = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, rampVolume()) }
          if (voice.speak(weather, TextToSpeech.QUEUE_FLUSH, volume, "wakeword-weather") == TextToSpeech.ERROR) carryOn()
          handler.postDelayed({ if (!speechStarted) carryOn(thisTurn) }, 2500)
          handler.postDelayed({ carryOn(thisTurn) }, 20_000)
        }
        // Wait for the quiet end of the clip that is playing, so no word is cut off.
        val clip = player ?: return@post
        handler.postDelayed({ weatherTurn?.invoke() }, (clip.duration - clip.currentPosition - PAUSE_MS).coerceAtLeast(0L))
      }
    }
  }

  private fun playRecording(uri: String) = loop(Uri.parse(uri), AudioAttributes.CONTENT_TYPE_SPEECH) { playFallback() }

  /**
   * Plays a sound over and over on the alarm channel. Returns false if it can't be played.
   * [orElse] takes over if it starts but dies part-way, so the alarm is never silent.
   */
  private fun loop(uri: Uri, content: Int, orElse: () -> Unit): Boolean {
    val sound = MediaPlayer()
    return try {
      sound.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(content).build())
      sound.setDataSource(this, uri)
      sound.isLooping = true
      sound.prepare()
      sound.setOnErrorListener { _, _, _ ->
        handler.post { if (player === sound) { sound.release(); player = null; if (active) orElse() } }
        true
      }
      rampVolume().let { sound.setVolume(it, it) }
      sound.start()
      player = sound
      true
    } catch (_: Exception) {
      sound.release()
      false
    }
  }

  private fun startSpeech(mode: String, voiceId: String?, voiceLanguage: String?) {
    val (rate, pitch, delay) = when (mode) {
      "gentle" -> Triple(0.78f, 1.04f, 1500L)
      "energized" -> Triple(1.10f, 1.08f, 650L)
      "urgent" -> Triple(1.18f, 1.02f, 350L)
      "deep" -> Triple(0.88f, 0.82f, 1050L)
      "coach" -> Triple(1.04f, 0.94f, 550L)
      "drill" -> Triple(1.20f, 0.90f, 250L)
      "cheerful" -> Triple(1.02f, 1.14f, 800L)
      "calm" -> Triple(0.82f, 0.94f, 1350L)
      "robotic" -> Triple(0.92f, 0.72f, 700L)
      else -> Triple(0.90f, 1.00f, 1900L)
    }
    delayMs = delay
    tts = TextToSpeech(this) { status ->
      if (!active) return@TextToSpeech
      if (status != TextToSpeech.SUCCESS) { playFallback(); return@TextToSpeech }
      tts?.apply {
        language = Locale.US
        // Speak in the language of the chosen voice. If that exact voice has since been removed,
        // the engine's default voice for the same language is used instead of US English.
        if (!voiceLanguage.isNullOrBlank()) {
          val locale = Locale.forLanguageTag(voiceLanguage)
          val available = isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE
          if (available) language = locale
          Log.i("WakeWordVoice", "the phone's voice ${if (available) "speaks" else "can't speak"} ${locale.toLanguageTag()}")
        }
        // A selected online voice may need connectivity at alarm time.
        if (!voiceId.isNullOrBlank()) {
          val selected = voices?.firstOrNull {
            it.name == voiceId && (it.isNetworkConnectionRequired || it.features?.contains("notInstalled") != true)
          }
          if (selected != null) voice = selected
        }
        setSpeechRate(rate)
        setPitch(pitch)
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) { speechStarted = true }
          override fun onDone(utteranceId: String?) { handler.post { utteranceSequence++; handler.postDelayed({ speakAgain() }, delayMs) } }
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) { handler.post { playFallback() } }
        })
      }
      speakAgain()
    }
  }

  private fun rampVolume(): Float {
    if (rampMs <= 0) return 1f
    val progress = ((android.os.SystemClock.elapsedRealtime() - rampStartMs).toFloat() / rampMs).coerceIn(0f, 1f)
    return RAMP_START + (1f - RAMP_START) * progress
  }

  private val rampTick: Runnable = object : Runnable {
    override fun run() {
      if (!active) return
      val v = rampVolume()
      player?.runCatching { setVolume(v, v) }
      if (v < 1f) rampHandler.postDelayed(this, 250)
    }
  }

  private fun speakAgain() {
    if (!active || player != null) return
    val sequence = ++utteranceSequence
    speechStarted = false
    // Say the weather on the first repeat after it arrives, then every fourth time.
    val weather = weatherLine
    val text = if (weather != null && timesSpoken > 0 && (timesSpoken - 1) % 4 == 0) "${phrase.trimEnd('.', '!', '?', ' ')}. $weather" else phrase
    if (weather != null || timesSpoken == 0) timesSpoken++
    val result = tts?.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, rampVolume()) }, "wakeword-alarm") ?: TextToSpeech.ERROR
    if (result == TextToSpeech.ERROR) {
      playFallback()
      return
    }
    // Some online engines do not report an error when a request stalls. If speech has not
    // started within 8 seconds, switch to the fallback tone so the alarm is never silent.
    handler.postDelayed({
      if (active && player == null && utteranceSequence == sequence && !speechStarted) playFallback()
    }, 8000)
  }

  private fun playFallback() {
    if (!active || player != null) return
    handler.removeCallbacksAndMessages(null)
    tts?.stop()
    // The phone's alarm tone may be set to "None", or be a file WakeWord can't read. Its own tone is always there.
    val ownTone = { loop(Uri.parse("android.resource://$packageName/${R.raw.wakeword_tone}"), AudioAttributes.CONTENT_TYPE_SONIFICATION) {} }
    if (!loop(Settings.System.DEFAULT_ALARM_ALERT_URI, AudioAttributes.CONTENT_TYPE_SONIFICATION) { ownTone() }) ownTone()
  }

  // Keep the CPU awake so speech and playback continue on a locked phone.
  // The timeout is a safety net; it is released as soon as the alarm stops.
  private fun acquireWakeLock() {
    releaseWakeLock()
    runCatching {
      val power = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WakeWord:alarm").apply {
        setReferenceCounted(false)
        acquire(30 * 60 * 1000L)
      }
    }
  }

  private fun releaseWakeLock() {
    runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
    wakeLock = null
  }

  private fun requestAudioFocus() {
    runCatching {
      val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).setAudioAttributes(attrs).build()
        focusRequest = request
        audioManager.requestAudioFocus(request)
      } else {
        @Suppress("DEPRECATION")
        audioManager.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
      }
    }
  }

  private fun abandonAudioFocus() {
    runCatching {
      val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION")
        audioManager.abandonAudioFocus(null)
      }
    }
    focusRequest = null
  }

  private fun stopAudio() {
    active = false
    releaseWakeLock()
    abandonAudioFocus()
    handler.removeCallbacksAndMessages(null)
    rampHandler.removeCallbacksAndMessages(null)
    weatherTurn = null
    tts?.stop()
    tts?.shutdown()
    tts = null
    player?.runCatching { stop(); release() }
    player = null
  }

  override fun onDestroy() {
    stopAudio()
    currentAlarmId = null
    super.onDestroy()
  }
}

internal fun startWakeWordAudio(context: Context, id: String, phrase: String, voiceMode: String?, recordingUri: String?, voiceId: String?, voiceLanguage: String? = null, rampSeconds: Int = 0, sayWeather: Boolean = false, naturalVoice: Int = -1, language: String? = null, pace: String? = null) {
  val intent = Intent(context, WakeWordAlarmAudioService::class.java).apply {
    putExtra("alarmId", id)
    putExtra("phrase", phrase)
    putExtra("voiceMode", voiceMode)
    putExtra("recordingUri", recordingUri)
    putExtra("voiceId", voiceId)
    putExtra("voiceLanguage", voiceLanguage)
    putExtra("rampSeconds", rampSeconds)
    putExtra("sayWeather", sayWeather)
    putExtra("naturalVoice", naturalVoice)
    putExtra("language", language)
    putExtra("pace", pace)
  }
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
}

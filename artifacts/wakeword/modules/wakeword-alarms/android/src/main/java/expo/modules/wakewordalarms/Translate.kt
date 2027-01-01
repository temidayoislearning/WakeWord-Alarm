package expo.modules.wakewordalarms

import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.mlkit.common.MlKit
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import java.util.Locale

/**
 * Puts an alarm's words into another language with Google's translator, which runs on the phone
 * (see NOTICE.md). The words are not sent anywhere. Each language is downloaded once.
 *
 * Only the alarm editor asks for this. A ringing alarm says the words that were saved, so it never
 * waits for a translation, a download or Google. For the same reason Google's part is started here,
 * on first use, and not with the app (plugins/withWakeWordNativeAlarms.js switches that off).
 */
internal object Translate {
  private const val TAG = "WakeWordTranslate"
  private const val ENGLISH = TranslateLanguage.ENGLISH // built in: every other language goes by way of it
  private const val PLAUSIBLE = 0.1f
  private const val SURE = 0.5f
  private const val TRANSLATING_MS = 20_000L
  private const val DOWNLOADING_MS = 180_000L

  private val main = Handler(Looper.getMainLooper())
  private var started = false

  private fun start(context: Context) {
    if (!started) runCatching { MlKit.initialize(context.applicationContext) } // refuses only if it is running already
    started = true
  }

  /**
   * Finds out which language [text] is in, or null if that is hard to say, as it can be for a word or
   * two. The first of the [likely] ones that is at all plausible wins. Calls [done] on the main thread.
   */
  fun identify(context: Context, text: String, likely: List<String>, done: (String?) -> Unit) {
    main.post {
      try {
        start(context)
        val identifier = LanguageIdentification.getClient(LanguageIdentificationOptions.Builder().setConfidenceThreshold(PLAUSIBLE).build())
        identifier.identifyPossibleLanguages(text).addOnCompleteListener { task ->
          identifier.close()
          val found = if (task.isSuccessful) task.result.map { codeOf(it.languageTag) to it.confidence } else emptyList()
          done(likely.firstOrNull { code -> found.any { it.first == code } } ?: found.firstOrNull { it.first != null && it.second >= SURE }?.first)
        }
      } catch (problem: Throwable) {
        Log.w(TAG, "could not identify a language", problem)
        done(null)
      }
    }
  }

  /**
   * Translates [text] into [to]. [fetch] says when a missing language may be downloaded: "never",
   * "wifi" or "always". Languages that aren't in [keep] are cleared off the phone afterwards.
   *
   * Calls [done] once, on the main thread, with "text" and the language it was "from", or with a
   * "problem": not-ready, offline, metered, slow, full or failed.
   */
  fun translate(context: Context, text: String, to: String, fetch: String, keep: List<String>, done: (Map<String, String>) -> Unit) {
    var finished = false
    fun finish(vararg result: Pair<String, String>) {
      if (!finished) done(mapOf(*result))
      finished = true
    }
    identify(context, text, listOfNotNull(ENGLISH, codeOf(Locale.getDefault().toLanguageTag()))) { found ->
      val from = found ?: ENGLISH
      if (from == to) return@identify finish("text" to text, "from" to from)
      try {
        missing(listOf(from, to).filter { it != ENGLISH }) { missing ->
          val network = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
          if (missing) when {
            fetch == "never" -> return@missing finish("problem" to "not-ready")
            network.activeNetwork == null -> return@missing finish("problem" to "offline")
            fetch == "wifi" && network.isActiveNetworkMetered -> return@missing finish("problem" to "metered")
          }
          val translator = Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(from).setTargetLanguage(to).build())
          // Giving up only stops the waiting. The download carries on, so the next try is quicker.
          main.postDelayed({ finish("problem" to "slow") }, if (missing) DOWNLOADING_MS else TRANSLATING_MS)
          translator.downloadModelIfNeeded(DownloadConditions.Builder().build())
            .onSuccessTask { translator.translate(text) }
            .addOnCompleteListener { task ->
              translator.close()
              if (task.isSuccessful && task.result.isNotBlank()) {
                finish("text" to task.result, "from" to from)
                clearExcept(keep + from + to)
              } else {
                Log.w(TAG, "could not translate from $from to $to", task.exception)
                val full = (task.exception as? MlKitException)?.errorCode == MlKitException.NOT_ENOUGH_SPACE
                finish("problem" to if (full) "full" else "failed")
              }
            }
        }
      } catch (problem: Throwable) {
        Log.w(TAG, "could not translate from $from to $to", problem)
        finish("problem" to "failed")
      }
    }
  }

  /** Google's code for a language: "pt" for "pt-BR", null for one it can't translate or writes in another script. */
  private fun codeOf(tag: String): String? = when {
    tag.contains("-Latn") -> null
    else -> TranslateLanguage.fromLanguageTag(when (val base = tag.substringBefore('-')) { "iw" -> "he"; "fil" -> "tl"; "nb", "nn" -> "no"; else -> base })
  }

  /** Whether any of these [languages] still has to be downloaded. */
  private fun missing(languages: List<String>, then: (Boolean) -> Unit) {
    val language = languages.firstOrNull() ?: return then(false)
    RemoteModelManager.getInstance().isModelDownloaded(TranslateRemoteModel.Builder(language).build()).addOnCompleteListener { task ->
      if (task.isSuccessful && task.result) missing(languages.drop(1), then) else then(true)
    }
  }

  /** Each language takes 40 to 60 MB, so one that no alarm speaks any more goes. */
  private fun clearExcept(keep: List<String>) {
    val models = RemoteModelManager.getInstance()
    models.getDownloadedModels(TranslateRemoteModel::class.java).addOnSuccessListener { found ->
      found.filter { it.language != ENGLISH && it.language !in keep }.forEach { models.deleteDownloadedModel(it) }
    }
  }
}

package expo.modules.wakewordalarms

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.math.roundToInt

/**
 * One spoken sentence about today's weather, for alarms with "Say the weather" on.
 *
 * Uses Open-Meteo (no account or key). Only the coordinates of the city the user typed, rounded
 * to two decimals (about 1 km), leave the phone. Everything here is best effort with short
 * timeouts: the alarm has already started speaking and never waits for this.
 */
internal object WeatherLine {
  private const val PREFS = "wakeword-weather"

  fun saveLocation(context: Context, latitude: Double?, longitude: Double?) {
    val edit = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
    if (latitude == null || longitude == null) edit.clear()
    else edit.putString("lat", String.format(Locale.US, "%.2f", latitude)).putString("lon", String.format(Locale.US, "%.2f", longitude))
    edit.apply()
  }

  /** Blocking; call from a background thread. Null when there is no city, no network or no answer. */
  fun fetch(context: Context): String? {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val lat = prefs.getString("lat", null) ?: return null
    val lon = prefs.getString("lon", null) ?: return null
    val fahrenheit = Locale.getDefault().country in setOf("US", "LR", "MM")
    val url = URL(
      "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon" +
        "&current=temperature_2m,weather_code&daily=temperature_2m_max,precipitation_probability_max" +
        "&timezone=auto&forecast_days=1" + if (fahrenheit) "&temperature_unit=fahrenheit" else ""
    )
    val connection = url.openConnection() as HttpURLConnection
    return try {
      connection.connectTimeout = 3000
      connection.readTimeout = 3000
      if (connection.responseCode != 200) return null
      sentence(JSONObject(connection.inputStream.bufferedReader().use { it.readText() }))
    } catch (_: Exception) {
      null
    } finally {
      connection.disconnect()
    }
  }

  internal fun sentence(json: JSONObject): String? {
    val current = json.optJSONObject("current") ?: return null
    if (!current.has("temperature_2m")) return null
    val now = current.getDouble("temperature_2m").roundToInt()
    val daily = json.optJSONObject("daily")
    val high = daily?.optJSONArray("temperature_2m_max")?.optDouble(0)?.takeIf { !it.isNaN() }?.roundToInt()
    val rain = daily?.optJSONArray("precipitation_probability_max")?.optInt(0, -1) ?: -1
    val condition = describe(current.optInt("weather_code", -1))
    val parts = StringBuilder("It's $now ${if (kotlin.math.abs(now) == 1) "degree" else "degrees"}")
    if (condition != null) parts.append(" and ").append(condition)
    if (high != null && high > now) parts.append(", up to $high today")
    parts.append(".")
    if (rain >= 50) parts.append(" $rain% chance of rain, take an umbrella.")
    return parts.toString()
  }

  /** WMO weather codes, as used by Open-Meteo. Matches describeWeather in lib/weather.ts. */
  private fun describe(code: Int): String? = when (code) {
    0 -> "clear"
    1, 2 -> "partly cloudy"
    3 -> "cloudy"
    45, 48 -> "foggy"
    51, 53, 55, 56, 57 -> "drizzling"
    61, 63, 66, 80, 81 -> "raining"
    65, 67, 82 -> "raining hard"
    71, 73, 77, 85 -> "snowing"
    75, 86 -> "snowing hard"
    95, 96, 99 -> "stormy"
    else -> null
  }
}

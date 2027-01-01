/**
 * Weather for the wake-up, from Open-Meteo (no account, key or location permission).
 *
 * What leaves the phone: the city name while searching, and the chosen city's coordinates,
 * rounded to two decimals (about 1 km), when an alarm with weather rings. Data is CC BY 4.0
 * and must be credited in the UI; the free service is for non-commercial use.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { setWeatherLocation } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

const STORAGE_KEY = 'wakeword.weather.v1';
const TIMEOUT_MS = 5000;

export type City = { name: string; latitude: number; longitude: number };

const round = (value: number) => Math.round(value * 100) / 100;

async function getJson(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Weather service answered ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCity(): Promise<City | null> {
  try {
    const city = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? 'null') as City | null;
    return city && typeof city.latitude === 'number' && typeof city.longitude === 'number' ? city : null;
  } catch {
    return null;
  }
}

export async function saveCity(city: City) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(city));
  await syncCity(city);
}

/** The Android alarm speaks without the app open, so it keeps its own copy of the coordinates. */
export async function syncCity(city: City) {
  await setWeatherLocation(city.latitude, city.longitude).catch(() => undefined);
}

export async function searchCities(query: string): Promise<City[]> {
  const json = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=5&language=en&format=json`);
  const results = Array.isArray(json?.results) ? json.results : [];
  return results.map((item: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }) => ({
    name: [item.name, item.admin1 !== item.name ? item.admin1 : undefined, item.country].filter(Boolean).join(', '),
    latitude: round(item.latitude),
    longitude: round(item.longitude),
  }));
}

function usesFahrenheit() {
  const region = Intl.DateTimeFormat().resolvedOptions().locale.split('-').pop();
  return region === 'US' || region === 'LR' || region === 'MM';
}

/** Short line for the ring screen, e.g. "3° · raining · up to 8° · 80% rain". */
export async function fetchWeatherLine(city: City): Promise<string | null> {
  const json = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,precipitation_probability_max&timezone=auto&forecast_days=1${usesFahrenheit() ? '&temperature_unit=fahrenheit' : ''}`,
  );
  return weatherLine(json);
}

export function weatherLine(json: {
  current?: { temperature_2m?: number; weather_code?: number };
  daily?: { temperature_2m_max?: (number | null)[]; precipitation_probability_max?: (number | null)[] };
}): string | null {
  const temperature = json?.current?.temperature_2m;
  if (typeof temperature !== 'number') return null;
  const now = Math.round(temperature);
  const high = json.daily?.temperature_2m_max?.[0];
  const rain = json.daily?.precipitation_probability_max?.[0];
  const parts = [`${now}°`];
  const condition = describeWeather(json.current?.weather_code);
  if (condition) parts.push(condition);
  if (typeof high === 'number' && Math.round(high) > now) parts.push(`up to ${Math.round(high)}°`);
  if (typeof rain === 'number' && rain >= 50) parts.push(`${rain}% rain`);
  return parts.join(' · ');
}

/** WMO weather codes. Matches describe() in WeatherLine.kt. */
export function describeWeather(code?: number): string | null {
  if (code === undefined) return null;
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'foggy';
  if ([51, 53, 55, 56, 57].includes(code)) return 'drizzling';
  if ([61, 63, 66, 80, 81].includes(code)) return 'raining';
  if ([65, 67, 82].includes(code)) return 'raining hard';
  if ([71, 73, 77, 85].includes(code)) return 'snowing';
  if ([75, 86].includes(code)) return 'snowing hard';
  if ([95, 96, 99].includes(code)) return 'stormy';
  return null;
}

/** `time` is the end of the hour the amounts cover; precipitation in mm, snow in cm, chance in %. */
export type HourlyForecast = { time: number; precipitation: number; snow: number; chance: number }[];

let hourlyCache: { key: string; at: number; hours: HourlyForecast } | null = null;

/** Hour-by-hour rain and snow for the next day or so, reused for 15 minutes. */
export async function fetchHourly(city: City): Promise<HourlyForecast> {
  const key = `${city.latitude},${city.longitude}`;
  if (hourlyCache && hourlyCache.key === key && Date.now() - hourlyCache.at < 15 * 60 * 1000) return hourlyCache.hours;
  const json = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}&hourly=precipitation,snowfall,precipitation_probability&timeformat=unixtime&forecast_days=3`,
  );
  const hourly = json?.hourly;
  if (!Array.isArray(hourly?.time) || !hourly.time.length) throw new Error('Unexpected forecast');
  const hours = hourly.time.map((time: number, i: number) => ({
    time: time * 1000,
    precipitation: hourly.precipitation?.[i] ?? 0,
    snow: hourly.snowfall?.[i] ?? 0,
    chance: hourly.precipitation_probability?.[i] ?? 100,
  }));
  hourlyCache = { key, at: Date.now(), hours };
  return hours;
}

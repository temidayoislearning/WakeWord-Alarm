var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/store.js
var require_store = __commonJS({
  "../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/store.js"(exports2, module2) {
    var m = {};
    module2.exports = { getItem: async (k) => m[k] ?? null, setItem: async (k, v) => {
      m[k] = v;
    }, removeItem: async (k) => {
      delete m[k];
    } };
    module2.exports.default = module2.exports;
  }
});

// ../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/native.js
var require_native = __commonJS({
  "../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/native.js"(exports2) {
    globalThis.log = [];
    exports2.scheduleNativeAlarm = async (a) => {
      log.push(`set ${a.id} ${a.hour}:${String(a.minute).padStart(2, "0")} days=${a.days.length}`);
      return { scheduled: true };
    };
    exports2.cancelNativeAlarm = async (id) => {
      log.push("cancel " + id);
    };
    exports2.setWeatherLocation = async () => {
    };
  }
});

// ../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/rn.js
var require_rn = __commonJS({
  "../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/rn.js"(exports2, module2) {
    module2.exports = { Platform: { OS: "android" } };
  }
});

// artifacts/wakeword/lib/weather.ts
var import_async_storage = __toESM(require_store());
var import_WakeWordAlarms = __toESM(require_native());
var TIMEOUT_MS = 5e3;
var round = (value) => Math.round(value * 100) / 100;
async function getJson(url) {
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
async function searchCities(query) {
  const json = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=5&language=en&format=json`);
  const results = Array.isArray(json?.results) ? json.results : [];
  return results.map((item) => ({
    name: [item.name, item.admin1 !== item.name ? item.admin1 : void 0, item.country].filter(Boolean).join(", "),
    latitude: round(item.latitude),
    longitude: round(item.longitude)
  }));
}
function usesFahrenheit() {
  const region = Intl.DateTimeFormat().resolvedOptions().locale.split("-").pop();
  return region === "US" || region === "LR" || region === "MM";
}
async function fetchWeatherLine(city) {
  const json = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}&current=temperature_2m,weather_code&daily=temperature_2m_max,precipitation_probability_max&timezone=auto&forecast_days=1${usesFahrenheit() ? "&temperature_unit=fahrenheit" : ""}`
  );
  return weatherLine(json);
}
function weatherLine(json) {
  const temperature = json?.current?.temperature_2m;
  if (typeof temperature !== "number") return null;
  const now = Math.round(temperature);
  const high = json.daily?.temperature_2m_max?.[0];
  const rain = json.daily?.precipitation_probability_max?.[0];
  const parts = [`${now}\xB0`];
  const condition = describeWeather(json.current?.weather_code);
  if (condition) parts.push(condition);
  if (typeof high === "number" && Math.round(high) > now) parts.push(`up to ${Math.round(high)}\xB0`);
  if (typeof rain === "number" && rain >= 50) parts.push(`${rain}% rain`);
  return parts.join(" \xB7 ");
}
function describeWeather(code) {
  if (code === void 0) return null;
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "drizzling";
  if ([61, 63, 66, 80, 81].includes(code)) return "raining";
  if ([65, 67, 82].includes(code)) return "raining hard";
  if ([71, 73, 77, 85].includes(code)) return "snowing";
  if ([75, 86].includes(code)) return "snowing hard";
  if ([95, 96, 99].includes(code)) return "stormy";
  return null;
}
var hourlyCache = null;
async function fetchHourly(city) {
  const key = `${city.latitude},${city.longitude}`;
  if (hourlyCache && hourlyCache.key === key && Date.now() - hourlyCache.at < 15 * 60 * 1e3) return hourlyCache.hours;
  const json = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}&hourly=precipitation,snowfall,precipitation_probability&timeformat=unixtime&forecast_days=3`
  );
  const hourly = json?.hourly;
  if (!Array.isArray(hourly?.time) || !hourly.time.length) throw new Error("Unexpected forecast");
  const hours = hourly.time.map((time, i) => ({
    time: time * 1e3,
    precipitation: hourly.precipitation?.[i] ?? 0,
    snow: hourly.snowfall?.[i] ?? 0,
    chance: hourly.precipitation_probability?.[i] ?? 100
  }));
  hourlyCache = { key, at: Date.now(), hours };
  return hours;
}

// artifacts/wakeword/lib/earlyRing.ts
var import_async_storage2 = __toESM(require_store());
var import_react_native = __toESM(require_rn());
var import_WakeWordAlarms2 = __toESM(require_native());
var HOUR = 60 * 60 * 1e3;
function badWeather(hours, from, alarmAt) {
  const during = hours.filter((hour) => hour.time > from && hour.time - HOUR < alarmAt + 2 * HOUR);
  if (during.some((hour) => hour.snow >= 0.1 && hour.chance >= 50)) return "snow";
  return during.some((hour) => hour.precipitation >= 0.5 && hour.chance >= 50) ? "rain" : null;
}
var queue = Promise.resolve();

// ../../../tmp/claude-0/s/512036357655/scratchpad/bedtest/live.ts
(async () => {
  const cities = await searchCities("London");
  console.log("search:", JSON.stringify(cities.slice(0, 3)));
  console.log("no match:", JSON.stringify(await searchCities("zzqqxxy")));
  for (const city of [cities[0], (await searchCities("Lagos"))[0], (await searchCities("Bergen"))[0], (await searchCities("Fairbanks"))[0]]) {
    const hours = await fetchHourly(city);
    const now = Date.now();
    const wet = hours.filter((h) => h.time > now && h.chance >= 50 && (h.precipitation >= 0.5 || h.snow >= 0.1));
    console.log(city.name, "| line:", await fetchWeatherLine(city), "| hours:", hours.length, "first:", new Date(hours[0].time).toISOString(), "gap min:", (hours[1].time - hours[0].time) / 6e4, "| wet hours ahead:", wet.length, wet[0] ? new Date(wet[0].time).toISOString() + " " + JSON.stringify(wet[0]) : "", wet[0] ? "-> " + badWeather(hours, wet[0].time - 36e5, wet[0].time) : "");
  }
})().catch((e) => {
  console.error("FAILED", e);
  process.exit(1);
});

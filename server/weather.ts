import { getSettings } from "./settings.ts";

const WMO: Record<number, string> = {
  0: "clear sky",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "freezing fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  56: "freezing drizzle",
  57: "freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "freezing rain",
  67: "freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light showers",
  81: "showers",
  82: "heavy showers",
  85: "snow showers",
  86: "snow showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with hail",
};

export interface WeatherOutcome {
  ok: boolean;
  summary: string;
  data?: unknown;
}

async function fetchJson(url: string, timeoutMs = 9000): Promise<any> {
  const res = await fetch(url, {
    headers: { "User-Agent": "AELI/1.0 (personal assistant)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Weather service returned ${res.status}.`);
  return res.json();
}

interface Place {
  name: string;
  lat: number;
  lon: number;
}

async function resolvePlace(query: string): Promise<Place> {
  const geo = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`,
  );
  const hit = geo?.results?.[0];
  if (!hit) throw new Error(`I could not find a place called "${query}".`);
  return {
    name: [hit.name, hit.admin1, hit.country].filter(Boolean).join(", "),
    lat: Number(hit.latitude),
    lon: Number(hit.longitude),
  };
}

/** Approximate place from the network address. Used only when no city is set. */
async function approximatePlace(): Promise<Place> {
  const ip = await fetchJson("https://ipapi.co/json/");
  if (typeof ip?.latitude !== "number" || typeof ip?.longitude !== "number") throw new Error("No location data.");
  return {
    name: [ip.city, ip.region, ip.country_name].filter(Boolean).join(", ") || "your area",
    lat: ip.latitude,
    lon: ip.longitude,
  };
}

export async function weatherReport(place: unknown, when: unknown): Promise<WeatherOutcome> {
  const asked = String(place ?? "").trim();
  const saved = getSettings().location.trim();
  const query = asked || saved;
  const dayIndex = /tomorrow/i.test(String(when ?? "")) ? 1 : 0;

  let spot: Place;
  try {
    spot = query ? await resolvePlace(query) : await approximatePlace();
  } catch (err) {
    return {
      ok: false,
      summary: `I could not find the weather place. ${(err as Error).message} Set your city in the Access panel, then ask again.`,
    };
  }

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${spot.lat}&longitude=${spot.lon}` +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m" +
      "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code" +
      "&timezone=auto&forecast_days=2";
    const data = await fetchJson(url);
    const current = data?.current;
    const daily = data?.daily;
    if (!current || !daily) return { ok: false, summary: "The weather service gave no data." };

    const code = Number(daily.weather_code?.[dayIndex] ?? current.weather_code);
    const sky = WMO[code] ?? "mixed weather";
    const high = Math.round(Number(daily.temperature_2m_max?.[dayIndex]));
    const low = Math.round(Number(daily.temperature_2m_min?.[dayIndex]));
    const rain = daily.precipitation_probability_max?.[dayIndex];
    const nowTemp = Math.round(Number(current.temperature_2m));
    const feels = Math.round(Number(current.apparent_temperature));
    const wind = Math.round(Number(current.wind_speed_10m));

    const whenText = dayIndex === 1 ? "Tomorrow in" : "Today in";
    let summary =
      dayIndex === 1
        ? `${whenText} ${spot.name}: ${sky}, high ${high} degrees, low ${low} degrees`
        : `${whenText} ${spot.name} it is ${nowTemp} degrees with ${sky}, feeling like ${feels} degrees. High ${high}, low ${low}`;
    if (rain != null && Number.isFinite(Number(rain))) summary += `, rain chance ${Math.round(Number(rain))} percent`;
    summary += `. Wind ${wind} kilometres per hour.`;

    return {
      ok: true,
      summary,
      data: {
        place: spot.name,
        when: dayIndex === 1 ? "tomorrow" : "today",
        temperature: nowTemp,
        feelsLike: feels,
        high,
        low,
        sky,
        rainChance: rain ?? null,
        wind,
        humidity: current.relative_humidity_2m ?? null,
      },
    };
  } catch (err) {
    return { ok: false, summary: `The weather service did not answer. ${(err as Error).message}` };
  }
}

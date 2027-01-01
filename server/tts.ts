/**
 * Text-to-speech provider layer.
 *
 * ElevenLabs is the preferred provider. The API key stays on the server and is
 * never sent to the browser. When no key is set, the browser uses its own
 * system voices, so AELI keeps speaking.
 *
 * The browser asks POST /api/tts for one answer and gets MP3 audio back.
 * Audio is not streamed yet: AELI requests the whole answer, then plays it.
 */
import { getSettings, type Settings } from "./settings.ts";
import { voiceLanguage, type ReplyLang } from "./language.ts";

const DEFAULT_BASE = "https://api.elevenlabs.io";
const DEFAULT_MODEL = "eleven_multilingual_v2";
const VOICE_CACHE_MS = 10 * 60 * 1000;

export interface TtsInfo {
  /** True when an ElevenLabs key is present on the server. */
  configured: boolean;
  /** The provider that will actually speak: "elevenlabs" or "local". */
  provider: "elevenlabs" | "local";
  model: string;
  /** Why ElevenLabs is off, when it is off. */
  reason: string;
}

export interface ElevenVoice {
  id: string;
  name: string;
  category: string;
  labels: Record<string, string>;
  /** ISO 639-1 codes the voice is verified for, when ElevenLabs reports them. */
  languages: string[];
}

export class TtsError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function apiKey(): string {
  return (process.env.ELEVENLABS_API_KEY ?? "").trim();
}

function baseUrl(): string {
  return (process.env.ELEVENLABS_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
}

function modelId(): string {
  return (process.env.ELEVENLABS_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

export function ttsInfo(): TtsInfo {
  const configured = apiKey().length > 0;
  return {
    configured,
    provider: configured ? "elevenlabs" : "local",
    model: configured ? modelId() : "",
    reason: configured ? "" : "ELEVENLABS_API_KEY is not set in .env",
  };
}

let voiceCache: { at: number; voices: ElevenVoice[] } | null = null;

function detailMessage(text: string, status: number): string {
  try {
    const parsed = JSON.parse(text) as { detail?: unknown };
    const detail = parsed.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object") {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
  } catch {
    /* not JSON */
  }
  return text.slice(0, 200) || `HTTP ${status}`;
}

/** Real voices from the owner's ElevenLabs account. Cached for 10 minutes. */
export async function listElevenVoices(): Promise<ElevenVoice[]> {
  const key = apiKey();
  if (!key) throw new TtsError("ELEVENLABS_API_KEY is not set in .env", 503);
  if (voiceCache && Date.now() - voiceCache.at < VOICE_CACHE_MS) return voiceCache.voices;

  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/v1/voices`, {
      headers: { "xi-api-key": key, Accept: "application/json" },
    });
  } catch (err) {
    throw new TtsError(`Cannot reach ElevenLabs: ${(err as Error).message}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new TtsError(`ElevenLabs error ${res.status}: ${detailMessage(text, res.status)}`, res.status === 401 ? 401 : 502);
  }
  const json = (await res.json()) as {
    voices?: Array<{
      voice_id?: string;
      name?: string;
      category?: string;
      labels?: Record<string, unknown>;
      verified_languages?: Array<{ language?: string }>;
    }>;
  };
  const voices: ElevenVoice[] = (json.voices ?? [])
    .filter((v) => typeof v.voice_id === "string" && v.voice_id.length > 0)
    .map((v) => {
      const labels: Record<string, string> = {};
      for (const [k, val] of Object.entries(v.labels ?? {})) {
        if (typeof val === "string" && val.trim()) labels[k] = val.trim();
      }
      const languages = new Set<string>();
      for (const item of v.verified_languages ?? []) {
        if (typeof item.language === "string" && item.language) languages.add(item.language.toLowerCase());
      }
      const labelLanguage = (labels.language ?? "").toLowerCase();
      if (labelLanguage.includes("hindi")) languages.add("hi");
      if (labelLanguage.includes("english")) languages.add("en");
      return {
        id: v.voice_id as string,
        name: (v.name ?? "Voice").trim(),
        category: v.category ?? "",
        labels,
        languages: [...languages],
      };
    });
  voiceCache = { at: Date.now(), voices };
  return voices;
}

function scoreVoice(voice: ElevenVoice, lang: "en" | "hi"): number {
  let score = 0;
  const labelLanguage = (voice.labels.language ?? "").toLowerCase();
  const accent = (voice.labels.accent ?? "").toLowerCase();
  if (lang === "hi") {
    if (voice.languages.includes("hi") || labelLanguage.includes("hindi")) score += 20;
    if (accent.includes("indian")) score += 6;
  } else {
    if (voice.languages.includes("en") || labelLanguage.includes("english")) score += 10;
    if (accent.includes("indian")) score += 8;
    else if (accent.includes("british") || accent.includes("american")) score += 3;
  }
  // Premade voices work on every account without extra setup.
  if (voice.category === "premade") score += 2;
  return score;
}

/**
 * Which voice reads this reply. The owner's chosen voice wins. Otherwise AELI
 * picks a real voice from the owner's own ElevenLabs voice list that fits the
 * language, so no voice ID is hardcoded.
 */
export async function resolveVoiceId(lang: ReplyLang, settings: Settings = getSettings()): Promise<string> {
  const voiceLang = voiceLanguage(lang);
  const chosen = (voiceLang === "hi" ? settings.hindiVoice : settings.englishVoice).trim();
  const voices = await listElevenVoices();
  if (chosen && voices.some((v) => v.id === chosen)) return chosen;
  if (!voices.length) throw new TtsError("The ElevenLabs account has no voices.");
  const ranked = [...voices].sort((a, b) => scoreVoice(b, voiceLang) - scoreVoice(a, voiceLang));
  return ranked[0].id;
}

function cleanForSpeech(text: string): string {
  return text
    .replace(/[*_#`>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3000);
}

/** One finished answer as MP3 audio from ElevenLabs. */
export async function synthesize(
  text: string,
  lang: ReplyLang,
  settings: Settings = getSettings(),
): Promise<{ audio: ArrayBuffer; contentType: string; voiceId: string }> {
  const key = apiKey();
  if (!key) throw new TtsError("ELEVENLABS_API_KEY is not set in .env", 503);
  const clean = cleanForSpeech(text);
  if (!clean) throw new TtsError("There is no text to speak.", 400);
  const voiceId = await resolveVoiceId(lang, settings);

  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: clean,
        model_id: modelId(),
        voice_settings: {
          stability: settings.voiceStability,
          similarity_boost: settings.voiceSimilarity,
          style: 0,
          use_speaker_boost: true,
        },
      }),
    });
  } catch (err) {
    throw new TtsError(`Cannot reach ElevenLabs: ${(err as Error).message}`);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new TtsError(`ElevenLabs error ${res.status}: ${detailMessage(detail, res.status)}`, res.status === 401 ? 401 : 502);
  }
  const audio = await res.arrayBuffer();
  if (!audio.byteLength) throw new TtsError("ElevenLabs returned no audio.");
  return { audio, contentType: res.headers.get("content-type") || "audio/mpeg", voiceId };
}

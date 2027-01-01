import { db } from "./db.ts";

export interface Access {
  weather: boolean;
  web: boolean;
  apps: boolean;
  media: boolean;
  volume: boolean;
  files: boolean;
  screen: boolean;
  keyboard: boolean;
  messages: boolean;
}

export type CaptureMode = "full" | "window" | "region";
export type VisionChoice = "auto" | "groq" | "openai" | "openrouter" | "custom" | "off";
/** Conversation language: one language only, automatic detection, or Hinglish-friendly. */
export type LanguageMode = "english" | "hindi" | "auto" | "hinglish";
/** Speech output provider: ElevenLabs when a key is set, or the local system voices. */
export type TtsProvider = "auto" | "elevenlabs" | "local";

const DEFAULTS = {
  responseStyle: "conversational",
  /** Conversation language preference. Stored in the account settings. */
  languageMode: "english" as LanguageMode,
  /** ElevenLabs voice IDs for English and Hindi. Empty means AELI picks one from the account. */
  englishVoice: "",
  hindiVoice: "",
  /** auto = ElevenLabs when a key is set, otherwise local voices. */
  ttsProvider: "auto" as TtsProvider,
  /** ElevenLabs voice tuning. Used only when ElevenLabs is active. */
  voiceStability: 0.5,
  voiceSimilarity: 0.75,
  /** Local system voice for English, and the fallback when no cloud voice is used. */
  voiceName: "",
  /** Local system voice for Hindi, used when ElevenLabs is off. */
  hindiVoiceName: "",
  voiceRate: 1,
  voicePitch: 1.02,
  /** Output loudness, 0 to 1. */
  voiceVolume: 1,
  wakeWord: "aeli",
  continuousMode: false,
  voiceActivation: true,
  memoryEnabled: true,
  autospeak: true,
  /** Show what AELI says as small captions on the main screen. Off by default. */
  voiceCaptions: false,
  /** Let the owner interrupt a spoken answer with their voice. */
  voiceInterruption: true,
  /** Open the microphone again after AELI finishes speaking. */
  autoListening: true,
  confirmSensitive: true,
  addressAs: "",
  /** City for the weather. Empty means AELI asks the network for an approximate place. */
  location: "",
  /** The person who built AELI. AELI states this honestly. */
  creator: "Yogesh",
  /** Screen awareness is OFF by default. The owner must turn it on. */
  screenAwareness: false,
  /** What one capture includes: the full screen, one window, or a chosen region. */
  screenCaptureMode: "full" as CaptureMode,
  /** Which vision model reads a captured screen. "auto" uses what .env provides. */
  visionProvider: "auto" as VisionChoice,
  /** Minutes that a captured screen context stays fresh for follow-up questions. */
  screenContextMinutes: 5,
  /** Show the native AELI floating window from the Windows companion. Off by default. */
  desktopFloating: false,
  /** Keep the companion floating window above other windows. */
  desktopAlwaysOnTop: true,
  /** Companion global shortcuts. */
  shortcutToggle: "Ctrl+Shift+Space",
  shortcutListen: "Ctrl+Shift+A",
  shortcutCapture: "Ctrl+Shift+S",
  /** Start the companion with Windows. Off unless the owner turns it on. */
  startWithWindows: false,
  /** Owner-granted device access. A tool is refused when its access is off. */
  access: {
    weather: true,
    web: true,
    apps: true,
    media: true,
    volume: true,
    files: true,
    screen: true,
    keyboard: false,
    messages: false,
  } as Access,
};

export type Settings = { [K in keyof typeof DEFAULTS]: (typeof DEFAULTS)[K] };

/** The safe default of every setting, for reset commands. */
export const SETTING_DEFAULTS = DEFAULTS;

/** Keys that the Windows companion needs to configure its floating window. */
export const DESKTOP_KEYS = [
  "desktopFloating",
  "desktopAlwaysOnTop",
  "shortcutToggle",
  "shortcutListen",
  "shortcutCapture",
  "startWithWindows",
  "screenCaptureMode",
] as const;

const LANGUAGE_MODES: LanguageMode[] = ["english", "hindi", "auto", "hinglish"];
const TTS_PROVIDERS: TtsProvider[] = ["auto", "elevenlabs", "local"];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function desktopSettings(settings: Settings = getSettings()) {
  return {
    floating: settings.desktopFloating === true,
    alwaysOnTop: settings.desktopAlwaysOnTop !== false,
    shortcuts: {
      toggle: settings.shortcutToggle || "Ctrl+Shift+Space",
      listen: settings.shortcutListen || "Ctrl+Shift+A",
      capture: settings.shortcutCapture || "Ctrl+Shift+S",
    },
    startWithWindows: settings.startWithWindows === true,
    captureMode: settings.screenCaptureMode,
  };
}

export function getSettings(): Settings {
  const rows = db.query("SELECT key, value FROM settings").all() as Array<{ key: string; value: string }>;
  const stored: Record<string, unknown> = {};
  for (const row of rows) {
    try {
      stored[row.key] = JSON.parse(row.value);
    } catch {
      stored[row.key] = row.value;
    }
  }
  const merged = { ...DEFAULTS, ...stored } as Settings;
  // Keep the access map complete when an older database holds a partial map.
  merged.access = { ...DEFAULTS.access, ...(stored.access as Partial<Access> | undefined) };
  // Unknown values fall back to the safe default.
  if (!["full", "window", "region"].includes(merged.screenCaptureMode)) merged.screenCaptureMode = "full";
  if (!["auto", "groq", "openai", "openrouter", "custom", "off"].includes(merged.visionProvider)) merged.visionProvider = "auto";
  if (!LANGUAGE_MODES.includes(merged.languageMode)) merged.languageMode = "english";
  if (!TTS_PROVIDERS.includes(merged.ttsProvider)) merged.ttsProvider = "auto";
  const minutes = Number(merged.screenContextMinutes);
  merged.screenContextMinutes = Number.isFinite(minutes) ? clamp(Math.round(minutes), 1, 120) : 5;
  const rate = Number(merged.voiceRate);
  merged.voiceRate = Number.isFinite(rate) ? clamp(rate, 0.6, 1.8) : 1;
  const pitch = Number(merged.voicePitch);
  merged.voicePitch = Number.isFinite(pitch) ? clamp(pitch, 0.6, 1.6) : 1.02;
  const volume = Number(merged.voiceVolume);
  merged.voiceVolume = Number.isFinite(volume) ? clamp(volume, 0, 1) : 1;
  const stability = Number(merged.voiceStability);
  merged.voiceStability = Number.isFinite(stability) ? clamp(stability, 0, 1) : 0.5;
  const similarity = Number(merged.voiceSimilarity);
  merged.voiceSimilarity = Number.isFinite(similarity) ? clamp(similarity, 0, 1) : 0.75;
  return merged;
}

export function saveSettings(patch: Record<string, unknown>): Settings {
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULTS)) continue;
    if (key === "access" && value && typeof value === "object") {
      const current = getSettings().access;
      const next = { ...current, ...(value as Partial<Access>) };
      db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        key,
        JSON.stringify(next),
      );
      continue;
    }
    db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
      key,
      JSON.stringify(value),
    );
  }
  return getSettings();
}

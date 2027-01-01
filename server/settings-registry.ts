/**
 * Structured settings registry.
 *
 * Every setting the owner can change has an id, a label, a description, a
 * type, allowed values, a scope and a validation rule. The language model can
 * only change settings through this registry (the change_setting tool). It
 * cannot invent a setting and it cannot write arbitrary state.
 *
 * The manual Settings panel writes through the same store, so a change from
 * voice and a change by hand always land on the same value.
 */
import { audit } from "./audit.ts";
import { configureDevices } from "./devices/hub.ts";
import {
  DESKTOP_KEYS,
  desktopSettings,
  getSettings,
  saveSettings,
  SETTING_DEFAULTS,
  type LanguageMode,
  type Settings,
  type TtsProvider,
} from "./settings.ts";
import { listElevenVoices, ttsInfo } from "./tts.ts";

export type SettingScope = "account" | "device";
export type Section =
  | "language"
  | "voice"
  | "listening"
  | "reasoning"
  | "memory"
  | "screen"
  | "desktop"
  | "access";

export interface SettingDef {
  /** Stable id, for example "languageMode" or "access.screen". */
  id: string;
  key: keyof Settings;
  accessKey?: keyof Settings["access"];
  label: string;
  description: string;
  section: Section;
  /** Account-wide settings are the same on every device later. Device settings stay local. */
  scope: SettingScope;
  type: "boolean" | "enum" | "number" | "string";
  values?: string[];
  /** Spoken or typed words that mean one of the allowed values. */
  synonyms?: Record<string, string>;
  /** Other names the owner or the model may use for this setting. */
  aliases?: string[];
  min?: number;
  max?: number;
  step?: number;
  /** The stored number is 0 to 1 and shown as a percent. */
  percent?: boolean;
  /** Voice changes need the owner's explicit yes first. */
  confirm?: boolean;
  /** Manual only. Not offered to the model or to voice commands. */
  noVoice?: boolean;
  /** Only meaningful when ElevenLabs is configured. */
  cloudOnly?: boolean;
}

const ACCESS_LABELS: Record<keyof Settings["access"], string> = {
  weather: "Weather",
  web: "Web search",
  apps: "Applications",
  media: "Media",
  volume: "Sound control",
  files: "Your files",
  screen: "Screen capture",
  keyboard: "Keyboard typing",
  messages: "WhatsApp sending",
};

const ACCESS_DESCRIPTIONS: Record<keyof Settings["access"], string> = {
  weather: "Allow weather lookups.",
  web: "Allow web search and reading public pages.",
  apps: "Allow launching and switching approved applications.",
  media: "Allow play, pause and skip media keys.",
  volume: "Allow changing the laptop volume.",
  files: "Allow opening and searching approved folders.",
  screen: "Allow the screen capture tool on the laptop.",
  keyboard: "Allow typing text and pressing keys on the laptop.",
  messages: "Allow sending approved WhatsApp messages.",
};

const accessDefs: SettingDef[] = (Object.keys(ACCESS_LABELS) as Array<keyof Settings["access"]>).map((key) => ({
  id: `access.${key}`,
  key: "access" as keyof Settings,
  accessKey: key,
  label: `${ACCESS_LABELS[key]} access`,
  description: ACCESS_DESCRIPTIONS[key],
  section: "access" as Section,
  scope: "device" as SettingScope,
  type: "boolean" as const,
  confirm: true,
  aliases: [`${key} access`, `allow ${key}`, `access ${key}`],
}));

export const SETTING_DEFS: SettingDef[] = [
  {
    id: "languageMode",
    key: "languageMode",
    label: "Language",
    description: "Conversation language: english, hindi, auto (detect the owner's language) or hinglish.",
    section: "language",
    scope: "account",
    type: "enum",
    values: ["english", "hindi", "auto", "hinglish"],
    synonyms: {
      en: "english",
      "english only": "english",
      hi: "hindi",
      "hindi only": "hindi",
      हिंदी: "hindi",
      हिन्दी: "hindi",
      "auto detect": "auto",
      automatic: "auto",
      "automatic detection": "auto",
      mixed: "hinglish",
      "hindi english": "hinglish",
    },
    aliases: ["language", "reply language", "preferred language"],
  },
  {
    id: "englishVoice",
    key: "englishVoice",
    label: "English voice",
    description: "ElevenLabs voice for English. Empty means AELI picks the best English voice in the account.",
    section: "language",
    scope: "account",
    type: "string",
    cloudOnly: true,
    aliases: ["english elevenlabs voice", "english voice id"],
  },
  {
    id: "hindiVoice",
    key: "hindiVoice",
    label: "Hindi voice",
    description: "ElevenLabs voice for Hindi. Empty means AELI picks the best Hindi voice in the account.",
    section: "language",
    scope: "account",
    type: "string",
    cloudOnly: true,
    aliases: ["hindi elevenlabs voice", "hindi voice id"],
  },
  {
    id: "ttsProvider",
    key: "ttsProvider",
    label: "Voice provider",
    description: "auto (ElevenLabs when a key is set), elevenlabs, or local (the computer voices).",
    section: "voice",
    scope: "device",
    type: "enum",
    values: ["auto", "elevenlabs", "local"],
    synonyms: { default: "auto", elevenlabs: "elevenlabs", "eleven labs": "elevenlabs", system: "local", browser: "local", offline: "local" },
    aliases: ["voice engine", "speech provider", "voice provider"],
  },
  {
    id: "voiceRate",
    key: "voiceRate",
    label: "Speaking speed",
    description: "How fast AELI speaks. 0.6 is slow, 1 is normal, 1.8 is fast.",
    section: "voice",
    scope: "account",
    type: "number",
    min: 0.6,
    max: 1.8,
    step: 0.05,
    aliases: ["speed", "speaking speed", "voice speed"],
  },
  {
    id: "voicePitch",
    key: "voicePitch",
    label: "Voice pitch",
    description: "Pitch of the local system voice, from 0.6 to 1.6. Normal is about 1.",
    section: "voice",
    scope: "device",
    type: "number",
    min: 0.6,
    max: 1.6,
    step: 0.02,
    aliases: ["pitch"],
  },
  {
    id: "voiceVolume",
    key: "voiceVolume",
    label: "Voice volume",
    description: "How loud AELI speaks, from 0 to 100 percent.",
    section: "voice",
    scope: "device",
    type: "number",
    min: 0,
    max: 1,
    step: 0.05,
    percent: true,
    aliases: ["output volume", "loudness", "volume of your voice"],
  },
  {
    id: "voiceStability",
    key: "voiceStability",
    label: "Voice stability",
    description: "ElevenLabs stability, 0 to 1. Higher is steadier, lower has more expression.",
    section: "voice",
    scope: "account",
    type: "number",
    min: 0,
    max: 1,
    step: 0.05,
    percent: true,
    cloudOnly: true,
    aliases: ["stability"],
  },
  {
    id: "voiceSimilarity",
    key: "voiceSimilarity",
    label: "Voice similarity",
    description: "ElevenLabs similarity boost, 0 to 1.",
    section: "voice",
    scope: "account",
    type: "number",
    min: 0,
    max: 1,
    step: 0.05,
    percent: true,
    cloudOnly: true,
    aliases: ["similarity", "similarity boost", "clarity"],
  },
  {
    id: "autospeak",
    key: "autospeak",
    label: "Speak replies aloud",
    description: "Read every answer aloud.",
    section: "voice",
    scope: "device",
    type: "boolean",
    aliases: ["automatic speech playback", "speak replies", "voice output"],
  },
  {
    id: "voiceName",
    key: "voiceName",
    label: "Local English voice",
    description: "Name of the computer voice for English. Empty picks the best one.",
    section: "voice",
    scope: "device",
    type: "string",
    noVoice: true,
  },
  {
    id: "hindiVoiceName",
    key: "hindiVoiceName",
    label: "Local Hindi voice",
    description: "Name of the computer voice for Hindi when ElevenLabs is off. Empty picks the best one.",
    section: "voice",
    scope: "device",
    type: "string",
    noVoice: true,
  },
  {
    id: "voiceCaptions",
    key: "voiceCaptions",
    label: "Voice captions",
    description: "Show the spoken answer as small lines at the bottom of the screen.",
    section: "voice",
    scope: "account",
    type: "boolean",
    aliases: ["captions", "subtitles"],
  },
  {
    id: "voiceActivation",
    key: "voiceActivation",
    label: "Voice activation",
    description: "Wait for the wake word, then listen until the owner says sleep. Off means always-listening conversation mode.",
    section: "listening",
    scope: "device",
    type: "boolean",
    aliases: ["wake word", "hands free", "hands-free activation"],
  },
  {
    id: "wakeWord",
    key: "wakeWord",
    label: "Wake word",
    description: "The word that wakes AELI from sleep.",
    section: "listening",
    scope: "device",
    type: "string",
    noVoice: true,
    aliases: ["wake word phrase"],
  },
  {
    id: "continuousMode",
    key: "continuousMode",
    label: "Keep the conversation open",
    description: "Do not end the listening session after each reply.",
    section: "listening",
    scope: "device",
    type: "boolean",
    aliases: ["continuous conversation", "keep conversation open"],
  },
  {
    id: "autoListening",
    key: "autoListening",
    label: "Automatic listening",
    description: "Turn the microphone back on after each reply.",
    section: "listening",
    scope: "device",
    type: "boolean",
  },
  {
    id: "voiceInterruption",
    key: "voiceInterruption",
    label: "Voice interruption",
    description: "Let the owner stop a spoken answer by speaking over it or saying stop.",
    section: "listening",
    scope: "device",
    type: "boolean",
    aliases: ["interruption", "barge in", "interrupt"],
  },
  {
    id: "responseStyle",
    key: "responseStyle",
    label: "Response style",
    description: "brief, conversational, or detailed.",
    section: "reasoning",
    scope: "account",
    type: "enum",
    values: ["brief", "conversational", "detailed"],
    synonyms: { short: "brief", quick: "brief", natural: "conversational", normal: "conversational", full: "detailed", analysis: "detailed" },
    aliases: ["answer style", "reply style", "style"],
  },
  {
    id: "addressAs",
    key: "addressAs",
    label: "Address the owner as",
    description: "Optional name AELI uses for the owner.",
    section: "reasoning",
    scope: "account",
    type: "string",
    aliases: ["name", "owner name"],
  },
  {
    id: "location",
    key: "location",
    label: "City",
    description: "City used for weather questions.",
    section: "reasoning",
    scope: "account",
    type: "string",
    aliases: ["city", "weather city"],
  },
  {
    id: "memoryEnabled",
    key: "memoryEnabled",
    label: "Memory",
    description: "Use persistent memory about the owner.",
    section: "memory",
    scope: "account",
    type: "boolean",
    aliases: ["persistent memory", "use memory"],
  },
  {
    id: "screenAwareness",
    key: "screenAwareness",
    label: "Screen awareness",
    description: "Allow one screenshot when the owner asks. Off by default.",
    section: "screen",
    scope: "device",
    type: "boolean",
    confirm: true,
    aliases: ["screen capture", "screen access"],
  },
  {
    id: "screenCaptureMode",
    key: "screenCaptureMode",
    label: "Capture mode",
    description: "full screen, one application window, or a selected region.",
    section: "screen",
    scope: "device",
    type: "enum",
    values: ["full", "window", "region"],
    synonyms: { "full screen": "full", screen: "full", "active window": "window", "application window": "window", area: "region", "selected region": "region", selection: "region" },
    aliases: ["screen capture mode", "screenshot mode"],
  },
  {
    id: "visionProvider",
    key: "visionProvider",
    label: "Vision provider",
    description: "auto, groq, openai, openrouter, custom, or off.",
    section: "screen",
    scope: "device",
    type: "enum",
    values: ["auto", "groq", "openai", "openrouter", "custom", "off"],
    synonyms: { disable: "off", disabled: "off", none: "off" },
    aliases: ["vision model", "screen understanding model"],
  },
  {
    id: "screenContextMinutes",
    key: "screenContextMinutes",
    label: "Screen context expiry",
    description: "Minutes a captured screen stays usable for follow-up questions, 1 to 120.",
    section: "screen",
    scope: "device",
    type: "number",
    min: 1,
    max: 120,
    step: 1,
    aliases: ["screen expiry", "screen context time"],
  },
  {
    id: "desktopFloating",
    key: "desktopFloating",
    label: "Floating window",
    description: "Show the AELI floating window from the Windows companion.",
    section: "desktop",
    scope: "device",
    type: "boolean",
    aliases: ["floating window", "desktop floating"],
  },
  {
    id: "desktopAlwaysOnTop",
    key: "desktopAlwaysOnTop",
    label: "Floating window on top",
    description: "Keep the companion floating window above other windows.",
    section: "desktop",
    scope: "device",
    type: "boolean",
    aliases: ["always on top"],
  },
  {
    id: "startWithWindows",
    key: "startWithWindows",
    label: "Start with Windows",
    description: "Start the companion when Windows starts.",
    section: "desktop",
    scope: "device",
    type: "boolean",
    confirm: true,
    aliases: ["startup", "autostart", "start with windows"],
  },
  {
    id: "shortcutToggle",
    key: "shortcutToggle",
    label: "Show / hide shortcut",
    description: "Global shortcut that shows or hides the floating window.",
    section: "desktop",
    scope: "device",
    type: "string",
    noVoice: true,
  },
  {
    id: "shortcutListen",
    key: "shortcutListen",
    label: "Listen shortcut",
    description: "Global shortcut that starts listening.",
    section: "desktop",
    scope: "device",
    type: "string",
    noVoice: true,
  },
  {
    id: "shortcutCapture",
    key: "shortcutCapture",
    label: "Capture shortcut",
    description: "Global shortcut that captures the screen.",
    section: "desktop",
    scope: "device",
    type: "string",
    noVoice: true,
  },
  ...accessDefs,
];

const TRUE_WORDS = new Set(["true", "on", "yes", "enable", "enabled", "1", "chalu", "haan", "हाँ"]);
const FALSE_WORDS = new Set(["false", "off", "no", "disable", "disabled", "0", "band", "nahi", "नहीं"]);

function normalize(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[\s_-]+/g, " ")
    .replace(/^(?:the|my|your)\s+/, "");
}

export function findSettingDef(input: string): SettingDef | null {
  const raw = input.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const spaced = normalize(raw);
  for (const def of SETTING_DEFS) {
    if (def.id.toLowerCase() === lower) return def;
    if (def.id.toLowerCase() === spaced.replace(/\s+/g, "")) return def;
    if (normalize(def.label) === spaced) return def;
    if (def.aliases?.some((alias) => normalize(alias) === spaced)) return def;
  }
  return null;
}

export function currentSettingValue(def: SettingDef): unknown {
  const settings = getSettings();
  if (def.accessKey) return settings.access[def.accessKey];
  return settings[def.key];
}

export function formatSettingValue(def: SettingDef, value: unknown): string {
  if (def.type === "boolean") return value ? "on" : "off";
  if (def.type === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    if (def.percent) return `${Math.round(n * 100)}%`;
    if (def.id === "voiceRate") return n.toFixed(2);
    return String(Math.round(n * 100) / 100);
  }
  if (def.type === "enum") {
    const id = String(value);
    if (id === "") return "automatic";
    return id.charAt(0).toUpperCase() + id.slice(1);
  }
  const text = String(value ?? "");
  if (def.id === "englishVoice" || def.id === "hindiVoice") return text || "Automatic";
  return text || "empty";
}

export interface ParsedValue {
  ok: boolean;
  value?: unknown;
  error?: string;
}

export function parseSettingValue(def: SettingDef, raw: unknown): ParsedValue {
  if (def.type === "boolean") {
    if (typeof raw === "boolean") return { ok: true, value: raw };
    if (typeof raw === "number") return { ok: true, value: raw !== 0 };
    const word = normalize(String(raw ?? ""));
    if (TRUE_WORDS.has(word)) return { ok: true, value: true };
    if (FALSE_WORDS.has(word)) return { ok: true, value: false };
    return { ok: false, error: `"${String(raw)}" is not a yes or no value for ${def.label}. Use on or off.` };
  }
  if (def.type === "enum") {
    const word = normalize(String(raw ?? ""));
    const values = def.values ?? [];
    if (values.includes(word)) return { ok: true, value: word };
    const synonym = def.synonyms?.[word];
    if (synonym) return { ok: true, value: synonym };
    return { ok: false, error: `"${String(raw)}" is not a valid value for ${def.label}. Allowed values: ${values.join(", ")}.` };
  }
  if (def.type === "number") {
    const text = String(raw ?? "").trim();
    const hadPercent = text.includes("%");
    const n = Number(text.replace("%", ""));
    if (!Number.isFinite(n)) return { ok: false, error: `"${text}" is not a number for ${def.label}.` };
    let value = hadPercent ? n / 100 : n;
    if (def.percent && !hadPercent && value > 1 && value <= 100) value = value / 100;
    const min = def.min ?? -Infinity;
    const max = def.max ?? Infinity;
    if (value < min || value > max) {
      const shown = def.percent ? `${Math.round(min * 100)}% to ${Math.round(max * 100)}%` : `${min} to ${max}`;
      return { ok: false, error: `${def.label} must be between ${shown}.` };
    }
    const step = def.step ?? 0.01;
    value = Math.round(value / step) * step;
    value = Math.min(max, Math.max(min, Math.round(value * 1000) / 1000));
    return { ok: true, value };
  }
  // String setting.
  const text = String(raw ?? "").trim();
  if (def.id === "englishVoice" || def.id === "hindiVoice") {
    if (/^(auto|automatic|default|none|empty|clear|reset)$/i.test(text) || text === "") return { ok: true, value: "" };
  }
  if (text.length > 120) return { ok: false, error: `${def.label} is too long.` };
  return { ok: true, value: text };
}

/** Save a patch (manual or by voice), write the audit log, and tell the companion. */
export function applySettingsPatch(patch: Record<string, unknown>, actor: string): Settings {
  const keys = Object.keys(patch);
  const before = getSettings();
  const settings = saveSettings(patch);
  const changed = keys.filter((key) => JSON.stringify((settings as Record<string, unknown>)[key]) !== JSON.stringify((before as Record<string, unknown>)[key]));
  if (changed.length) audit(actor, "settings.update", changed);
  if (keys.some((key) => (DESKTOP_KEYS as readonly string[]).includes(key))) {
    configureDevices(desktopSettings(settings));
  }
  return settings;
}

export interface SettingView {
  id: string;
  label: string;
  description: string;
  section: Section;
  scope: SettingScope;
  type: SettingDef["type"];
  values?: string[];
  value: unknown;
  display: string;
}

/** Every setting that can be read and changed by voice right now. */
export function settingsSnapshot(): SettingView[] {
  const eleven = ttsInfo().configured;
  return SETTING_DEFS.filter((def) => !def.noVoice || def.id === "wakeWord")
    .filter((def) => !def.cloudOnly || eleven)
    .filter((def) => !["englishVoice", "hindiVoice"].includes(def.id) || eleven)
    .map((def) => {
      const value = currentSettingValue(def);
      return {
        id: def.id,
        label: def.label,
        description: def.description,
        section: def.section,
        scope: def.scope,
        type: def.type,
        values: def.values,
        value,
        display: formatSettingValue(def, value),
      };
    });
}

/** Compact catalog for the tool description and for clarifying questions. */
export function toolCatalog(): string {
  const eleven = ttsInfo().configured;
  return SETTING_DEFS.filter((def) => !def.noVoice && def.key !== "access")
    .filter((def) => !def.cloudOnly || eleven)
    .filter((def) => !["englishVoice", "hindiVoice"].includes(def.id) || eleven)
    .map((def) => {
      const range = def.type === "number" ? `${def.min}..${def.max}` : "";
      const options = def.values?.join("|") ?? "";
      const kind = range || options || def.type;
      return `${def.id} (${kind})`;
    })
    .join(", ");
}

/**
 * Sensitive switches need the owner's explicit yes only when they turn ON:
 * screen awareness, startup with Windows and the access switches. Turning
 * any of them off is always safe.
 */
export function settingNeedsConfirmation(def: SettingDef, value: unknown): boolean {
  if (!def.confirm) return false;
  if (value === false && (def.id === "screenAwareness" || def.id === "startWithWindows" || Boolean(def.accessKey))) return false;
  return true;
}

export interface ChangeResult {
  ok: boolean;
  summary: string;
  setting?: { id: string; label: string; value: unknown; display: string; scope: SettingScope };
  needsConfirmation?: boolean;
  /** Extra hint for the owner or the model when the value was not understood. */
  error?: string;
}

/** Change one setting through the registry. The only path the model can use. */
export async function changeSetting(
  input: { setting: string; value: unknown },
  opts: { confirmed?: boolean; actor?: string; skipConfirm?: boolean } = {},
): Promise<ChangeResult> {
  const def = findSettingDef(String(input.setting ?? ""));
  if (!def) {
    return {
      ok: false,
      summary: `Unknown setting "${String(input.setting ?? "")}". Valid settings: ${settingsSnapshot().map((s) => s.id).join(", ")}.`,
      error: "unknown_setting",
    };
  }
  if (def.noVoice) {
    return { ok: false, summary: `${def.label} can only be changed in the Settings panel.`, error: "manual_only" };
  }
  const parsed = parseSettingValue(def, input.value);
  if (!parsed.ok) return { ok: false, summary: parsed.error ?? "That value is not valid.", error: "invalid_value" };
  let value = parsed.value;

  // Voice IDs must be real voices in the owner's ElevenLabs account.
  if (def.id === "englishVoice" || def.id === "hindiVoice") {
    if (!ttsInfo().configured && value !== "") {
      return {
        ok: false,
        summary: "ElevenLabs is not set up. Add ELEVENLABS_API_KEY to .env and restart AELI first. Local system voices are in use now.",
        error: "elevenlabs_not_configured",
      };
    }
    if (value !== "") {
      try {
        const voices = await listElevenVoices();
        const text = String(value).toLowerCase();
        const match =
          voices.find((v) => v.id === value) ??
          voices.find((v) => v.id.toLowerCase() === text) ??
          voices.find((v) => v.name.toLowerCase() === text) ??
          voices.find((v) => v.name.toLowerCase().includes(text));
        if (!match) {
          return {
            ok: false,
            summary: `No ElevenLabs voice matches "${String(value)}". Available voices: ${voices.map((v) => v.name).join(", ") || "none"}.`,
            error: "unknown_voice",
          };
        }
        value = match.id;
      } catch (err) {
        return { ok: false, summary: (err as Error).message, error: "elevenlabs_error" };
      }
    }
  }

  if (settingNeedsConfirmation(def, value) && !opts.confirmed && !opts.skipConfirm) {
    return {
      ok: false,
      summary: `${def.label} needs your confirmation first.`,
      needsConfirmation: true,
      setting: { id: def.id, label: def.label, value, display: formatSettingValue(def, value), scope: def.scope },
    };
  }

  try {
    const patch: Record<string, unknown> = def.accessKey ? { access: { [def.accessKey]: value } } : { [def.key]: value };
    applySettingsPatch(patch, opts.actor ?? "aeli");
  } catch (err) {
    return { ok: false, summary: `The setting could not be saved: ${(err as Error).message}`, error: "save_failed" };
  }

  const display = formatSettingValue(def, value);
  if (def.id === "englishVoice" || def.id === "hindiVoice") {
    if (value === "") {
      return { ok: true, summary: `${def.label} is back to automatic. AELI will pick a voice that fits the language.`, setting: { id: def.id, label: def.label, value, display, scope: def.scope } };
    }
    try {
      const voices = await listElevenVoices();
      const name = voices.find((v) => v.id === value)?.name ?? value;
      return { ok: true, summary: `${def.label} is now ${name}.`, setting: { id: def.id, label: def.label, value, display: String(name), scope: def.scope } };
    } catch {
      return { ok: true, summary: `${def.label} saved.`, setting: { id: def.id, label: def.label, value, display, scope: def.scope } };
    }
  }
  return {
    ok: true,
    summary: `${def.label} is now ${display}.`,
    setting: { id: def.id, label: def.label, value, display, scope: def.scope },
  };
}

/** Reset one setting (or a list) to its default. Returns the ids that changed. */
export function resetSettings(ids: string[], actor: string): string[] {
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const id of ids) {
    const def = findSettingDef(id);
    if (!def) continue;
    const defValue = def.accessKey ? SETTING_DEFAULTS.access[def.accessKey] : (SETTING_DEFAULTS as Record<string, unknown>)[def.key];
    if (def.accessKey) {
      patch.access = { ...((patch.access as Record<string, unknown>) ?? {}), [def.accessKey]: defValue };
    } else {
      patch[def.key] = defValue;
    }
    changed.push(def.id);
  }
  if (Object.keys(patch).length) applySettingsPatch(patch, actor);
  return changed;
}

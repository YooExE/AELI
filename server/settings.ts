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

const DEFAULTS = {
  responseStyle: "conversational",
  voiceName: "",
  voiceRate: 1,
  voicePitch: 1.02,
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
  const minutes = Number(merged.screenContextMinutes);
  merged.screenContextMinutes = Number.isFinite(minutes) ? Math.max(1, Math.min(120, Math.round(minutes))) : 5;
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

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

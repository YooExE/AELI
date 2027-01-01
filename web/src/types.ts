export type OrbState = "idle" | "listening" | "thinking" | "analysing" | "speaking" | "executing" | "error";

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

export interface Settings {
  responseStyle: "brief" | "conversational" | "detailed";
  /** Conversation language: one language, automatic, or Hinglish-friendly. */
  languageMode: "english" | "hindi" | "auto" | "hinglish";
  /** ElevenLabs voice IDs. Empty means AELI picks one from the account. */
  englishVoice: string;
  hindiVoice: string;
  /** auto = ElevenLabs when a key is set, otherwise local system voices. */
  ttsProvider: "auto" | "elevenlabs" | "local";
  /** ElevenLabs voice tuning, 0 to 1. */
  voiceStability: number;
  voiceSimilarity: number;
  voiceName: string;
  /** Local system voice for Hindi when ElevenLabs is off. */
  hindiVoiceName: string;
  voiceRate: number;
  voicePitch: number;
  /** Output loudness, 0 to 1. */
  voiceVolume: number;
  wakeWord: string;
  continuousMode: boolean;
  voiceActivation: boolean;
  memoryEnabled: boolean;
  autospeak: boolean;
  /** Show AELI's spoken answer as small captions at the bottom. */
  voiceCaptions: boolean;
  voiceInterruption: boolean;
  autoListening: boolean;
  confirmSensitive: boolean;
  /** Master switch for screen awareness. Off by default. */
  screenAwareness: boolean;
  screenCaptureMode: "full" | "window" | "region";
  visionProvider: "auto" | "groq" | "openai" | "openrouter" | "custom" | "off";
  screenContextMinutes: number;
  /** Native Windows companion floating window preferences. */
  desktopFloating: boolean;
  desktopAlwaysOnTop: boolean;
  shortcutToggle: string;
  shortcutListen: string;
  shortcutCapture: string;
  startWithWindows: boolean;
  addressAs: string;
  location: string;
  creator: string;
  access: Access;
}

export interface Provider {
  provider: string;
  model: string;
  configured: boolean;
  baseUrl: string;
}

export interface Device {
  id: string;
  name: string;
  platform: string;
  status: "online" | "offline" | "revoked";
  capabilities: Record<string, unknown>;
  lastSeen: number | null;
}

export interface Memory {
  id: string;
  category: string;
  content: string;
  source: string;
  created_at: number;
  updated_at: number;
}

export interface RoutineStep {
  tool: string;
  args: Record<string, unknown>;
}

export interface Routine {
  id: string;
  name: string;
  description: string;
  steps: RoutineStep[];
  enabled: boolean;
  created_at: number;
}

export interface ModuleItem {
  id: string;
  module: string;
  kind: string;
  title: string;
  detail: string;
  status: string;
  due_at: number | null;
  updated_at: number;
}

export interface Reminder {
  id: string;
  text: string;
  due_at: number | null;
  done: number;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  detail: string;
  status: string;
  created_at: number;
}

export interface Conversation {
  id: string;
  title: string;
  updated_at: number;
  count: number;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  meta: Record<string, unknown>;
  created_at: number;
}

export interface ToolCallView {
  name: string;
  ok: boolean;
  summary: string;
  data?: unknown;
}

export interface PendingAction {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  risk: string;
}

export interface TurnMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools?: ToolCallView[];
  streaming?: boolean;
  error?: boolean;
}

export interface ScreenStatus {
  active: boolean;
  id: string;
  capturedAt: number;
  expiresAt: number;
  mode: string;
  source: string;
  width: number;
  height: number;
  ocrText: string;
  description: string;
  hasOcr: boolean;
  hasVision: boolean;
  ocrError: string;
  visionError: string;
}

export interface VisionInfo {
  provider: string;
  model: string;
  configured: boolean;
  baseUrl: string;
}

export interface TtsInfo {
  configured: boolean;
  provider: "elevenlabs" | "local";
  model: string;
  reason: string;
}

export interface ElevenVoice {
  id: string;
  name: string;
  category: string;
  labels: Record<string, string>;
  languages: string[];
}

export interface Bootstrap {
  owner: string;
  settings: Settings;
  provider: Provider;
  devices: Device[];
  pending: PendingAction[];
  conversations: Conversation[];
  memories: Memory[];
  routines: Routine[];
  reminders: Reminder[];
  moduleItems: ModuleItem[];
  audit: AuditEntry[];
  capabilities: { desktopTools: string[] };
  screen: ScreenStatus;
  vision: VisionInfo;
  tts: TtsInfo;
}

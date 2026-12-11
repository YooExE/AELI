import { join, resolve } from "node:path";
import { mkdirSync } from "node:fs";

export const ROOT = resolve(import.meta.dir, "..");
export const DATA_DIR = join(ROOT, "data");

mkdirSync(DATA_DIR, { recursive: true });

const rawPort = Number(process.env.AELI_PORT ?? process.env.PORT ?? 8787);
export const PORT = Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 8787;
export const HOST = process.env.HOST ?? "127.0.0.1";
export const IS_PROD = process.env.NODE_ENV === "production";
export const WEB_DIST = join(ROOT, "web", "dist");

/** Response styles the owner can switch between at runtime. */
export type ResponseStyle = "brief" | "conversational" | "detailed";

/** LLM provider presets. All use the OpenAI chat-completions shape. */
export interface ProviderPreset {
  baseUrl: string;
  model: string;
  requiresKey: boolean;
  /** Anonymous free lane: no account and no key. */
  keyless?: boolean;
  /** Strict free lane: one request at a time, so the answer is slow. */
  throttled?: boolean;
}

export const PROVIDER_PRESETS: Record<string, ProviderPreset> = {
  kilo: {
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    model: "kilo-auto/free",
    requiresKey: false,
    keyless: true,
  },
  pollinations: {
    baseUrl: "https://text.pollinations.ai/openai",
    model: "openai-fast",
    requiresKey: false,
    keyless: true,
    throttled: true,
  },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", requiresKey: true },
  byteplus: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "", requiresKey: true },
  groq: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", requiresKey: true },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free", requiresKey: true },
  ollama: { baseUrl: "http://127.0.0.1:11434/v1", model: "llama3.1", requiresKey: false },
  custom: { baseUrl: "", model: "", requiresKey: false },
  none: { baseUrl: "", model: "", requiresKey: false },
};

export interface LlmConfig {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  configured: boolean;
  keyless: boolean;
  throttled: boolean;
}

export function llmConfig(): LlmConfig {
  const provider = (process.env.AELI_LLM_PROVIDER ?? "none").toLowerCase();
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.none;
  const apiKey = process.env.AELI_LLM_API_KEY ?? "";
  const baseUrl = (process.env.AELI_LLM_BASE_URL || preset.baseUrl).replace(/\/$/, "");
  const model = process.env.AELI_LLM_MODEL || preset.model;
  const configured =
    provider !== "none" &&
    baseUrl.length > 0 &&
    model.length > 0 &&
    (!preset.requiresKey || apiKey.length > 0);
  return {
    provider,
    apiKey,
    baseUrl,
    model,
    configured,
    keyless: Boolean(preset.keyless),
    throttled: Boolean(preset.throttled),
  };
}

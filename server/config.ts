import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { totalmem } from "node:os";
import { BASE_DIR } from "./runtime.ts";

export const ROOT = BASE_DIR;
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
  /** Model runs on this computer (Ollama). No key and no network. */
  local?: boolean;
}

const OLLAMA_URL = "http://127.0.0.1:11434/v1";

/**
 * The Qwen3.5 model for this computer, using the OpenJarvis rule:
 * usable memory = (RAM - 4 GB) x 0.8, then the first Qwen3.5 tier that fits.
 * OpenJarvis uses the same tiers for Ollama, llama.cpp, MLX, vLLM and SGLang.
 */
export function recommendedLocalModel(): string {
  const usable = (totalmem() / 1024 ** 3 - 4) * 0.8;
  if (usable <= 0) return "";
  if (usable <= 8) return "qwen3.5:2b";
  if (usable <= 16) return "qwen3.5:4b";
  if (usable <= 32) return "qwen3.5:9b";
  return "qwen3.5:27b";
}

export const PROVIDER_PRESETS: Record<string, ProviderPreset> = {
  /** Local Qwen3.5 on Ollama. This is the OpenJarvis reference setup. */
  openjarvis: { baseUrl: OLLAMA_URL, model: "", requiresKey: false, local: true },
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
  ollama: { baseUrl: OLLAMA_URL, model: "", requiresKey: false, local: true },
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
  /** Runs on this computer. A missing engine is a normal condition, not an error. */
  local: boolean;
  /** Let the local model show its thinking. It is slow, so it is off by default. */
  thinking: boolean;
  /** Ask any provider to skip its thinking tokens (AELI_LLM_REASONING=none). */
  quiet: boolean;
}

function build(prefix: string, providerName: string): LlmConfig {
  const provider = providerName.toLowerCase();
  const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.none;
  const apiKey = process.env[`${prefix}API_KEY`] ?? "";
  const baseUrl = (process.env[`${prefix}BASE_URL`] || preset.baseUrl).replace(/\/$/, "");
  const model = process.env[`${prefix}MODEL`] || preset.model || (preset.local ? recommendedLocalModel() : "");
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
    local: Boolean(preset.local),
    thinking: process.env.AELI_LLM_THINKING === "1",
    quiet: (process.env.AELI_LLM_REASONING ?? "").toLowerCase() === "none",
  };
}

export function llmConfig(): LlmConfig {
  return build("AELI_LLM_", process.env.AELI_LLM_PROVIDER ?? "none");
}

/**
 * Second provider, used only when the local engine is not running.
 * Set AELI_LLM_FALLBACK=kilo (or any preset name) to keep answers working
 * on a computer where Ollama is not installed or not started.
 */
export function fallbackConfig(): LlmConfig | null {
  const name = (process.env.AELI_LLM_FALLBACK ?? "").trim();
  if (!name) return null;
  const cfg = build("AELI_LLM_FALLBACK_", name);
  return cfg.provider === "none" ? null : cfg;
}

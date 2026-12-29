/**
 * Modular vision provider.
 *
 * Reads one owner-authorized screenshot with an OpenAI-compatible
 * vision-language model. The key stays on the server and is never sent to
 * the browser. When no vision model is configured, the screen pipeline still
 * works with OCR and reports that no visual analysis was done.
 */
import { llmConfig } from "../config.ts";
import { getSettings } from "../settings.ts";

export interface VisionConfig {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  configured: boolean;
}

export interface VisionInfo {
  provider: string;
  model: string;
  configured: boolean;
  baseUrl: string;
}

const GROQ_BASE = "https://api.groq.com/openai/v1";
const OPENAI_BASE = "https://api.openai.com/v1";
const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
/** Checked on this project's key: this Groq model reads images correctly. */
const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
const OPENAI_VISION_MODEL = "gpt-4o-mini";

const env = (name: string): string => (process.env[name] ?? "").trim();

function keyFromSameProvider(provider: string): string {
  const llm = llmConfig();
  if (llm.provider === provider && llm.apiKey) return llm.apiKey;
  return "";
}

function build(provider: string): VisionConfig | null {
  if (!provider || provider === "none" || provider === "off") return null;
  const overrideBase = env("AELI_VISION_BASE_URL").replace(/\/$/, "");
  const overrideModel = env("AELI_VISION_MODEL");
  const dedicatedKey = env("AELI_VISION_API_KEY");
  const llm = llmConfig();

  if (provider === "custom") {
    const baseUrl = (overrideBase || (llm.provider === "custom" ? llm.baseUrl : "")).replace(/\/$/, "");
    const model = overrideModel || (llm.provider === "custom" ? llm.model : "");
    const apiKey = dedicatedKey || (llm.provider === "custom" ? llm.apiKey : "");
    return { provider, baseUrl, model, apiKey, configured: Boolean(baseUrl && model) };
  }

  let baseUrl = "";
  let model = "";
  let key = "";
  if (provider === "groq") {
    baseUrl = overrideBase || GROQ_BASE;
    model = overrideModel || GROQ_VISION_MODEL;
    key = dedicatedKey || keyFromSameProvider("groq");
  } else if (provider === "openai") {
    baseUrl = overrideBase || OPENAI_BASE;
    model = overrideModel || OPENAI_VISION_MODEL;
    key = dedicatedKey || keyFromSameProvider("openai");
  } else if (provider === "openrouter") {
    baseUrl = overrideBase || OPENROUTER_BASE;
    // OpenRouter has many vision models. The owner must name one.
    model = overrideModel;
    key = dedicatedKey || keyFromSameProvider("openrouter");
  } else {
    return null;
  }
  return { provider, baseUrl, model, apiKey: key, configured: Boolean(baseUrl && model && key) };
}

/** Resolve the vision provider for a settings choice ("auto" picks what .env provides). */
export function visionConfig(choice: string = getSettings().visionProvider): VisionConfig | null {
  if (choice === "off") return null;
  if (choice !== "auto") return build(choice);
  const explicit = env("AELI_VISION_PROVIDER").toLowerCase();
  if (explicit && explicit !== "auto") return build(explicit);
  // A complete AELI_VISION_* setup means a custom OpenAI-compatible endpoint
  // unless a known provider name is set above.
  if (env("AELI_VISION_BASE_URL") && env("AELI_VISION_MODEL")) return build("custom");
  const llm = llmConfig();
  if (["groq", "openai", "openrouter"].includes(llm.provider) && llm.configured) return build(llm.provider);
  if (llm.provider === "custom" && llm.configured) return build("custom");
  if (env("AELI_VISION_API_KEY") && env("AELI_VISION_MODEL")) {
    // Key and model given: assume Groq unless a base URL was also given.
    return build(env("AELI_VISION_BASE_URL") ? "custom" : "groq");
  }
  return null;
}

/** Safe summary for the interface. It never includes the key. */
export function visionInfo(choice: string = getSettings().visionProvider): VisionInfo {
  const cfg = visionConfig(choice);
  if (!cfg || !cfg.configured) {
    return { provider: cfg?.provider || "none", model: cfg?.model || "", configured: false, baseUrl: "" };
  }
  let host = "";
  try {
    host = new URL(cfg.baseUrl).host;
  } catch {
    host = "";
  }
  return { provider: cfg.provider, model: cfg.model, configured: true, baseUrl: host };
}

const SYSTEM_PROMPT =
  "You are AELI's screen vision module. You receive one screenshot that the owner explicitly authorized. " +
  "Describe only what is clearly visible. Say which application or page is open, the main content, and any dialog, error or selection that matters. " +
  "Do not invent text or details. If something is unclear, say so. Reply in plain speech without markdown, at most four short sentences.";

export interface VisionResult {
  ok: boolean;
  text: string;
  error?: string;
}

/** Ask the vision model to describe one screenshot. Never throws. */
export async function analyzeScreen(imageDataUrl: string, ocrText = "", signal?: AbortSignal): Promise<VisionResult> {
  const cfg = visionConfig();
  if (!cfg || !cfg.configured) {
    return { ok: false, text: "", error: "No vision model is configured." };
  }
  const prompt =
    "Describe this screenshot for a voice assistant." +
    (ocrText.trim() ? `\n\nText read by OCR on this screenshot (may contain small errors):\n${ocrText.trim().slice(0, 2500)}` : "");
  const body = JSON.stringify({
    model: cfg.model,
    stream: false,
    temperature: 0.2,
    max_tokens: 260,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ],
      },
    ],
  });
  let res: Response;
  try {
    const send = () =>
      fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body,
        signal: signal ?? AbortSignal.timeout(35_000),
      });
    try {
      res = await send();
    } catch (err) {
      if (signal?.aborted) return { ok: false, text: "", error: "The screen analysis was stopped." };
      // One retry on a short network error.
      res = await send();
    }
  } catch (err) {
    return { ok: false, text: "", error: `Vision model network error: ${(err as Error).message}` };
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { ok: false, text: "", error: `Vision model error ${res.status}: ${detail.replace(/\s+/g, " ").slice(0, 200)}` };
  }
  try {
    const json = (await res.json()) as any;
    const raw = json?.choices?.[0]?.message?.content;
    const text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((p: any) => p?.text ?? "").join(" ") : "";
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return { ok: false, text: "", error: "The vision model returned no description." };
    return { ok: true, text: clean.slice(0, 1200) };
  } catch (err) {
    return { ok: false, text: "", error: `The vision model reply could not be read: ${(err as Error).message}` };
  }
}

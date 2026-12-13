import { fallbackConfig, llmConfig, type LlmConfig } from "../config.ts";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_calls"; calls: ToolCall[] }
  | { type: "done" }
  | { type: "error"; message: string };

export function providerInfo() {
  const cfg = llmConfig();
  const fallback = cfg.local ? fallbackConfig() : null;
  return {
    provider: cfg.provider,
    model: cfg.configured ? cfg.model : "",
    configured: cfg.configured,
    keyless: cfg.keyless,
    throttled: cfg.throttled,
    local: cfg.local,
    /** Name of the provider that answers when the local engine is not running. */
    fallback: fallback?.configured ? `${fallback.provider} / ${fallback.model}` : "",
    baseUrl: cfg.configured ? new URL(cfg.baseUrl).host : "",
  };
}

function post(cfg: LlmConfig, body: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body,
    signal,
  });
}

export async function* streamChat(
  messages: ChatMessage[],
  tools: unknown[],
  cfg: LlmConfig = llmConfig(),
  signal?: AbortSignal,
  /** Short answers finish sooner. Omitted = the provider's own limit. */
  maxTokens?: number,
  /** How often a silent, useless answer may be replaced by another attempt. */
  retries = 2,
): AsyncGenerator<StreamEvent> {
  if (!cfg.configured) {
    yield { type: "error", message: "no_model" };
    return;
  }
  // Thinking tokens are slow and sometimes cost the whole answer.
  // Local models stay quiet unless AELI_LLM_THINKING=1; a cloud model only
  // when AELI_LLM_REASONING=none.
  const quietFor = (config: LlmConfig) =>
    config.local ? (config.thinking ? {} : { reasoning_effort: "none" }) : config.quiet ? { reasoning_effort: "none" } : {};
  const bodyFor = (model: string, config: LlmConfig) =>
    JSON.stringify({
      model,
      messages,
      stream: true,
      temperature: 0.6,
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      // A local model that shows its thinking is slow. Keep it quiet unless asked.
      ...quietFor(config),
      ...(tools.length ? { tools, tool_choice: "auto" } : {}),
    });
  let body = bodyFor(cfg.model, cfg);

  let response: Response;
  try {
    response = await post(cfg, body, signal);
    // Free anonymous lanes (Pollinations) allow one request at a time. One short wait.
    // Keep it short: a long silent wait feels broken, and the owner can ask again.
    if (response.status === 402 || response.status === 429) {
      const wait = Math.min(Number(response.headers.get("Retry-After") ?? 0) || 8, 15);
      await response.text().catch(() => "");
      await new Promise((r) => setTimeout(r, wait * 1000));
      if (signal?.aborted) return;
      response = await post(cfg, body, signal);
    }
  } catch (err) {
    // A stopped turn is not a provider failure.
    if (signal?.aborted) return;
    // A local engine that is off is normal. Use the fallback provider if one is set.
    const fallback = cfg.local ? fallbackConfig() : null;
    if (fallback?.configured) {
      console.log(`Local model not reachable (${(err as Error).message}). Using ${fallback.provider}.`);
      cfg = fallback;
      body = bodyFor(cfg.model, cfg);
      try {
        response = await post(cfg, body, signal);
      } catch (err2) {
        if (signal?.aborted) return;
        yield { type: "error", message: `Cannot reach the model provider: ${(err2 as Error).message}` };
        return;
      }
    } else {
      yield { type: "error", message: `Cannot reach the model provider: ${(err as Error).message}` };
      return;
    }
  }

  if (signal?.aborted) return;

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    // Some models reject "no thinking" (for example Groq's gpt-oss needs low,
    // medium or high). Ask again without it instead of failing the turn.
    if (response.status === 400 && /reasoning_effort/i.test(detail) && retries > 0) {
      yield* streamChat(messages, tools, { ...cfg, quiet: false }, signal, maxTokens, retries - 1);
      return;
    }
    const wait = response.headers.get("Retry-After");
    const hint = wait ? ` Free-limit wait: about ${wait} seconds.` : "";
    const modelHint = cfg.local ? ` Model "${cfg.model}" on ${cfg.provider}. Run the local model setup if it is missing.` : "";
    yield {
      type: "error",
      message: `Model provider error ${response.status}: ${detail.slice(0, 300)}${hint}${modelHint}`,
    };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  let emitted = 0;
  // A free lane may pick a model that never answers. After this much silence
  // with nothing to show, drop it and try again instead of making the owner wait.
  const STALL_MS = 12000;
  let stalled = false;
  let stallTimer = setTimeout(() => {
    stalled = true;
    void reader.cancel().catch(() => undefined);
  }, STALL_MS);
  const kick = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      stalled = true;
      void reader.cancel().catch(() => undefined);
    }, STALL_MS);
  };

  while (true) {
    if (signal?.aborted) {
      clearTimeout(stallTimer);
      await reader.cancel().catch(() => undefined);
      return;
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let parsed: any;
      try {
        parsed = JSON.parse(payload);
      } catch {
        continue;
      }
      const delta = parsed?.choices?.[0]?.delta;
      if (!delta) continue;
      if (typeof delta.content === "string" && delta.content.length) {
        emitted++;
        kick();
        yield { type: "text", delta: delta.content };
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const index = Number(tc.index ?? 0);
          const entry = calls.get(index) ?? { id: tc.id ?? `call_${index}`, name: "", arguments: "" };
          emitted++;
          kick();
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.name += tc.function.name;
          if (tc.function?.arguments) entry.arguments += tc.function.arguments;
          calls.set(index, entry);
        }
      }
    }
  }

  clearTimeout(stallTimer);

  // Nothing arrived before the stall cut: ask the lane again once.
  if (stalled && emitted === 0 && retries > 0 && !signal?.aborted) {
    yield* streamChat(messages, tools, cfg, signal, maxTokens, retries - 1);
    return;
  }

  if (calls.size > 0) {
    const list = [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    yield {
      type: "tool_calls",
      calls: list.map((c) => ({ id: c.id, name: c.name.trim(), arguments: c.arguments || "{}" })),
    };
  }
  yield { type: "done" };
}

/** One short non-streamed completion, used for the optional analysis pass. */
export async function complete(
  messages: ChatMessage[],
  maxTokens = 500,
  cfg: LlmConfig = llmConfig(),
  signal?: AbortSignal,
): Promise<string> {
  if (!cfg.configured) return "";
  const bodyFor = (model: string, config: LlmConfig) =>
    JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: maxTokens,
      stream: false,
      ...(config.local ? (config.thinking ? {} : { reasoning_effort: "none" }) : config.quiet ? { reasoning_effort: "none" } : {}),
    });
  try {
    let res: Response;
    try {
      res = await post(cfg, bodyFor(cfg.model, cfg), signal);
    } catch (err) {
      const fallback = cfg.local ? fallbackConfig() : null;
      if (!fallback?.configured) throw err;
      cfg = fallback;
      res = await post(cfg, bodyFor(cfg.model, cfg), signal);
    }
    if (!res.ok) return "";
    const json = (await res.json()) as any;
    return String(json?.choices?.[0]?.message?.content ?? "");
  } catch {
    return "";
  }
}

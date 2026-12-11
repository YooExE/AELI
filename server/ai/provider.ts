import { llmConfig, type LlmConfig } from "../config.ts";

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
  return {
    provider: cfg.provider,
    model: cfg.configured ? cfg.model : "",
    configured: cfg.configured,
    keyless: cfg.keyless,
    throttled: cfg.throttled,
    baseUrl: cfg.configured ? new URL(cfg.baseUrl).host : "",
  };
}

export async function* streamChat(
  messages: ChatMessage[],
  tools: unknown[],
  cfg: LlmConfig = llmConfig(),
): AsyncGenerator<StreamEvent> {
  if (!cfg.configured) {
    yield { type: "error", message: "no_model" };
    return;
  }
  const body = JSON.stringify({
    model: cfg.model,
    messages,
    stream: true,
    temperature: 0.6,
    ...(tools.length ? { tools, tool_choice: "auto" } : {}),
  });
  const headers = {
    "Content-Type": "application/json",
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
  };

  let response: Response;
  try {
    response = await fetch(`${cfg.baseUrl}/chat/completions`, { method: "POST", headers, body });
    // Free anonymous lanes (Pollinations) allow one request at a time. One short wait.
    if (response.status === 402 || response.status === 429) {
      const wait = Math.min(Number(response.headers.get("Retry-After") ?? 0) || 45, 60);
      await response.text().catch(() => "");
      await new Promise((r) => setTimeout(r, wait * 1000));
      response = await fetch(`${cfg.baseUrl}/chat/completions`, { method: "POST", headers, body });
    }
  } catch (err) {
    yield { type: "error", message: `Cannot reach the model provider: ${(err as Error).message}` };
    return;
  }

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    const wait = response.headers.get("Retry-After");
    const hint = wait ? ` Free-limit wait: about ${wait} seconds.` : "";
    yield { type: "error", message: `Model provider error ${response.status}: ${detail.slice(0, 300)}${hint}` };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const calls = new Map<number, { id: string; name: string; arguments: string }>();

  while (true) {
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
        yield { type: "text", delta: delta.content };
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const index = Number(tc.index ?? 0);
          const entry = calls.get(index) ?? { id: tc.id ?? `call_${index}`, name: "", arguments: "" };
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.name += tc.function.name;
          if (tc.function?.arguments) entry.arguments += tc.function.arguments;
          calls.set(index, entry);
        }
      }
    }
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
export async function complete(messages: ChatMessage[], maxTokens = 500, cfg: LlmConfig = llmConfig()): Promise<string> {
  if (!cfg.configured) return "";
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: cfg.model, messages, temperature: 0.3, max_tokens: maxTokens, stream: false }),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as any;
    return String(json?.choices?.[0]?.message?.content ?? "");
  } catch {
    return "";
  }
}

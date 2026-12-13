/**
 * Check the reasoning model connection, honestly.
 * Reads .env, asks the provider for its model list, then sends one short prompt.
 * Prints what really came back. It never says "ok" without a real answer.
 *
 * Run: bun run model:check
 */
import { llmConfig, recommendedLocalModel } from "../server/config.ts";

const cfg = llmConfig();

console.log("AELI model check");
console.log(`  provider: ${cfg.provider}`);
console.log(`  base url: ${cfg.baseUrl || "(none)"}`);
console.log(`  model:    ${cfg.model || "(none)"}`);
console.log(`  key:      ${cfg.apiKey ? "set" : cfg.keyless ? "none needed (free lane)" : "missing"}`);
console.log(`  local:    ${cfg.local ? `yes (${cfg.baseUrl})` : "no"}`);
console.log(`  fallback: ${process.env.AELI_LLM_FALLBACK || "(none)"}`);
console.log(`  this computer fits: ${recommendedLocalModel() || "no local model"}`);

if (!cfg.configured) {
  console.log("");
  console.log("No model is connected. Complete .env, then run this again:");
  if (cfg.provider === "none") {
    console.log("  AELI_LLM_PROVIDER=openjarvis   (local Qwen3.5 on Ollama; or kilo, groq, openrouter, byteplus, openai, custom)");
    console.log("  AELI_LLM_MODEL=qwen3.5:4b");
  } else {
    console.log(`  AELI_LLM_PROVIDER=${cfg.provider}   (set)`);
    console.log(`  AELI_LLM_BASE_URL=${cfg.baseUrl || "(missing)"}`);
    console.log(`  AELI_LLM_MODEL=${cfg.model || "(missing)"}`);
    if (!cfg.apiKey) console.log("  AELI_LLM_API_KEY=(missing)   paste your key here");
  }
  process.exit(1);
}

const auth: Record<string, string> = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {};

let failed = false;

try {
  const res = cfg.throttled ? new Response(null, { status: 404 }) : await fetch(`${cfg.baseUrl}/models`, { headers: auth });
  if (res.ok) {
    const json = (await res.json()) as any;
    const names: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m.id)) : [];
    console.log("");
    console.log(`Model list: ok (${names.length} models).`);
    if (names.length && !names.includes(cfg.model)) {
      console.log(`Note: "${cfg.model}" is not in the list. Check the model name.`);
      const guess = names.filter((n) => /gpt|o\d/.test(n)).slice(0, 8);
      if (guess.length) console.log(`Models you can try: ${guess.join(", ")}`);
    }
  } else if (cfg.throttled) {
    console.log("");
    console.log("Model list: skipped (the free lane lists no models).");
  } else {
    failed = true;
    const detail = await res.text().catch(() => "");
    console.log("");
    console.log(`Model list: failed with status ${res.status}. ${detail.slice(0, 300)}`);
  }
} catch (err) {
  failed = true;
  console.log("");
  console.log(`Model list: cannot reach ${cfg.baseUrl}. ${(err as Error).message}`);
}

try {
  const started = Date.now();
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: "system", content: "Answer in one short sentence." },
        { role: "user", content: "Say hello as AELI and name the model you are." },
      ],
      // Reasoning models spend tokens on thinking, so leave room for the answer.
      max_tokens: 400,
      stream: false,
    }),
  });
  if (res.ok) {
    const json = (await res.json()) as any;
    const text = String(json?.choices?.[0]?.message?.content ?? "").trim();
    console.log("");
    if (text) {
      console.log(`Answer in ${Date.now() - started} ms: "${text}"`);
      console.log("");
      console.log("The model is connected. Restart AELI with: bun run lan");
    } else {
      failed = true;
      console.log("The provider answered, but with no text. Check the model name.");
    }
  } else {
    failed = true;
    const detail = await res.text().catch(() => "");
    console.log("");
    console.log(`Prompt: failed with status ${res.status}. ${detail.slice(0, 400)}`);
  }
} catch (err) {
  failed = true;
  console.log("");
  console.log(`Prompt: cannot reach ${cfg.baseUrl}. ${(err as Error).message}`);
}

process.exit(failed ? 1 : 0);

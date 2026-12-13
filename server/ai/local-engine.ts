import { existsSync } from "node:fs";
import { join } from "node:path";
import { llmConfig } from "../config.ts";

/** The engine root, for example http://127.0.0.1:11434 */
function engineRoot(baseUrl: string): string {
  return baseUrl.replace(/\/v1\/?$/, "");
}

async function reachable(root: string, ms = 1500): Promise<boolean> {
  try {
    const res = await fetch(`${root}/api/version`, { signal: AbortSignal.timeout(ms) });
    return res.ok;
  } catch {
    return false;
  }
}

function ollamaPath(): string {
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const exe = join(local, "Programs", "Ollama", "ollama.exe");
    if (existsSync(exe)) return exe;
  }
  return "ollama";
}

/**
 * When AELI uses a local model, start the engine if it is not running yet.
 * A missing engine is not an error: the provider then uses its fallback.
 * Returns true when the engine answers.
 */
export async function ensureLocalEngine(): Promise<boolean> {
  const cfg = llmConfig();
  if (!cfg.local || !cfg.configured) return false;
  const root = engineRoot(cfg.baseUrl);
  if (await reachable(root)) return true;

  const exe = ollamaPath();
  try {
    // Keep the model in memory. A reload from disk makes the next answer slow.
    const proc = Bun.spawn([exe, "serve"], {
      stdio: ["ignore", "ignore", "ignore"],
      windowsHide: true,
      env: { ...process.env, OLLAMA_KEEP_ALIVE: "-1" },
    });
    proc.unref();
  } catch {
    return false;
  }

  for (let i = 0; i < 20; i++) {
    await Bun.sleep(1000);
    if (await reachable(root)) {
      console.log("Local model engine started.");
      return true;
    }
  }
  return false;
}

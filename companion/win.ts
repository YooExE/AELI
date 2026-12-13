import { join } from "node:path";
import { mkdirSync } from "node:fs";

// In a packaged build these live next to the executable, not inside it.
import { BASE_DIR } from "../server/runtime.ts";

const PS_DIR = process.env.AELI_PS_DIR || join(BASE_DIR, "companion", "ps");
const SHOT_DIR = join(BASE_DIR, "data", "screenshots");

export interface ActionResult {
  ok: boolean;
  summary: string;
  data?: unknown;
}

async function runScript(script: string, args: string[], timeoutMs = 20_000): Promise<ActionResult> {
  if (process.platform !== "win32") {
    return { ok: false, summary: "This companion only runs on Windows." };
  }
  const proc = Bun.spawn(
    ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(PS_DIR, script), ...args],
    { stdout: "pipe", stderr: "pipe" },
  );
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  clearTimeout(timer);
  await proc.exited;

  const text = stdout.trim();
  const lastLine = text.split(/\r?\n/).filter((l) => l.trim().startsWith("{")).pop();
  if (lastLine) {
    try {
      const parsed = JSON.parse(lastLine) as Record<string, unknown>;
      return {
        ok: parsed.ok !== false,
        summary: String(parsed.summary ?? (parsed.ok === false ? "The action failed." : "Done.")),
        data: parsed,
      };
    } catch {
      /* fall through */
    }
  }
  const detail = stderr.trim().split(/\r?\n/).slice(0, 3).join(" ") || "No output from Windows.";
  return { ok: false, summary: `The Windows action did not complete: ${detail}` };
}

function cleanTarget(value: unknown): string {
  return String(value ?? "")
    .replace(/[\r\n]/g, " ")
    .replace(/["'`]/g, "")
    .trim()
    .slice(0, 160);
}

export async function openApp(target: unknown): Promise<ActionResult> {
  const t = cleanTarget(target);
  if (!t) return { ok: false, summary: "No application name was given." };
  const res = await runScript("launch.ps1", ["-Target", t], 30_000);
  if (!res.ok) return res;
  const data = res.data as { summary?: string } | undefined;
  return { ok: true, summary: data?.summary ?? `Opened ${t}.`, data: res.data };
}

export async function switchApp(target: unknown): Promise<ActionResult> {
  const t = cleanTarget(target);
  if (!t) return { ok: false, summary: "No application name was given." };
  return runScript("launch.ps1", ["-Target", t, "-Focus"]);
}

export async function closeApp(target: unknown): Promise<ActionResult> {
  const t = cleanTarget(target);
  if (!t) return { ok: false, summary: "No application name was given." };
  return runScript("close.ps1", ["-Target", t]);
}

export async function openPath(path: unknown): Promise<ActionResult> {
  const p = String(path ?? "").trim();
  if (!p) return { ok: false, summary: "No path was given." };
  if (p.includes("..")) return { ok: false, summary: "Relative paths with '..' are not allowed." };
  return runScript("open-path.ps1", ["-Path", p]);
}

export async function openUrl(url: unknown): Promise<ActionResult> {
  const u = String(url ?? "").trim();
  if (!/^https?:\/\/[^\s]+$/i.test(u)) return { ok: false, summary: "Only complete http or https links can be opened." };
  // No command shell, so a link cannot inject a second command.
  const proc = Bun.spawn(["rundll32.exe", "url.dll,FileProtocolHandler", u], { stdout: "ignore", stderr: "ignore" });
  await proc.exited;
  return proc.exitCode === 0
    ? { ok: true, summary: `Opened ${u} in the browser.`, data: { url: u } }
    : { ok: false, summary: "Windows could not open that link." };
}

export async function searchFiles(query: unknown, limit: unknown): Promise<ActionResult> {
  const q = cleanTarget(query);
  const n = Math.max(1, Math.min(30, Number(limit) || 10));
  if (q.length < 2) return { ok: false, summary: "The search text is too short." };
  const res = await runScript("search.ps1", ["-Query", q, "-Limit", String(n)], 40_000);
  if (!res.ok) return res;
  const payload = res.data as { results?: Array<{ name: string; path: string }>; roots?: string[] } | undefined;
  const results = payload?.results ?? [];
  const summary = results.length
    ? `Found ${results.length} file${results.length === 1 ? "" : "s"}. Newest: ${results[0]?.name ?? ""}.`
    : "No matching files in Desktop, Documents, Downloads, Pictures or Projects.";
  return { ok: true, summary, data: { results, roots: payload?.roots ?? [] } };
}

export async function mediaControl(action: unknown): Promise<ActionResult> {
  const allowed = ["play_pause", "next", "previous", "stop"];
  const a = String(action ?? "").trim();
  if (!allowed.includes(a)) return { ok: false, summary: `Unsupported media action "${a}".` };
  return runScript("media.ps1", ["-Action", a]);
}

export async function setVolume(level: unknown): Promise<ActionResult> {
  const n = Math.round(Number(level));
  if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, summary: "Volume must be between 0 and 100." };
  const res = await runScript("volume.ps1", ["-Level", String(n)]);
  if (!res.ok) return res;
  const data = res.data as { level?: number; muted?: boolean } | undefined;
  return { ok: true, summary: `Volume is now ${data?.level ?? n} percent.`, data: res.data };
}

export async function muteSystem(muted: unknown): Promise<ActionResult> {
  const want = muted === true || muted === "true";
  const res = await runScript("volume.ps1", ["-Mute", want ? "1" : "0"]);
  if (!res.ok) return res;
  const data = res.data as { level?: number; muted?: boolean } | undefined;
  return { ok: true, summary: data?.muted ? "The system is muted." : "Sound is on.", data: res.data };
}

export async function screenshot(): Promise<ActionResult> {
  mkdirSync(SHOT_DIR, { recursive: true });
  const res = await runScript("screenshot.ps1", ["-OutDir", SHOT_DIR], 25_000);
  if (!res.ok) return res;
  const data = res.data as { path?: string } | undefined;
  return { ok: true, summary: "Screenshot saved to data/screenshots.", data: { path: data?.path } };
}

export async function systemInfo(): Promise<ActionResult> {
  const res = await runScript("sysinfo.ps1", []);
  if (!res.ok) return res;
  const data = res.data as Record<string, unknown> | undefined;
  const os = String(data?.os ?? "Windows");
  const battery = data?.batteryPercent;
  const summary = `${os}; ${data?.cpu ?? "CPU unknown"}; ${data?.freeMemoryGB ?? "?"} GB free of ${data?.memoryGB ?? "?"} GB` + (battery != null ? `; battery ${battery} percent` : "");
  return { ok: true, summary, data };
}

export async function typeText(text: unknown): Promise<ActionResult> {
  const value = String(text ?? "").slice(0, 800);
  if (!value) return { ok: false, summary: "There is no text to type." };
  return runScript("keys.ps1", ["-Text", value], 20_000);
}

export async function pressKeys(keys: unknown): Promise<ActionResult> {
  const value = String(keys ?? "").slice(0, 60);
  if (!value) return { ok: false, summary: "There is no key to press." };
  return runScript("keys.ps1", ["-Keys", value], 20_000);
}

export async function sendWhatsapp(phone: unknown, message: unknown): Promise<ActionResult> {
  const digits = String(phone ?? "").replace(/[^0-9]/g, "");
  const text = String(message ?? "").slice(0, 1200);
  if (digits.length < 8) return { ok: false, summary: "The phone number needs a country code." };
  if (!text.trim()) return { ok: false, summary: "The message is empty." };
  return runScript("whatsapp.ps1", ["-Phone", digits, "-Message", text], 30_000);
}

export async function capabilities(): Promise<Record<string, unknown>> {
  const info = await systemInfo();
  return {
    platform: "windows",
    os: (info.data as Record<string, unknown> | undefined)?.os ?? "Windows",
    architecture: (info.data as Record<string, unknown> | undefined)?.architecture ?? process.arch,
    actions: [
      "open_app",
      "switch_app",
      "close_app",
      "open_path",
      "open_url",
      "search_files",
      "media_control",
      "set_volume",
      "mute_system",
      "screenshot",
      "system_info",
      "type_text",
      "press_keys",
      "send_whatsapp",
    ],
    systemInfoOk: info.ok,
  };
}

export function dispatch(action: string, args: Record<string, unknown>): Promise<ActionResult> {
  switch (action) {
    case "open_app":
      return openApp(args.target);
    case "switch_app":
      return switchApp(args.target);
    case "close_app":
      return closeApp(args.target);
    case "open_path":
      return openPath(args.path);
    case "open_url":
      return openUrl(args.url);
    case "search_files":
      return searchFiles(args.query, args.limit);
    case "media_control":
      return mediaControl(args.action);
    case "set_volume":
      return setVolume(args.level);
    case "mute_system":
      return muteSystem(args.muted);
    case "screenshot":
      return screenshot();
    case "system_info":
      return systemInfo();
    case "type_text":
      return typeText(args.text);
    case "press_keys":
      return pressKeys(args.keys);
    case "send_whatsapp":
      return sendWhatsapp(args.phone, args.message);
    default:
      return Promise.resolve({ ok: false, summary: `This companion cannot run "${action}".` });
  }
}

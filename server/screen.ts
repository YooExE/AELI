/**
 * Screen awareness pipeline.
 *
 * One owner-authorized screenshot goes in. OCR (Windows built-in OCR) and an
 * optional vision-language model run in parallel. Only the text results and
 * metadata are kept, in memory, for a short time. The image is not stored on
 * disk or in the database after processing.
 *
 * Nothing here captures a screen by itself. The owner initiates every capture
 * from the interface, the PiP window, the companion or a voice command, and
 * screen awareness must be ON in Settings.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_DIR } from "./runtime.ts";
import { getSettings } from "./settings.ts";
import { audit } from "./audit.ts";
import { analyzeScreen, visionInfo } from "./ai/vision.ts";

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

interface ScreenContext extends ScreenStatus {}

let current: ScreenContext | null = null;
let generation = 0;

const EMPTY_STATUS: ScreenStatus = {
  active: false,
  id: "",
  capturedAt: 0,
  expiresAt: 0,
  mode: "",
  source: "",
  width: 0,
  height: 0,
  ocrText: "",
  description: "",
  hasOcr: false,
  hasVision: false,
  ocrError: "",
  visionError: "",
};

/** Screen awareness needs both the master switch and the screen access switch. */
export function screenAllowed(): boolean {
  const s = getSettings();
  return s.screenAwareness === true && s.access.screen !== false;
}

function fresh(): ScreenContext | null {
  if (!current) return null;
  if (!screenAllowed() || current.expiresAt <= Date.now()) {
    current = null;
    return null;
  }
  return current;
}

export function currentScreenStatus(): ScreenStatus {
  const ctx = fresh();
  return ctx ? { ...ctx } : { ...EMPTY_STATUS };
}

export function clearScreenContext(): void {
  generation++;
  current = null;
}

/** Screen context for a chat turn. Stale or missing context returns null. */
export function screenContextText(): string | null {
  const ctx = fresh();
  if (!ctx) return null;
  const ageSec = Math.max(0, Math.round((Date.now() - ctx.capturedAt) / 1000));
  const expiresSec = Math.max(0, Math.round((ctx.expiresAt - Date.now()) / 1000));
  const parts: string[] = [];
  parts.push(
    `An owner-authorized screenshot was captured ${ageSec} seconds ago (${ctx.mode} capture, source: ${ctx.source}). ` +
      `This is a past capture, not a live view. It expires in ${expiresSec} seconds. ` +
      "Use it only to answer questions about what was on the screen at that moment. " +
      "Never say you are watching the screen continuously. If the owner needs current screen content, say that they can ask you to look again.",
  );
  if (ctx.description) parts.push(`Visual description from the vision model:\n${ctx.description}`);
  if (ctx.ocrText) parts.push(`Text read from the screen by OCR (may contain small errors):\n${ctx.ocrText.slice(0, 3500)}`);
  if (!ctx.description && !ctx.ocrText) parts.push("The capture produced no readable text and no visual description.");
  return parts.join("\n\n");
}

interface OcrResult {
  ok: boolean;
  text: string;
  error?: string;
}

function psDir(): string {
  return process.env.AELI_PS_DIR || join(BASE_DIR, "companion", "ps");
}

async function runOcr(bytes: Uint8Array, mime: string, signal?: AbortSignal): Promise<OcrResult> {
  if (process.platform !== "win32") {
    return { ok: false, text: "", error: "OCR uses the Windows built-in engine and works only on Windows." };
  }
  const script = join(psDir(), "ocr.ps1");
  if (!existsSync(script)) return { ok: false, text: "", error: "The OCR script is missing from the companion files." };
  const dir = mkdtempSync(join(tmpdir(), "aeli-screen-"));
  const ext = mime.includes("png") ? "png" : "jpg";
  const file = join(dir, `shot.${ext}`);
  writeFileSync(file, bytes);
  try {
    const proc = Bun.spawn(
      ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Path", file],
      { stdout: "pipe", stderr: "pipe" },
    );
    const timer = setTimeout(() => proc.kill(), 20_000);
    const onAbort = () => proc.kill();
    signal?.addEventListener("abort", onAbort);
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    await proc.exited;
    const line = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("{"))
      .pop();
    if (!line) {
      return { ok: false, text: "", error: stderr.trim().slice(0, 160) || "Windows OCR returned no result." };
    }
    const parsed = JSON.parse(line) as { ok?: boolean; text?: string; error?: string };
    if (parsed.ok === false) return { ok: false, text: "", error: parsed.error || "Windows OCR failed." };
    return { ok: true, text: String(parsed.text ?? "").trim().slice(0, 6000) };
  } catch (err) {
    return { ok: false, text: "", error: (err as Error).message };
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function parseImage(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return null;
  if (match[2].length > 8_000_000) return null;
  try {
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length < 100 || bytes.length > 6_000_000) return null;
    return { mime: match[1] === "image/jpg" ? "image/jpeg" : match[1], bytes: new Uint8Array(bytes) };
  } catch {
    return null;
  }
}

export interface CaptureInput {
  imageDataUrl: string;
  mode?: string;
  source?: string;
  width?: number;
  height?: number;
}

export interface CaptureOutcome {
  ok: boolean;
  status: ScreenStatus;
  error?: string;
}

/**
 * Run one authorized capture through OCR and vision. The previous context is
 * dropped at once, so a failed refresh can never leave an old screenshot
 * looking like the current one.
 */
export async function captureAndAnalyze(input: CaptureInput): Promise<CaptureOutcome> {
  const settings = getSettings();
  if (!screenAllowed()) {
    audit("owner", "screen.capture", { ok: false, reason: "screen awareness off" }, "denied");
    return {
      ok: false,
      status: { ...EMPTY_STATUS },
      error: "Screen awareness is off. Turn it on in Settings, section Desktop and Screen Awareness.",
    };
  }
  const image = parseImage(input.imageDataUrl ?? "");
  if (!image) {
    return { ok: false, status: currentScreenStatus(), error: "The screenshot is not a valid image or is too large." };
  }
  const myGeneration = ++generation;
  current = null;

  const mode = ["full", "window", "region"].includes(String(input.mode)) ? String(input.mode) : "full";
  const source = input.source === "companion" ? "companion" : "browser";
  const minutes = Math.max(1, Math.min(120, Number(settings.screenContextMinutes) || 5));
  const capturedAt = Date.now();
  const vision = visionInfo();
  const ocrPromise = runOcr(image.bytes, image.mime);
  const visionPromise = vision.configured
    ? analyzeScreen(input.imageDataUrl, "")
    : Promise.resolve({ ok: false, text: "", error: "No vision model is configured. Only OCR text is available." });
  const [ocr, seen] = await Promise.all([ocrPromise, visionPromise]);

  // A newer capture or a clear happened while this one was running.
  if (myGeneration !== generation) {
    return { ok: false, status: currentScreenStatus(), error: "This capture was replaced by a newer one." };
  }

  const status: ScreenStatus = {
    active: true,
    id: `scr_${capturedAt.toString(36)}`,
    capturedAt,
    expiresAt: capturedAt + minutes * 60_000,
    mode,
    source,
    width: Math.max(0, Math.round(Number(input.width) || 0)),
    height: Math.max(0, Math.round(Number(input.height) || 0)),
    ocrText: ocr.ok ? ocr.text : "",
    description: seen.ok ? seen.text : "",
    hasOcr: ocr.ok && Boolean(ocr.text),
    hasVision: seen.ok && Boolean(seen.text),
    ocrError: ocr.ok ? "" : ocr.error || "OCR failed.",
    visionError: seen.ok ? "" : seen.error || "Vision analysis failed.",
  };
  const ok = status.hasOcr || status.hasVision;
  if (ok) current = status;
  audit(
    source === "companion" ? "device" : "owner",
    "screen.capture",
    { ok, mode, source, width: status.width, height: status.height, chars: status.ocrText.length, vision: status.hasVision },
    ok ? "ok" : "error",
  );
  if (ok) return { ok: true, status: { ...status } };

  const reason = [status.visionError, status.ocrError].filter(Boolean).join(" ");
  return { ok: false, status: { ...status, active: false }, error: `I could not read the screen. ${reason}`.trim() };
}

/** Expire the context on a timer, so a stale screenshot never stays "current". */
setInterval(() => {
  if (current && current.expiresAt <= Date.now()) current = null;
}, 15_000).unref?.();

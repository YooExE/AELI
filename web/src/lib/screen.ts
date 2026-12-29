/**
 * Browser screen capture for screen awareness.
 *
 * Every capture is one shot: the browser shows its own share picker, one frame
 * is taken, and the video track is stopped at once. Nothing is recorded and no
 * stream stays open. The frame is scaled to at most 1280 px wide as a JPEG to
 * keep memory and upload small on a 16 GB laptop.
 */
import { getToken } from "./api.ts";
import type { ScreenStatus } from "../types.ts";

export type CaptureMode = "full" | "window" | "region";

export interface Snapshot {
  dataUrl: string;
  width: number;
  height: number;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_WIDTH = 1280;

export function captureSupported(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The screenshot could not be read."));
    img.src = src;
  });
}

function scaledJpeg(source: CanvasImageSource, sw: number, sh: number, maxWidth: number): Snapshot {
  const scale = Math.min(1, maxWidth / Math.max(1, sw));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot process the screenshot.");
  ctx.drawImage(source, 0, 0, sw, sh, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.8), width: w, height: h };
}

/**
 * Capture one frame. The browser picker lets the owner choose a screen, a
 * window or a tab. For "region", the owner then drags a rectangle over the
 * snapshot. Returns null when the owner cancels.
 */
export async function captureDisplay(
  mode: CaptureMode,
  pickRegion: (snapshot: Snapshot) => Promise<CropRect | null>,
): Promise<Snapshot | null> {
  if (!captureSupported()) {
    throw new Error("This browser cannot capture the screen. Use Microsoft Edge or Chrome.");
  }
  const video: MediaTrackConstraints & { displaySurface?: string } = {
    frameRate: { ideal: 1 },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  };
  // A hint to the browser picker; the owner always makes the final choice.
  video.displaySurface = mode === "window" ? "window" : "monitor";
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video,
    audio: false,
    preferCurrentTab: false,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "exclude",
  } as DisplayMediaStreamOptions);
  try {
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error("The browser did not share a screen.");
    const el = document.createElement("video");
    el.srcObject = stream;
    el.muted = true;
    el.playsInline = true;
    await el.play().catch(() => undefined);
    await new Promise<void>((resolve) => {
      if (el.readyState >= 2 && el.videoWidth > 0) {
        resolve();
        return;
      }
      const done = () => resolve();
      el.onloadeddata = done;
      window.setTimeout(done, 2500);
    });
    // Give the frame one paint to settle.
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    const vw = el.videoWidth || 1280;
    const vh = el.videoHeight || 720;
    const full = scaledJpeg(el, vw, vh, MAX_WIDTH);
    if (mode !== "region") return full;

    const rect = await pickRegion(full);
    if (!rect) return null;
    const img = await loadImage(full.dataUrl);
    const x = Math.max(0, Math.min(full.width - 2, Math.round(rect.x)));
    const y = Math.max(0, Math.min(full.height - 2, Math.round(rect.y)));
    const w = Math.max(2, Math.min(full.width - x, Math.round(rect.w)));
    const h = Math.max(2, Math.min(full.height - y, Math.round(rect.h)));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot crop the screenshot.");
    ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.8), width: w, height: h };
  } finally {
    // One shot only: stop every track at once.
    stream.getTracks().forEach((t) => t.stop());
  }
}

export interface CaptureResponse {
  ok: boolean;
  status: ScreenStatus;
  error?: string;
}

/** Send one screenshot to the core. The image is processed and not stored. */
export async function postScreenCapture(
  snapshot: Snapshot,
  mode: CaptureMode,
  signal?: AbortSignal,
): Promise<CaptureResponse> {
  const token = getToken();
  const res = await fetch("/api/screen/capture", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({
      imageDataUrl: snapshot.dataUrl,
      mode,
      width: snapshot.width,
      height: snapshot.height,
    }),
    signal,
  });
  const text = await res.text();
  let data: Partial<CaptureResponse> & { error?: string } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok && data.error) throw new Error(data.error);
  if (!res.ok) throw new Error(`Screen capture failed (${res.status}).`);
  return {
    ok: Boolean(data.ok),
    status: (data.status ?? ({} as ScreenStatus)) as ScreenStatus,
    error: data.error,
  };
}

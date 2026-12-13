/**
 * Central audio interaction manager.
 *
 * One store holds the audio state for every component. One microphone capture
 * pipeline, with echo cancellation and noise suppression when the browser has
 * them, feeds the level meter that the halo shows.
 *
 * Interruption is not decided here: the voice engine accepts only a short stop
 * order while AELI speaks.
 */
import { useEffect, useState } from "react";

export type AudioState = "idle" | "listening" | "thinking" | "speaking" | "interrupted" | "error";

type Listener = (state: AudioState) => void;

class AudioStateStore {
  private state: AudioState = "idle";
  private listeners = new Set<Listener>();

  get(): AudioState {
    return this.state;
  }

  set(next: AudioState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/** The single source of truth for the audio state. */
export const audioState = new AudioStateStore();

export function useAudioState(): AudioState {
  const [state, setState] = useState<AudioState>(audioState.get());
  useEffect(() => audioState.subscribe(setState), []);
  return state;
}

/** What the browser really applied to the microphone stream. */
export interface CaptureInfo {
  opened: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  reason: string;
}

const EMPTY_INFO: CaptureInfo = {
  opened: false,
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  reason: "The microphone has not been opened yet.",
};

/**
 * One microphone stream for the whole application. Opening it twice would
 * give two audio pipelines, two echo filters and two mic indicators.
 */
class MicCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private raf = 0;
  private listeners = new Set<(level: number) => void>();
  private current = 0;
  private opening: Promise<CaptureInfo> | null = null;
  private info: CaptureInfo = EMPTY_INFO;

  get captureInfo(): CaptureInfo {
    return this.info;
  }

  get level(): number {
    return this.current;
  }

  async open(): Promise<CaptureInfo> {
    if (this.stream && this.analyser) return this.info;
    if (this.opening) return this.opening;
    this.opening = this.doOpen().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async doOpen(): Promise<CaptureInfo> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.info = { ...EMPTY_INFO, opened: false, reason: "This browser cannot open a microphone stream." };
      return this.info;
    }
    const supported = navigator.mediaDevices.getSupportedConstraints?.() ?? {};
    const audio: MediaTrackConstraints = {};
    if (supported.echoCancellation) audio.echoCancellation = true;
    if (supported.noiseSuppression) audio.noiseSuppression = true;
    if (supported.autoGainControl) audio.autoGainControl = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio });
      const track = stream.getAudioTracks()[0];
      const settings = track?.getSettings?.() ?? {};
      this.stream = stream;
      this.info = {
        opened: true,
        echoCancellation: settings.echoCancellation === true,
        noiseSuppression: settings.noiseSuppression === true,
        autoGainControl: settings.autoGainControl === true,
        reason: settings.echoCancellation
          ? "Echo cancellation is active. Echo is reduced, not removed."
          : "Echo cancellation is not available. AELI keeps the microphone quiet while she speaks.",
      };
      this.startMeter(stream);
      return this.info;
    } catch (err) {
      this.info = {
        ...EMPTY_INFO,
        opened: false,
        reason: `The microphone stream could not open: ${(err as Error).message}`,
      };
      return this.info;
    }
  }

  private startMeter(stream: MediaStream): void {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.7;
    source.connect(analyser);
    this.analyser = analyser;
    const data = new Uint8Array(analyser.frequencyBinCount);

    let lastSent = 0;
    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      this.current = Math.min(1, Math.sqrt(sum / data.length) * 4);
      const now = Date.now();
      if (now - lastSent >= 50) {
        lastSent = now;
        for (const listener of [...this.listeners]) listener(this.current);
      }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  onLevel(listener: (level: number) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.analyser = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.current = 0;
    this.info = EMPTY_INFO;
    for (const listener of [...this.listeners]) listener(0);
  }
}

export const micCapture = new MicCapture();

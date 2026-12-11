/**
 * Central audio interaction manager.
 *
 * One store holds the audio state for every component. One microphone capture
 * pipeline, with echo cancellation and noise suppression when the browser has
 * them, feeds both the level meter and the barge-in detector.
 *
 * The detector is deliberately conservative: a loud sound alone never
 * interrupts AELI. The mic must also produce words that are not her own.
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

export interface BargeInOptions {
  /** The owner turned voice interruption on. */
  enabled: boolean;
  /** Ignore the first moment of playback, where echo is strongest. */
  echoGuardMs: number;
  /** How long mic energy must last before words count as speech. */
  minSpeechMs: number;
  /** How recent the mic energy must be for words to count. */
  latchMs: number;
  /** Level that counts as possible speech. */
  floor: number;
  /** A shared word ratio at or above this means AELI is hearing herself. */
  echoOverlap: number;
}

const DEFAULTS: BargeInOptions = {
  enabled: true,
  echoGuardMs: 450,
  minSpeechMs: 380,
  latchMs: 1600,
  floor: 0.045,
  echoOverlap: 0.5,
};

const STOP_PHRASE = /\b(stop|stop it|stop speaking|be quiet|silence|shut up|wait|hold on|cancel that)\b/i;
const NOISE_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "is", "it", "that", "this", "um", "uh", "hmm", "so", "you", "i",
]);

export type BargeDecision = "interrupt" | "echo" | "ignore";

/** Pure decision logic, so it can be tested without a real microphone. */
export class BargeInGate {
  private options: BargeInOptions;
  private spoken = new Set<string>();
  private playing = false;
  private startedAt = 0;
  private lastSpeechAt = 0;
  private speechStartedAt = 0;
  private aboveFloor = false;
  private lastDecision: BargeDecision = "ignore";

  constructor(options: Partial<BargeInOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
  }

  configure(patch: Partial<BargeInOptions>): void {
    this.options = { ...this.options, ...patch };
    if (!this.options.enabled) this.playing = false;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get decision(): BargeDecision {
    return this.lastDecision;
  }

  beginPlayback(text: string, at = Date.now()): void {
    this.spoken = new Set(tokens(text));
    this.playing = true;
    this.startedAt = at;
    this.lastDecision = "ignore";
    this.aboveFloor = false;
    this.speechStartedAt = 0;
  }

  endPlayback(): void {
    this.playing = false;
    this.startedAt = 0;
    this.aboveFloor = false;
    this.speechStartedAt = 0;
    this.lastDecision = "ignore";
  }

  /** Feed a mic level sample. Returns true when energy has lasted long enough. */
  noteLevel(level: number, at = Date.now()): boolean {
    if (level >= this.options.floor) {
      this.lastSpeechAt = at;
      if (!this.aboveFloor) {
        this.aboveFloor = true;
        this.speechStartedAt = at;
      }
      return at - this.speechStartedAt >= this.options.minSpeechMs;
    }
    this.aboveFloor = false;
    this.speechStartedAt = 0;
    return false;
  }

  /**
   * Decide what a transcript heard during playback means.
   * A stop phrase always interrupts. Otherwise the words must differ from the
   * words AELI is saying, and the mic must have made real speech just before.
   */
  evaluate(text: string, at = Date.now()): BargeDecision {
    if (!this.playing || !this.options.enabled) return this.lastDecision = "ignore";
    if (at - this.startedAt < this.options.echoGuardMs) return this.lastDecision = "ignore";

    const clean = text.trim();
    if (!clean) return this.lastDecision = "ignore";
    if (STOP_PHRASE.test(clean)) return this.lastDecision = "interrupt";

    const words = tokens(clean);
    if (words.length < 2) return this.lastDecision = "ignore";

    const spokenHit = words.filter((w) => this.spoken.has(w)).length / words.length;
    if (spokenHit >= this.options.echoOverlap) return this.lastDecision = "echo";

    const fresh = words.filter((w) => !this.spoken.has(w) && !NOISE_WORDS.has(w)).length;
    if (fresh < 2) return this.lastDecision = "ignore";
    if (at - this.lastSpeechAt > this.options.latchMs) return this.lastDecision = "ignore";

    return this.lastDecision = "interrupt";
  }
}

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1);
}

/** True when the browser reports support for echo cancellation. */
export function echoCancellationSupported(): boolean {
  try {
    return navigator.mediaDevices?.getSupportedConstraints?.().echoCancellation === true;
  } catch {
    return false;
  }
}

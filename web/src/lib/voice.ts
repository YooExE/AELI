/**
 * Voice engine.
 *
 * Speech recognition uses the browser's Web Speech API, which in Edge and
 * Chrome is processed by the platform. Nothing is sent to the AELI server.
 * Speech output uses the local speechSynthesis voices.
 *
 * This file reports capability honestly: if the browser has no recogniser,
 * `supported` stays false and the interface falls back to push-to-talk typing.
 */

type SpeechRecognitionAlternative = { transcript: string; confidence: number };
type SpeechRecognitionResult = { isFinal: boolean; length: number; [index: number]: SpeechRecognitionAlternative };
type SpeechRecognitionEvent = {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechRecognitionResult };
};
type SpeechRecognitionErrorEvent = { error: string; message?: string };

interface RecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type RecognitionCtor = new () => RecognitionInstance;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechSupported = (): boolean => recognitionCtor() !== null;
export const synthSupported = (): boolean => typeof window !== "undefined" && "speechSynthesis" in window;

import { micCapture } from "./audio.ts";

export interface VoiceEngineOptions {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onStateChange: (listening: boolean) => void;
  onError: (message: string) => void;
  onLevel: (level: number) => void;
  onWakeWord: (command: string) => void;
  /** A finished sentence was dropped because it had no wake word. */
  onRejected?: (text: string) => void;
  /** The owner said a stop phrase while AELI was speaking. */
  onStopCommand?: () => void;
  /** Words heard while AELI is speaking. The audio manager decides if they are a real interruption. */
  onSpeechWhileSpeaking?: (text: string, final: boolean) => void;
  /** The owner told AELI to stop listening, so she waits for the wake word again. */
  onSleep?: () => void;
  /** Waking state changed: true means every sentence is a request. */
  onAwakeChange?: (awake: boolean) => void;
}

/** Greeting words that may come before the name. */
const GREETINGS = ["hey", "hei", "hay", "hi", "hello", "ok", "okay"];

/** Spellings that speech services return for "AELI", said as "ay-lee". */
const NAME_ALIASES = [
  "aeli",
  "aelie",
  "aelli",
  "aely",
  "ailee",
  "ailey",
  "aylee",
  "ayli",
  "aylie",
  "ayley",
  "ay lee",
  "a lee",
  "a lie",
  "a ey lee",
  "a e l i",
  "eili",
  "eilee",
  "e lee",
  "eli",
  "ely",
  "ellie",
  "elly",
  "elli",
  "ali",
  "allie",
  "ally",
  "aly",
  "alee",
  "aley",
  "aili",
];

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function aliasBody(list: string[]): string {
  return [...new Set(list)]
    .filter((value) => value.trim().length > 0)
    .sort((a, b) => b.length - a.length)
    .map((value) =>
      value
        .split(/\s+/)
        .map(escapeRegex)
        .join("[^\\p{L}\\p{N}]+"),
    )
    .join("|");
}

/**
 * Build a matcher from the wake word that the owner set in Settings.
 * The greeting is optional, and the name is matched near the start of the
 * sentence, because services write "AELI" as "Ellie", "Ailey" and more.
 */
function buildWakePattern(word: string): RegExp {
  const tokens = (word || "aeli")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  const core = tokens.filter((token) => !GREETINGS.includes(token.toLowerCase())).join(" ") || "aeli";
  const names = NAME_ALIASES.includes(core.toLowerCase()) ? [core, ...NAME_ALIASES] : [core];
  const nameBody = aliasBody(names);
  const greetBody = aliasBody(GREETINGS);
  return new RegExp(
    `(?:(?:^|[^\\p{L}\\p{N}]+)(?:${greetBody})[^\\p{L}\\p{N}]+(?:${nameBody})|^[^\\p{L}\\p{N}]*(?:${nameBody}))(?=$|[^\\p{L}\\p{N}])[^\\p{L}\\p{N}]*`,
    "iu",
  );
}

export class VoiceEngine {
  private rec: RecognitionInstance | null = null;
  private shouldListen = false;
  private continuous = true;
  private wakeWord = "aeli";
  private wakePattern: RegExp = buildWakePattern("aeli");
  private requireWake = false;
  /**
   * Waking state in wake-word mode. Asleep means only the wake word is used.
   * Awake means every finished sentence is a request, like a live conversation.
   */
  private awake = true;
  /** The wake word was heard on its own. Accept the next sentence as the command. */
  private armedUntil = 0;
  private speaking = false;
  /** Ignore microphone text for a moment after speech ends, so the tail is not sent. */
  private ignoreUntil = 0;
  /** Removes the shared microphone level listener. */
  private stopLevel: (() => void) | null = null;
  private opts: VoiceEngineOptions;
  private restartTimer: number | null = null;
  /** Latest unconfirmed text, used when the browser never confirms it. */
  private partial = "";
  private partialAt = 0;
  private partialTimer: number | null = null;
  /** When the last recording session started, to detect quick end loops. */
  private lastStartAt = 0;
  /** How many sessions ended almost at once, in a row. */
  private quickEnds = 0;
  private visibleHandler: (() => void) | null = null;
  /** Last listening state sent to the interface, so it does not flicker. */
  private lastState: boolean | null = null;

  constructor(opts: VoiceEngineOptions) {
    this.opts = opts;
  }

  get supported(): boolean {
    return speechSupported();
  }

  setWakeWord(word: string): void {
    this.wakeWord = (word || "aeli").trim().toLowerCase();
    this.wakePattern = buildWakePattern(this.wakeWord);
  }

  /** Return the spoken command after the wake word, or null when it is absent. */
  private takeCommand(text: string): string | null {
    const match = text.match(this.wakePattern);
    if (!match || match.index === undefined) return null;
    const end = match.index + match[0].length;
    return text.slice(end).trim();
  }

  setContinuous(value: boolean): void {
    this.continuous = value;
    if (this.rec) this.rec.continuous = value;
  }

  setRequireWake(value: boolean): void {
    const changed = this.requireWake !== value;
    this.requireWake = value;
    this.armedUntil = 0;
    if (changed) this.setAwake(!value);
  }

  /** In wake-word mode, false means AELI ignores speech until the name is said. */
  setAwake(value: boolean): void {
    if (this.awake === value) return;
    this.awake = value;
    if (!value) this.armedUntil = 0;
    this.opts.onAwakeChange?.(value);
  }

  isAwake(): boolean {
    return !this.requireWake || this.awake;
  }

  /** "Stop listening", "go to sleep" and close phrases put AELI back to sleep. */
  private isSleepPhrase(text: string): boolean {
    const clean = text
      .toLowerCase()
      .replace(/[^\p{L}\s']/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean || clean.split(" ").length > 6) return false;
    return /^(?:hey |ok |okay )?(?:aeli |aylee |ellie )?(?:please )?(?:stop listening(?: to me| now)?|stop listen|stop it|stop|go to sleep|sleep(?: now)?|goodbye|bye|bye bye|that'?s all|thats all|we'?re done|were done|shut down(?: now)?|shut up)(?: now| please)?$/.test(
      clean.replace(/^(?:hey |ok |okay )?(?:aeli |aylee |ellie |ailey )?/, ""),
    );
  }

  setSpeaking(value: boolean): void {
    this.speaking = value;
    this.ignoreUntil = value ? 0 : Date.now() + 300;
    if (!value) {
      // Drop stale words from the tail of the answer.
      this.partial = "";
      this.armedUntil = 0;
    }
  }

  /**
   * The owner interrupted by voice. Stop treating the mic as playback echo and
   * accept the next finished sentence as a new request at once.
   */
  acceptInterruption(): void {
    this.speaking = false;
    this.ignoreUntil = 0;
    this.partial = "";
    this.armedUntil = 0;
    this.opts.onInterim("");
  }

  /** Clear any buffered words after playback ends, so they cannot start a turn. */
  resumeAfterSpeech(): void {
    this.partial = "";
    this.armedUntil = 0;
    this.opts.onInterim("");
  }

  isListening(): boolean {
    return this.shouldListen;
  }

  /** Report the listening state only when it really changes. */
  private setState(value: boolean): void {
    if (this.lastState === value) return;
    this.lastState = value;
    this.opts.onStateChange(value);
  }

  /** Open the microphone indicator and level meter. */
  async start(): Promise<void> {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      this.opts.onError("This browser has no speech recognition. Use push-to-talk with typed text instead.");
      return;
    }
    if (this.shouldListen) return;
    this.shouldListen = true;

    // Some browsers show text but never mark it final. When the text stops
    // changing for a moment, treat it as the sentence so the turn can start.
    if (!this.partialTimer) {
      this.partialTimer = window.setInterval(() => {
        if (!this.partial || this.speaking || Date.now() < this.ignoreUntil) return;
        if (Date.now() - this.partialAt < 4500) return;
        const text = this.partial;
        this.partial = "";
        this.opts.onInterim("");
        this.handleFinal(text);
      }, 500);
    }

    // Use the one shared capture pipeline. Waiting for the microphone
    // permission here would block recognition when the prompt stays open.
    void this.openCapture();

    // Browsers stop recognition while the window is hidden. Do not restart in
    // a loop in the background; wait until the owner looks at the page again.
    if (!this.visibleHandler) {
      this.visibleHandler = () => {
        if (!this.shouldListen || document.visibilityState === "hidden") return;
        if (this.restartTimer) return;
        if (this.rec) this.tryStart();
      };
      document.addEventListener("visibilitychange", this.visibleHandler);
    }

    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.continuous = this.continuous;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      this.lastStartAt = Date.now();
      this.setState(true);
    };

    rec.onresult = (event) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (!transcript) continue;
        if (result.isFinal) final += transcript;
        else interim += transcript;
      }
      // AELI must not answer its own voice. While she speaks, words go to the
      // audio manager, which checks them for echo before any interruption.
      if (this.speaking) {
        const candidate = (final.trim() || interim.trim()).trim();
        if (candidate) {
          this.opts.onSpeechWhileSpeaking?.(candidate, Boolean(final.trim()));
        }
        if (final.trim()) {
          if (/\b(stop speaking|be quiet|silence|stop)\b/i.test(final)) {
            this.opts.onStopCommand?.();
          }
          // She can also be told to sleep while she is speaking.
          if (this.awake && this.isSleepPhrase(final)) {
            this.setAwake(false);
            this.opts.onSleep?.();
          }
        }
        this.opts.onInterim("");
        return;
      }

      // A short quiet window after playback stops stale audio from starting a turn.
      if (Date.now() < this.ignoreUntil) {
        this.opts.onInterim("");
        return;
      }

      if (interim) {
        this.partial = interim.trim();
        this.partialAt = Date.now();
        this.opts.onInterim(this.partial);
      }

      if (final.trim()) {
        this.partial = "";
        this.opts.onInterim("");
        this.handleFinal(final.trim());
      }
    };

    rec.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.shouldListen = false;
        this.setState(false);
        this.opts.onError("The microphone is blocked. Allow microphone access in the browser, then try again.");
        return;
      }
      if (event.error === "audio-capture") {
        this.opts.onError("No microphone was found. Connect a microphone or headset, then try again.");
        return;
      }
      if (event.error === "network") {
        this.opts.onError("The speech service could not be reached. Check your internet, then use Microsoft Edge.");
        return;
      }
      this.opts.onError(`Speech recognition failed: ${event.error}`);
    };

    rec.onend = () => {
      if (!this.shouldListen) {
        this.setState(false);
        return;
      }

      // Edge ends a session after silence and needs a new one. If it dies
      // almost at once again and again, slow down and stop the loop.
      const lived = Date.now() - this.lastStartAt;
      this.quickEnds = lived < 600 ? this.quickEnds + 1 : 0;
      if (this.quickEnds >= 8) {
        this.shouldListen = false;
        this.quickEnds = 0;
        if (this.restartTimer) window.clearTimeout(this.restartTimer);
        this.restartTimer = null;
        this.setState(false);
        this.opts.onError("Speech recognition keeps closing. Click the mic button again, or use Microsoft Edge.");
        return;
      }

      // Keep the indicator steady across a quick restart, so the mic does not
      // blink on and off. The audio meter stream also stays open.
      this.setState(true);
      if (this.restartTimer) window.clearTimeout(this.restartTimer);
      const delay = this.speaking ? 700 : Math.min(1500, 300 + this.quickEnds * 250);
      this.restartTimer = window.setTimeout(() => {
        this.restartTimer = null;
        if (!this.shouldListen) {
          this.setState(false);
          return;
        }
        if (document.visibilityState === "hidden") return;
        this.tryStart();
      }, delay);
    };

    this.rec = rec;
    this.tryStart();
  }

  /**
   * Route one finished sentence.
   *
   * Awake: everything is a request, so a conversation flows without repeating
   * the name. Asleep: only the wake word is acted on and all other speech, from
   * the room or from a screen, is ignored.
   */
  private handleFinal(text: string): void {
    if (!text) return;

    if (this.awake && this.isSleepPhrase(text)) {
      this.setAwake(false);
      this.opts.onSleep?.();
      return;
    }

    if (!this.requireWake) {
      this.opts.onFinal(text);
      return;
    }

    // Browsers often cut the wake phrase and the request into two separate
    // results. Arm a short window so the request is not lost.
    const command = this.takeCommand(text);
    if (command !== null) {
      this.armedUntil = 0;
      this.setAwake(true);
      if (command) {
        this.opts.onWakeWord(command);
      } else {
        this.armedUntil = Date.now() + 12000;
        this.opts.onWakeWord("");
      }
      return;
    }

    if (this.awake || Date.now() < this.armedUntil) {
      this.armedUntil = 0;
      this.opts.onFinal(text);
      return;
    }

    // Asleep: ignore the room completely. Other voices and screens must not
    // make AELI answer. Only the wake word brings her back.
  }

  private tryStart(): void {
    try {
      this.rec?.start();
    } catch {
      /* already started */
    }
  }

  stop(): void {
    this.shouldListen = false;
    this.awake = !this.requireWake;
    this.opts.onInterim("");
    this.quickEnds = 0;
    if (this.visibleHandler) {
      document.removeEventListener("visibilitychange", this.visibleHandler);
      this.visibleHandler = null;
    }
    if (this.restartTimer) window.clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.partialTimer) window.clearInterval(this.partialTimer);
    this.partialTimer = null;
    this.partial = "";
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    this.rec = null;
    this.setState(false);
    this.closeMeter();
  }

  /** Open the shared capture pipeline once, and forward its level. */
  private async openCapture(): Promise<void> {
    try {
      await micCapture.open();
    } catch {
      return;
    }
    if (!this.stopLevel) this.stopLevel = micCapture.onLevel((level) => this.opts.onLevel(level));
  }

  private closeMeter(): void {
    this.stopLevel?.();
    this.stopLevel = null;
    micCapture.close();
    this.opts.onLevel(0);
  }
}

/** Choose a soft feminine voice when one is available. */
export function pickVoice(preferredName: string): SpeechSynthesisVoice | null {
  if (!synthSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }
  const score = (v: SpeechSynthesisVoice): number => {
    const name = v.name.toLowerCase();
    let s = 0;
    if (/female|aria|jenny|zira|samantha|ava|serena|karen|moira|tessa|sonia|libby|natasha|emma|olivia|amelie|amala|neerja|swara|heera/.test(name)) s += 10;
    if (name.includes("google us english")) s += 6;
    if (name.includes("google uk english female")) s += 8;
    if (/male|david|mark|george|daniel|ryan|guy|alex|fred|tom/.test(name)) s -= 8;
    if (v.lang.toLowerCase().startsWith("en")) s += 4;
    if (v.localService) s += 1;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export function listVoices(): SpeechSynthesisVoice[] {
  if (!synthSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
}

export interface SpeakOptions {
  text: string;
  voiceName: string;
  rate: number;
  pitch: number;
  onStart?: () => void;
  onEnd?: () => void;
  onBoundary?: () => void;
}

/** Speak, replacing anything already being said. */
export function speak(options: SpeakOptions): void {
  if (!synthSupported()) {
    options.onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const clean = options.text
    .replace(/[*_#`>]/g, "")
    // The voice would spell "AELI" as single letters. Write the sound instead.
    .replace(/\bA\.?E\.?L\.?I\.?\b/gi, "Ay-lee")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) {
    options.onEnd?.();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(clean);
  const voice = pickVoice(options.voiceName);
  if (voice) utterance.voice = voice;
  utterance.rate = Math.min(2, Math.max(0.5, options.rate));
  utterance.pitch = Math.min(2, Math.max(0.5, options.pitch));
  utterance.onstart = () => options.onStart?.();
  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => options.onEnd?.();
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (synthSupported()) window.speechSynthesis.cancel();
}

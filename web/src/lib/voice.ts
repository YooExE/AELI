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
  /** The owner said a stop phrase while AELI was speaking. */
  onStopCommand?: () => void;
  /** Words from the owner, not from AELI's own voice, heard while she speaks. */
  onInterruption?: (text: string) => void;
  /** Speech was dropped because she is asleep and the wake word was missing. */
  onIgnored?: (text: string) => void;
  /** The owner told AELI to stop listening, so she waits for the wake word again. */
  onSleep?: () => void;
  /** Waking state changed: true means every sentence is a request. */
  onAwakeChange?: (awake: boolean) => void;
}

/** Small words that cannot start a request by themselves. */
const NOISE_WORDS = new Set([
  "the", "and", "or", "of", "to", "is", "it", "that", "this", "um", "uh", "hmm", "so", "you",
]);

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
  // Hindi speech recognition writes the name in Devanagari.
  "एली",
  "ऐली",
  "आयली",
  "एेली",
  "एलि",
  "ऐलि",
  "अेली",
  "अली",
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
  /** BCP-47 language for the speech recogniser. Empty keeps the browser default. */
  private locale = "";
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
  /** True when AELI closed the session on purpose, so it is not a fault. */
  private intentionalRestart = false;
  /** Words of the answer that is playing now, so her own voice can be told apart. */
  private spokenWords = new Set<string>();
  /** When the answer started, to leave the first moment of echo alone. */
  private speakStartedAt = 0;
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

  /**
   * Set the recognition language: "hi-IN" for Hindi, "en-IN" for English and
   * Hinglish. A running session is restarted, so the change applies at once.
   */
  setLocale(locale: string): void {
    const next = (locale || "").trim();
    if (next === this.locale) return;
    this.locale = next;
    if (this.rec) {
      // The running session keeps its own lang, so update it before restarting.
      this.rec.lang = next || this.defaultLocale();
      if (this.shouldListen) {
        this.intentionalRestart = true;
        this.restartRecognition();
      }
    }
  }

  /** English by default. A Hindi browser keeps Hindi. */
  private defaultLocale(): string {
    const browserLocale = (navigator.language || "en-US").toLowerCase();
    if (browserLocale.startsWith("hi")) return "hi-IN";
    return browserLocale.startsWith("en") ? navigator.language : "en-US";
  }

  getLocale(): string {
    return this.locale;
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

  /** Words that carry no meaning on their own. */
  private words(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s']/gu, " ")
      .split(/\s+/)
      .filter((word) => word.length > 1);
  }

  /**
   * True when most of the words are words AELI is saying right now. Such text
   * is her own voice coming back through the microphone.
   */
  private isEcho(text: string): boolean {
    const words = this.words(text);
    if (!words.length) return true;
    const hit = words.filter((word) => this.spokenWords.has(word)).length / words.length;
    return hit >= 0.5;
  }

  /** A real interruption: new words, spoken out loud, after the first moment. */
  private isInterruption(text: string): boolean {
    if (Date.now() - this.speakStartedAt < 700) return false;
    if (this.isEcho(text)) return false;
    const fresh = this.words(text).filter((word) => !this.spokenWords.has(word) && !NOISE_WORDS.has(word));
    return fresh.length >= 2;
  }

  /** A short, clear order to stop talking. Longer text is treated as echo. */
  private isStopPhrase(text: string): boolean {
    const clean = text
      .toLowerCase()
      .replace(/[^\p{L}\s']/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean || clean.split(" ").length > 4) return false;
    return /^(?:hey |ok |okay )?(?:aeli |aylee |ellie )?(?:please )?(?:stop(?: speaking| talking| it| now)?|be quiet|silence|shut up|wait|hold on|cancel that|never mind|ruko|ruk|chup(?: raho)?|bas|रुको|चुप|बस)$/.test(
      clean,
    );
  }

  /** "Stop listening", "go to sleep" and close phrases put AELI back to sleep. */
  private isSleepPhrase(text: string): boolean {
    const clean = text
      .toLowerCase()
      .replace(/[^\p{L}\s']/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean || clean.split(" ").length > 6) return false;
    return /^(?:hey |ok |okay )?(?:aeli |aylee |ellie )?(?:please )?(?:stop listening(?: to me| now)?|stop listen|stop it|stop|go to sleep|sleep(?: now)?|goodbye|bye|bye bye|that'?s all|thats all|we'?re done|were done|shut down(?: now)?|shut up|so jao|so jao ab|सो जाओ|सुनना बंद करो)(?: now| please)?$/.test(
      clean.replace(/^(?:hey |ok |okay )?(?:aeli |aylee |ellie |ailey )?/, ""),
    );
  }

  setSpeaking(value: boolean, answer = ""): void {
    const wasSpeaking = this.speaking;
    this.speaking = value;
    if (value) {
      this.ignoreUntil = 0;
      this.partial = "";
      this.partialAt = 0;
      this.spokenWords = new Set(this.words(answer));
      this.speakStartedAt = Date.now();
      return;
    }
    this.spokenWords = new Set();
    // Her own voice keeps arriving after the sound stops. Ignore that tail,
    // then start a new session, so no word of her answer becomes a request.
    this.ignoreUntil = Date.now() + 500;
    this.partial = "";
    this.partialAt = 0;
    this.armedUntil = 0;
    this.opts.onInterim("");
    if (wasSpeaking) this.restartRecognition();
  }

  /** Start a fresh recognition session, which drops words already in its buffer. */
  private restartRecognition(): void {
    if (!this.shouldListen || !this.rec) return;
    this.intentionalRestart = true;
    try {
      this.rec.abort();
    } catch {
      /* ignore */
    }
    if (this.restartTimer) window.clearTimeout(this.restartTimer);
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      if (!this.shouldListen) {
        this.setState(false);
        return;
      }
      if (document.visibilityState === "hidden") return;
      this.tryStart();
    }, 400);
  }

  /** After an answer, make sure the microphone really hears again. */
  ensureListening(): void {
    if (!this.shouldListen || !this.rec) return;
    if (this.restartTimer) return;
    this.restartRecognition();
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
        if (Date.now() - this.partialAt < 2000) return;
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
    // The wake word is English unless the owner uses Hindi. A browser set to
    // another language would return words that AELI cannot match, so fall back
    // to English.
    rec.lang = this.locale || this.defaultLocale();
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
      // AELI must not answer her own voice. A short stop order always works.
      // Other words count only when they are not a copy of her answer and the
      // microphone heard real speech, so echo and noise are ignored.
      if (this.speaking) {
        const said = (final.trim() || interim.trim()).trim();
        if (said) {
          if (this.isStopPhrase(said)) {
            this.opts.onStopCommand?.();
          } else if (final.trim() && this.awake && this.isSleepPhrase(final)) {
            // She can also be told to sleep while she is speaking.
            this.setAwake(false);
            this.opts.onSleep?.();
          } else if (final.trim() && this.isInterruption(said)) {
            this.opts.onInterruption?.(final.trim());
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
      // almost at once again and again, wait longer, but never leave the owner
      // with a microphone that quietly stopped working.
      // A session AELI closed herself is not a failure, so it does not count.
      if (this.intentionalRestart) {
        this.intentionalRestart = false;
        this.quickEnds = 0;
      } else {
        const lived = Date.now() - this.lastStartAt;
        this.quickEnds = lived < 600 ? this.quickEnds + 1 : 0;
      }
      if (this.quickEnds === 12) {
        this.opts.onError("Speech recognition keeps closing. AELI keeps trying. Microsoft Edge works best.");
      }
      if (this.quickEnds > 24) this.quickEnds = 1;

      // Keep the indicator steady across a quick restart, so the mic does not
      // blink on and off. The audio meter stream also stays open.
      this.setState(true);
      if (this.restartTimer) window.clearTimeout(this.restartTimer);
      const delay = this.speaking ? 700 : Math.min(3000, 300 + this.quickEnds * 250);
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
    // make AELI answer. Only the wake word brings her back. Tell the owner, so
    // the silence does not look like a fault.
    this.opts.onIgnored?.(text);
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
export function pickVoice(preferredName: string, lang: "en" | "hi" = "en"): SpeechSynthesisVoice | null {
  if (!synthSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }
  const prefix = lang === "hi" ? "hi" : "en";
  const inLanguage = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  if (!inLanguage.length) return null;
  const score = (v: SpeechSynthesisVoice): number => {
    const name = v.name.toLowerCase();
    let s = 0;
    if (/female|aria|jenny|zira|samantha|ava|serena|karen|moira|tessa|sonia|libby|natasha|emma|olivia|amelie|amala|neerja|swara|heera|kalpana|lekha/.test(name)) s += 10;
    if (name.includes("google us english")) s += 6;
    if (name.includes("google uk english female")) s += 8;
    if (/male|david|mark|george|daniel|ryan|guy|alex|fred|tom/.test(name)) s -= 8;
    if (v.lang.toLowerCase().startsWith(prefix)) s += 4;
    if (v.lang.toLowerCase() === (prefix === "hi" ? "hi-in" : "en-in")) s += 2;
    if (v.localService) s += 1;
    return s;
  };
  return [...inLanguage].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export function listVoices(): SpeechSynthesisVoice[] {
  if (!synthSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
}

/** Local system voices for one language. */
export function listLocalVoices(lang: "en" | "hi" = "en"): SpeechSynthesisVoice[] {
  if (!synthSupported()) return [];
  const prefix = lang === "hi" ? "hi" : "en";
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(prefix));
}

export interface SpeakOptions {
  text: string;
  voiceName: string;
  rate: number;
  pitch: number;
  /** 0 to 1. Default 1. */
  volume?: number;
  /** Which system voice language to prefer. Default "en". */
  lang?: "en" | "hi";
  onStart?: () => void;
  onEnd?: () => void;
  /** Called with the character position of each word as it is spoken. */
  onBoundary?: (charIndex: number) => void;
}

/** Speak, replacing anything already being said. */
export function speak(options: SpeakOptions): void {
  if (!synthSupported()) {
    options.onEnd?.();
    return;
  }
  // Chrome fills the voice list late. Wait a moment instead of speaking with
  // the wrong voice, which was the cause of a silent first answer.
  if (window.speechSynthesis.getVoices().length === 0) {
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      window.speechSynthesis.onvoiceschanged = null;
      speakText(options);
    };
    window.speechSynthesis.onvoiceschanged = run;
    window.setTimeout(run, 700);
    return;
  }
  speakText(options);
}

function speakText(options: SpeakOptions): void {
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
  const voice = pickVoice(options.voiceName, options.lang ?? "en");
  if (voice) utterance.voice = voice;
  utterance.rate = Math.min(2, Math.max(0.5, options.rate));
  utterance.pitch = Math.min(2, Math.max(0.5, options.pitch));
  utterance.volume = Math.min(1, Math.max(0, options.volume ?? 1));
  utterance.onstart = () => options.onStart?.();
  utterance.onboundary = (event) => {
    if (event.name === "word" || !event.name) options.onBoundary?.(event.charIndex);
  };
  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => options.onEnd?.();
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (synthSupported()) window.speechSynthesis.cancel();
}

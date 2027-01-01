/**
 * Speech output provider layer.
 *
 * ElevenLabs is used when the server has a key and the owner has not chosen
 * local voices. The server returns one finished answer as audio. If the
 * ElevenLabs request fails, AELI falls back to the computer voices, so a reply
 * is still spoken.
 *
 * Audio is not streamed yet: the whole answer is fetched, then played.
 */
import { getToken } from "./api.ts";
import { pickVoice, speak, stopSpeaking } from "./voice.ts";
import type { Settings, TtsInfo } from "../types.ts";

export type ReplyLang = "en" | "hi" | "hi-en";

let audioEl: HTMLAudioElement | null = null;
let audioUrl: string | null = null;
let controller: AbortController | null = null;
/** Each new answer, stop or fallback makes older callbacks stale. */
let seq = 0;

export function useCloudVoice(tts: TtsInfo | null | undefined, settings: Settings | null | undefined): boolean {
  if (!tts?.configured || !settings) return false;
  return settings.ttsProvider !== "local";
}

function releaseAudio(): void {
  if (audioEl) {
    audioEl.onplaying = null;
    audioEl.onended = null;
    audioEl.onerror = null;
    try {
      audioEl.pause();
      audioEl.removeAttribute("src");
    } catch {
      /* ignore */
    }
    audioEl = null;
  }
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioUrl = null;
  }
}

/** Stop both the cloud audio and the computer voice at once. */
export function stopAllSpeech(): void {
  seq++;
  controller?.abort();
  controller = null;
  releaseAudio();
  stopSpeaking();
}

/** True while any voice is still speaking, cloud audio or computer voice. */
export function speechIsPlaying(): boolean {
  const fromAudio = Boolean(audioEl && !audioEl.paused && !audioEl.ended);
  const fromSynth = typeof window !== "undefined" && Boolean(window.speechSynthesis?.speaking);
  return fromAudio || fromSynth;
}

export interface SpeakRequest {
  text: string;
  lang: ReplyLang;
  settings: Settings;
  tts: TtsInfo | null;
  onStart?: () => void;
  onEnd?: () => void;
  onBoundary?: (charIndex: number) => void;
}

/** Speak one answer, replacing anything already being said. */
export async function speakAnswer(req: SpeakRequest): Promise<void> {
  const my = ++seq;
  controller?.abort();
  controller = null;
  releaseAudio();
  stopSpeaking();

  const { text, lang, settings, tts } = req;
  if (!text.trim()) {
    req.onEnd?.();
    return;
  }

  if (useCloudVoice(tts, settings)) {
    try {
      const requestController = new AbortController();
      controller = requestController;
      const token = getToken();
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ text, lang }),
        signal: requestController.signal,
      });
      if (my !== seq) return;
      if (!res.ok) throw new Error(`Speech service returned ${res.status}.`);
      const blob = await res.blob();
      if (my !== seq) return;
      const url = URL.createObjectURL(blob);
      audioUrl = url;
      const audio = new Audio(url);
      audioEl = audio;
      audio.volume = Math.min(1, Math.max(0, settings.voiceVolume ?? 1));
      audio.onplaying = () => {
        if (my === seq) req.onStart?.();
      };
      audio.onended = () => {
        if (my !== seq) return;
        releaseAudio();
        req.onEnd?.();
      };
      audio.onerror = () => {
        if (my !== seq) return;
        releaseAudio();
        req.onEnd?.();
      };
      await audio.play();
      return;
    } catch (err) {
      if (my !== seq || (err as Error).name === "AbortError") return;
      // Graceful fallback: use the computer voices.
      controller = null;
      releaseAudio();
    }
  }

  const voiceLang: "en" | "hi" = lang === "hi" ? "hi" : "en";
  const preferred = voiceLang === "hi" ? settings.hindiVoiceName || "" : settings.voiceName || "";
  const voice = pickVoice(preferred, voiceLang)?.name || "";
  speak({
    text,
    voiceName: voice || preferred,
    rate: settings.voiceRate,
    pitch: settings.voicePitch,
    volume: settings.voiceVolume ?? 1,
    lang: voiceLang,
    onStart: () => {
      if (my === seq) req.onStart?.();
    },
    onEnd: () => {
      if (my === seq) req.onEnd?.();
    },
    onBoundary: (charIndex) => {
      if (my === seq) req.onBoundary?.(charIndex);
    },
  });
}

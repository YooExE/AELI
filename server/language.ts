import type { Settings } from "./settings.ts";

/** How AELI answers this turn: English, Hindi (Devanagari), or Hinglish (Hindi in Latin script). */
export type ReplyLang = "en" | "hi" | "hi-en";

/** Spoken form of a reply language: which ElevenLabs voice and local voice to use. */
export type VoiceLang = "en" | "hi";

const DEVANAGARI = /[\u0900-\u097F]/;

/**
 * Common Hindi words that people write in Latin script ("Hinglish").
 * Only distinctive words are listed, so ordinary English is not mistaken
 * for Hinglish. Words like "do", "me", "to" and "par" are left out.
 */
const HINGLISH_WORDS = new Set([
  "aaj", "abhi", "acha", "accha", "achha", "agar", "aisa", "aise", "aur", "bata", "batao", "bhej", "bhai",
  "bol", "bola", "bolo", "chahiye", "chalao", "chal", "chalu", "dikhao", "dheere", "dedo", "dena", "hain",
  "hoga", "hogi", "jaldi", "jawab", "jawaab", "jao", "kaam", "kaisa", "kaise", "kahan", "karo", "karna",
  "karke", "kijiye", "khol", "kholo", "kitna", "kitne", "kya", "kyu", "kyun", "kyon", "likho", "matlab",
  "mein", "mera", "meri", "mere", "mujhe", "mujhko", "nahi", "nahin", "phele", "pehle", "ruko", "sake",
  "samajh", "samjhao", "sirf", "tez", "thik", "theek", "thoda", "wala", "wali", "yaar", "zara", "haan",
  "bas", "kal", "ab", "kuch", "batana", "dijiye", "kro", "kro",
]);

/** Detect the language of the owner's message. */
export function detectUserLanguage(text: string): ReplyLang {
  const value = (text ?? "").trim();
  if (!value) return "en";
  if (DEVANAGARI.test(value)) return "hi";
  const tokens = value
    .toLowerCase()
    .replace(/[^a-z\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const hits = tokens.filter((word) => HINGLISH_WORDS.has(word)).length;
  if (hits >= 1 && tokens.length > 1) return "hi-en";
  return "en";
}

/** The language AELI must answer in, from the setting and the owner's message. */
export function replyLanguage(settings: Settings, userText = ""): ReplyLang {
  switch (settings.languageMode) {
    case "hindi":
      return "hi";
    case "hinglish":
      return "hi-en";
    case "auto":
      return detectUserLanguage(userText);
    case "english":
    default:
      return "en";
  }
}

/** Which voice speaks this reply. Hinglish uses the English (Indian) voice. */
export function voiceLanguage(lang: ReplyLang): VoiceLang {
  return lang === "hi" ? "hi" : "en";
}

/** Instruction for the system prompt. */
export function languageRule(settings: Settings, userText = ""): string {
  if (settings.languageMode === "english") {
    return "Reply language: English. Always answer in English, even if the owner mixes in another language.";
  }
  if (settings.languageMode === "hindi") {
    return "Reply language: Hindi. Always answer in Hindi using Devanagari script. Keep app names and technical terms that are common in English as they are. Do not reply in English.";
  }
  if (settings.languageMode === "hinglish") {
    return "Reply language: Hinglish. Answer in natural Hinglish, the way Indian speakers talk: Hindi words written in Latin script mixed with English. Do not use Devanagari script.";
  }
  const detected = detectUserLanguage(userText);
  if (detected === "hi") {
    return "Reply language: match the owner. The owner's message is in Hindi (Devanagari), so answer in Hindi with Devanagari script.";
  }
  if (detected === "hi-en") {
    return "Reply language: match the owner. The owner's message is Hinglish (Hindi in Latin script), so answer in natural Hinglish with Latin script.";
  }
  return "Reply language: match the owner. The owner's message is in English, so answer in English. If they switch language later, switch with them.";
}

/** BCP-47 locale for the browser speech recogniser. */
export function recognitionLocale(lang: ReplyLang): string {
  return lang === "hi" ? "hi-IN" : "en-IN";
}

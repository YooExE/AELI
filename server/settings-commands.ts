/**
 * Deterministic settings commands spoken by the owner.
 *
 * Common phrases ("switch to Hindi", "speak slower", "turn captions off",
 * "hindi mein baat karo") change the same settings store as the Settings
 * panel. They run before the language model, so they work with no model
 * connected and do not depend on the model choosing the right tool.
 *
 * Anything else goes to the language model, which uses the change_setting
 * tool. The model can never write a setting outside the registry.
 */
import { changeSetting } from "./settings-registry.ts";
import { getSettings, type LanguageMode } from "./settings.ts";
import { replyLanguage, type ReplyLang } from "./language.ts";

export interface SettingsCommandResult {
  ok: boolean;
  tool: "change_setting";
  /** Short note for the interface (English). */
  summary: string;
  /** The spoken answer in the reply language. */
  reply: string;
  lang: ReplyLang;
}

const LANG_WORDS: Record<string, LanguageMode> = {
  english: "english",
  "english only": "english",
  hindi: "hindi",
  "hindi only": "hindi",
  hinglish: "hinglish",
  auto: "auto",
  automatic: "auto",
};

const LANG_REPLIES: Record<LanguageMode, { lang: ReplyLang; text: string }> = {
  english: { lang: "en", text: "Okay. I will speak in English from now on." },
  hindi: { lang: "hi", text: "ठीक है। अब मैं हिंदी में बात करूँगी।" },
  hinglish: { lang: "hi-en", text: "Theek hai, ab main Hinglish mein baat karungi." },
  auto: { lang: "en", text: "Okay. I will match your language from now on." },
};

function say(lang: ReplyLang, en: string, hi: string, hinglish: string): string {
  if (lang === "hi") return hi;
  if (lang === "hi-en") return hinglish;
  return en;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.!?,;:"']+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(?:please |hey aeli |aeli )/, "")
    .replace(/ please$/, "")
    .trim();
}

/** English/Hinglish/Devanagari language switch phrases. Returns the target mode, or null. */
function parseLanguage(text: string): LanguageMode | null {
  // Devanagari requests.
  if (/[\u0900-\u097F]/.test(text)) {
    if (/(?:अब से |aage se )?हिंदी (?:में|मे)/.test(text) && /(बात|बोल|जवाब|बातें|करो|कर दो|शुरू)/.test(text)) return "hindi";
    if (/(?:अब से |aage se )?(?:अंग्रेजी|इंग्लिश|इंग्रजी|english) (?:में|मे)/.test(text)) return "english";
    if (/hinglish (?:में|मे)/.test(text)) return "hinglish";
  }
  const T = "(english only|hindi only|english|hindi|hinglish|automatic|auto)";
  const verbs =
    "(?:baat karo|baat kro|bolo|bol|bola|jawaab do|jawab do|jawaab dena|reply do|reply karo|likho|continue karo|continue kro|shuru karo|samjhao)";
  const patterns: RegExp[] = [
    // "hindi mein baat karo", "ab se english mein bolo", "sirf hindi mein bolo"
    new RegExp(`^(?:ab |ab se |aage se |from now on )?(?:sirf |only )?${T} (?:mein|me) ${verbs}$`),
    // "from now on reply in hindi", "talk in english", "reply in hinglish"
    new RegExp(`^(?:from now on |ab se )?(?:speak|talk|reply|answer|respond|continue|write)(?: to me| with me)? in ${T}(?: from now on)?$`),
    // "speak hindi", "reply hinglish"
    new RegExp(`^(?:speak|talk|reply|answer|respond) ${T}$`),
    // "switch to hindi", "change language to english", "set language to auto"
    new RegExp(`^(?:switch|change|set)(?: the| my)?(?: language| default language)?(?: to)? ${T}(?: language| by default| as default)?$`),
    // "use english by default", "set hindi as default"
    new RegExp(`^(?:use|set) ${T}(?: by default| as default| as the default)?$`),
    // "switch hinglish", "change to hindi"
    new RegExp(`^(?:switch|change)(?: the language)?(?: to)? ${T}$`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const mode = LANG_WORDS[match[1] ?? ""];
    if (mode) return mode;
  }
  return null;
}

interface Match {
  ids: string[];
  values: unknown[];
  en: string;
  hi: string;
  hinglish: string;
}

/** Returns a command and its confirmations, or null when the text is not a settings command. */
function parseOther(text: string): Match | null {
  const clampRate = (delta: number): { value: number } => {
    const current = Number(getSettings().voiceRate) || 1;
    const next = Math.round(Math.min(1.8, Math.max(0.6, current + delta)) * 100) / 100;
    return { value: next };
  };

  // Speaking speed.
  if (
    /^(?:speak|talk)(?: a little| a bit| a bit more| little| slightly)? (?:slower|more slowly)$/.test(text) ||
    /^(?:slow down)(?: a bit| a little| slightly)?$/.test(text) ||
    /^(?:thoda |zara |thora )?(?:dheere|dhire|dhime) (?:bolo|baat karo|baat kro|kro|karo|banao)$/.test(text) ||
    /^(?:make|turn) (?:your )?(?:voice|speech) (?:a little |a bit )?(?:slower|more slowly|slow)$/.test(text)
  ) {
    const { value } = clampRate(-0.1);
    return {
      ids: ["voiceRate"],
      values: [value],
      en: `Okay, a little slower. Speed is ${value.toFixed(2)}.`,
      hi: "ठीक है, थोड़ा धीमा।",
      hinglish: "Theek hai, thoda dheere.",
    };
  }
  if (
    /^(?:speak|talk)(?: a little| a bit| a bit more| little| slightly)? (?:faster|more quickly)$/.test(text) ||
    /^(?:speed up)(?: a bit| a little| slightly)?$/.test(text) ||
    /^(?:thoda |zara |thora )?(?:tez|teez|jaldi) (?:bolo|baat karo|baat kro|kro|karo|banao)$/.test(text) ||
    /^(?:make|turn) (?:your )?(?:voice|speech) (?:a little |a bit )?(?:faster|quicker|fast)$/.test(text)
  ) {
    const { value } = clampRate(0.1);
    return {
      ids: ["voiceRate"],
      values: [value],
      en: `Okay, a little faster. Speed is ${value.toFixed(2)}.`,
      hi: "ठीक है, थोड़ा तेज़।",
      hinglish: "Theek hai, thoda tez.",
    };
  }
  if (
    /^(?:speak|talk) (?:at )?(?:normal|default) speed$/.test(text) ||
    /^(?:normal|default) speed$/.test(text) ||
    /^speak normally$/.test(text)
  ) {
    return {
      ids: ["voiceRate"],
      values: [1],
      en: "Okay, back to normal speed.",
      hi: "ठीक है, सामान्य गति पर।",
      hinglish: "Theek hai, normal speed par.",
    };
  }

  // Captions.
  if (
    /^(?:turn|switch|put) (?:the )?(?:voice )?captions on$/.test(text) ||
    /^(?:turn|switch|put) (?:back )?on (?:the )?(?:voice )?captions$/.test(text) ||
    /^(?:show|enable|display) (?:the )?(?:voice )?captions$/.test(text) ||
    /^captions on$/.test(text) ||
    /^captions (?:chalu|on) (?:karo|kro|kar do)$/.test(text) ||
    /^कैप्शन (?:चालू|ऑन) (?:करो|कर दो)$/.test(text)
  ) {
    return {
      ids: ["voiceCaptions"],
      values: [true],
      en: "Captions are on.",
      hi: "कैप्शन चालू कर दिए।",
      hinglish: "Captions on kar diye.",
    };
  }
  if (
    /^(?:turn|switch|put|take) (?:the )?(?:voice )?captions off$/.test(text) ||
    /^(?:turn|switch|put) off (?:the )?(?:voice )?captions$/.test(text) ||
    /^(?:hide|disable|remove) (?:the )?(?:voice )?captions$/.test(text) ||
    /^captions off$/.test(text) ||
    /^captions (?:band|off) (?:karo|kro|kar do)$/.test(text) ||
    /^कैप्शन (?:बंद|ऑफ) (?:करो|कर दो)$/.test(text)
  ) {
    return {
      ids: ["voiceCaptions"],
      values: [false],
      en: "Captions are off.",
      hi: "कैप्शन बंद कर दिए।",
      hinglish: "Captions off kar diye.",
    };
  }

  // Voice loudness.
  const volumeSet = text.match(/^(?:set )?(?:your )?voice volume (?:to )?(\d{1,3})(?: ?(?:percent|%))?$/);
  if (volumeSet) {
    const value = Math.min(1, Math.max(0, Number(volumeSet[1]) / 100));
    const pct = Math.round(value * 100);
    return {
      ids: ["voiceVolume"],
      values: [value],
      en: `Voice volume is ${pct} percent.`,
      hi: `आवाज़ की मात्रा ${pct} प्रतिशत कर दी।`,
      hinglish: `Voice volume ${pct} percent kar diya.`,
    };
  }
  if (
    /^(?:make )?(?:your )?voice (?:a little |a bit )?(?:quieter|softer|lower)$/.test(text) ||
    /^(?:lower|turn down|reduce) (?:your )?voice$/.test(text) ||
    /^quieter$/.test(text) ||
    /^(?:thoda |zara )?(?:dheemi|dhimi|kam) (?:awaaz|aawaz) (?:karo|kro|kar do)$/.test(text)
  ) {
    const current = Number(getSettings().voiceVolume) || 1;
    const value = Math.round(Math.max(0, current - 0.15) * 100) / 100;
    return {
      ids: ["voiceVolume"],
      values: [value],
      en: `Okay, softer. Voice volume is ${Math.round(value * 100)} percent.`,
      hi: "ठीक है, आवाज़ धीमी कर दी।",
      hinglish: "Theek hai, awaaz dheemi kar di.",
    };
  }
  if (
    /^(?:make )?(?:your )?voice (?:a little |a bit )?(?:louder|higher)$/.test(text) ||
    /^(?:raise|turn up|increase) (?:your )?voice$/.test(text) ||
    /^louder$/.test(text) ||
    /^(?:thoda |zara )?(?:tez|zyada) (?:awaaz|aawaz) (?:karo|kro|kar do)$/.test(text)
  ) {
    const current = Number(getSettings().voiceVolume) || 1;
    const value = Math.round(Math.min(1, current + 0.15) * 100) / 100;
    return {
      ids: ["voiceVolume"],
      values: [value],
      en: `Okay, louder. Voice volume is ${Math.round(value * 100)} percent.`,
      hi: "ठीक है, आवाज़ तेज़ कर दी।",
      hinglish: "Theek hai, awaaz tez kar di.",
    };
  }

  // Wake word / voice activation.
  if (
    /^(?:turn|switch|put) (?:the )?(?:voice activation|wake word)(?: mode)? (?:back )?on$/.test(text) ||
    /^(?:turn|switch|put) (?:back )?on (?:the )?(?:voice activation|wake word)(?: mode)?$/.test(text) ||
    /^(?:enable|use) (?:the )?(?:voice activation|wake word)$/.test(text) ||
    /^wake word on$/.test(text) ||
    /^(?:voice activation|wake word) (?:chalu|on) (?:karo|kro|kar do)$/.test(text)
  ) {
    return {
      ids: ["voiceActivation"],
      values: [true],
      en: "Voice activation is on. Say the wake word, then your request.",
      hi: "वॉइस एक्टिवेशन चालू है। पहले वेक वर्ड बोलिए, फिर अपनी बात।",
      hinglish: "Voice activation on hai. Pehle wake word boliye, phir apni baat.",
    };
  }
  if (
    /^(?:turn|switch|put) (?:the )?(?:voice activation|wake word)(?: mode)? off$/.test(text) ||
    /^(?:turn|switch|put) off (?:the )?(?:voice activation|wake word)(?: mode)?$/.test(text) ||
    /^(?:disable) (?:the )?(?:voice activation|wake word)$/.test(text) ||
    /^stop waiting for (?:the )?wake word$/.test(text) ||
    /^always listen(?:ing)?$/.test(text) ||
    /^wake word off$/.test(text) ||
    /^(?:voice activation|wake word) (?:band|off) (?:karo|kro|kar do)$/.test(text)
  ) {
    return {
      ids: ["voiceActivation"],
      values: [false],
      en: "Voice activation is off. AELI listens without waiting for the wake word.",
      hi: "वॉइस एक्टिवेशन बंद कर दिया। अब बिना वेक वर्ड के सुनूँगी।",
      hinglish: "Voice activation off kar diya. Ab bina wake word ke sunungi.",
    };
  }

  // Screen awareness off only. Turning it ON needs the owner's explicit yes, so
  // it goes through the change_setting tool with confirmation.
  if (
    /^(?:turn|switch|put) off (?:the )?screen awareness$/.test(text) ||
    /^screen awareness off$/.test(text) ||
    /^disable screen awareness$/.test(text) ||
    /^screen awareness (?:band|off) (?:karo|kro|kar do)$/.test(text)
  ) {
    return {
      ids: ["screenAwareness"],
      values: [false],
      en: "Screen awareness is off. Any screen context is dropped.",
      hi: "स्क्रीन अवेयरनेस बंद कर दी।",
      hinglish: "Screen awareness off kar di.",
    };
  }

  // Voice provider.
  if (/^(?:use|switch to) (?:elevenlabs|eleven labs)(?: voices?| for voice)?$/.test(text)) {
    return {
      ids: ["ttsProvider"],
      values: ["elevenlabs"],
      en: "Voice provider set to ElevenLabs.",
      hi: "वॉइस प्रोवाइडर ElevenLabs पर सेट किया।",
      hinglish: "Voice provider ElevenLabs par set kiya.",
    };
  }
  if (/^(?:use|switch to) (?:local|system|computer) voices?$/.test(text)) {
    return {
      ids: ["ttsProvider"],
      values: ["local"],
      en: "Voice provider set to the local computer voices.",
      hi: "अब कंप्यूटर की लोकल आवाज़ें इस्तेमाल होंगी।",
      hinglish: "Ab computer ki local voices use hongi.",
    };
  }

  return null;
}

/**
 * Try to run the text as a settings command. Returns null when the text is not
 * a settings command, so the normal chat turn can handle it.
 */
export async function runSettingsCommand(text: string): Promise<SettingsCommandResult | null> {
  const clean = normalize(text);
  if (!clean) return null;

  const target = parseLanguage(clean);
  if (target) {
    const result = await changeSetting({ setting: "languageMode", value: target }, { skipConfirm: true });
    const reply = LANG_REPLIES[target];
    if (!result.ok) {
      return { ok: false, tool: "change_setting", summary: result.summary, reply: result.summary, lang: replyLanguage(getSettings(), text) };
    }
    return { ok: true, tool: "change_setting", summary: result.summary, reply: reply.text, lang: reply.lang };
  }

  const other = parseOther(clean);
  if (!other) return null;
  const lang = replyLanguage(getSettings(), text);
  let ok = true;
  let summary = "";
  for (let i = 0; i < other.ids.length; i++) {
    const result = await changeSetting({ setting: other.ids[i], value: other.values[i] }, { skipConfirm: true });
    summary = result.summary;
    if (!result.ok) {
      ok = false;
      // The reply must say why it failed. The summary is English and clear.
      return { ok: false, tool: "change_setting", summary, reply: result.summary, lang };
    }
  }
  return { ok, tool: "change_setting", summary, reply: say(lang, other.en, other.hi, other.hinglish), lang };
}

import { useEffect, useState } from "react";
import Panel from "../components/Panel.tsx";
import { listLocalVoices, synthSupported } from "../lib/voice.ts";
import { speakAnswer, stopAllSpeech, type ReplyLang } from "../lib/tts.ts";
import { api, patch, post } from "../lib/api.ts";
import { micCapture, type CaptureInfo } from "../lib/audio.ts";
import type { ElevenVoice, Provider, Settings, TtsInfo } from "../types.ts";

interface Props {
  settings: Settings;
  provider: Provider;
  tts: TtsInfo;
  desktopOnline: boolean;
  pipSupported: boolean;
  /** Section id to scroll to when a voice command opened this panel. */
  focusSection?: string | null;
  poppedOut: boolean;
  onPopOut: () => void;
  onClearScreen: () => void;
  onClose: () => void;
  onChanged: () => void;
  onSignOut: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function SettingsPanel({
  settings,
  provider,
  tts,
  desktopOnline,
  pipSupported,
  focusSection,
  poppedOut,
  onPopOut,
  onClearScreen,
  onClose,
  onChanged,
  onSignOut,
  toast,
}: Props) {
  const [enVoices, setEnVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [hiVoices, setHiVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [elevenVoices, setElevenVoices] = useState<ElevenVoice[]>([]);
  const [voiceError, setVoiceError] = useState("");
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<CaptureInfo>(micCapture.captureInfo);

  useEffect(() => {
    const timer = window.setInterval(() => setCapture(micCapture.captureInfo), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const load = () => {
      setEnVoices(listLocalVoices("en"));
      setHiVoices(listLocalVoices("hi"));
    };
    load();
    if (synthSupported()) window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => {
      if (synthSupported()) window.speechSynthesis.removeEventListener("voiceschanged", load);
    };
  }, []);

  // Real voices from the owner's ElevenLabs account, when a key is set.
  useEffect(() => {
    if (!tts.configured) return;
    let alive = true;
    api<{ voices: ElevenVoice[] }>("/api/tts/voices")
      .then((res) => {
        if (alive) setElevenVoices(res.voices ?? []);
      })
      .catch((err) => {
        if (alive) setVoiceError((err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [tts.configured]);

  useEffect(() => {
    if (!focusSection) return;
    const timer = window.setTimeout(() => {
      document.getElementById(focusSection)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusSection]);

  const update = async (data: Partial<Settings>) => {
    setBusy(true);
    try {
      await patch("/api/settings", data);
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const test = () => {
    const lang: ReplyLang = settings.languageMode === "hindi" ? "hi" : settings.languageMode === "hinglish" ? "hi-en" : "en";
    const text =
      lang === "hi"
        ? "एली ऑनलाइन है। आवाज़ की जाँच पूरी हुई।"
        : lang === "hi-en"
          ? "AELI online hai. Voice check complete."
          : "AELI online. Voice check complete.";
    void speakAnswer({ text, lang, settings, tts });
  };

  const resetVoice = () =>
    update({
      languageMode: "english",
      englishVoice: "",
      hindiVoice: "",
      ttsProvider: "auto",
      voiceName: "",
      hindiVoiceName: "",
      voiceRate: 1,
      voicePitch: 1.02,
      voiceVolume: 1,
      voiceStability: 0.5,
      voiceSimilarity: 0.75,
      voiceCaptions: false,
    });

  const exportData = async () => {
    const res = await fetch("/api/export", { headers: { Authorization: `Bearer ${localStorage.getItem("aeli.token") ?? ""}` } });
    if (!res.ok) return toast("Export failed.", "error");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aeli-export.json";
    a.click();
    URL.revokeObjectURL(url);
    toast("Exported your data.", "ok");
  };

  const clear = async (target: string, label: string) => {
    if (!confirm(`Delete ${label}? This cannot be undone.`)) return;
    await post("/api/data/clear", { target });
    onChanged();
    toast("Deleted.", "ok");
  };

  return (
    <Panel title="Settings" onClose={onClose}>
      <div className="section">
        <span className="section-title">Reasoning</span>
        <div className="field">
          <label>Response style</label>
          <select value={settings.responseStyle} onChange={(e) => update({ responseStyle: e.target.value as Settings["responseStyle"] })}>
            <option value="brief">Brief — short answers</option>
            <option value="conversational">Conversational — natural speech</option>
            <option value="detailed">Detailed — full analysis</option>
          </select>
          <span className="hint">
            Detailed mode adds a real analysis pass for complex questions. Simple requests stay fast.
          </span>
        </div>
        <div className="field">
          <label>Address me as</label>
          <input
            defaultValue={settings.addressAs}
            placeholder="Optional name"
            onBlur={(e) => e.target.value !== settings.addressAs && update({ addressAs: e.target.value })}
          />
        </div>
        <div className={`banner ${provider.configured ? "info" : ""}`}>
          Model: {provider.configured ? `${provider.provider} / ${provider.model} (${provider.baseUrl})` : "not connected"}.{" "}
          {provider.configured
            ? "Reasoning, tool choice and memory extraction are active."
            : "Add AELI_LLM_PROVIDER, AELI_LLM_API_KEY and AELI_LLM_MODEL to .env, then restart the server. AELI will not pretend to reason without a model."}
        </div>
      </div>

      <div className="section" id="language-voice">
        <span className="section-title">Language &amp; Voice</span>
        <div className="field">
          <label>Conversation language</label>
          <select
            value={settings.languageMode}
            onChange={(e) => update({ languageMode: e.target.value as Settings["languageMode"] })}
          >
            <option value="english">English only</option>
            <option value="hindi">Hindi only</option>
            <option value="auto">Automatic — match my language</option>
            <option value="hinglish">Hinglish-friendly</option>
          </select>
          <span className="hint">
            You can change this by voice too: “switch to Hindi”, “English mein baat karo”, “reply in Hinglish”, “use English by
            default”. In Automatic mode AELI answers in the language of your last sentence. Hindi uses Devanagari script; Hinglish
            uses Latin script.
          </span>
        </div>

        <div className={`banner ${tts.configured ? "info" : ""}`}>
          {tts.configured
            ? `ElevenLabs voice is ready (model ${tts.model}). The key stays on the server and is never sent to the browser.`
            : "ElevenLabs is not set up. Add ELEVENLABS_API_KEY to .env and restart AELI. Until then AELI uses your computer voices."}
        </div>

        {tts.configured && (
          <>
            <div className="field">
              <label>Voice provider</label>
              <select
                value={settings.ttsProvider}
                onChange={(e) => update({ ttsProvider: e.target.value as Settings["ttsProvider"] })}
              >
                <option value="auto">Automatic — ElevenLabs, with computer voices as fallback</option>
                <option value="elevenlabs">ElevenLabs</option>
                <option value="local">Computer voices only</option>
              </select>
            </div>
            <div className="row">
              <div className="field" style={{ flex: 1 }}>
                <label>English voice (ElevenLabs)</label>
                <select value={settings.englishVoice} onChange={(e) => update({ englishVoice: e.target.value })}>
                  <option value="">Automatic — best English voice in the account</option>
                  {elevenVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                      {v.labels.accent ? ` — ${v.labels.accent}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Hindi voice (ElevenLabs)</label>
                <select value={settings.hindiVoice} onChange={(e) => update({ hindiVoice: e.target.value })}>
                  <option value="">Automatic — best Hindi voice in the account</option>
                  {elevenVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                      {v.labels.accent ? ` — ${v.labels.accent}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {voiceError && <span className="hint">Could not load the ElevenLabs voices: {voiceError}</span>}
            {!voiceError &&
              elevenVoices.length > 0 &&
              !elevenVoices.some(
                (v) => v.languages.includes("hi") || (v.labels.language ?? "").toLowerCase().includes("hindi"),
              ) && (
                <span className="hint">
                  No voice in this account lists Hindi. AELI still sends Hindi text to the multilingual model, and the chosen voice
                  reads it.
                </span>
              )}
            <div className="row">
              <div className="field" style={{ flex: 1 }}>
                <label>Stability {Math.round(settings.voiceStability * 100)}%</label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.voiceStability}
                  onChange={(e) => update({ voiceStability: Number(e.target.value) })}
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Similarity {Math.round(settings.voiceSimilarity * 100)}%</label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.voiceSimilarity}
                  onChange={(e) => update({ voiceSimilarity: Number(e.target.value) })}
                />
              </div>
            </div>
          </>
        )}

        <div className="field">
          <label>Local English voice (computer)</label>
          <select value={settings.voiceName} onChange={(e) => update({ voiceName: e.target.value })}>
            <option value="">Automatic — best soft voice</option>
            {enVoices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          <span className="hint">Used when ElevenLabs is off, or as the fallback when it cannot be reached.</span>
        </div>
        <div className="field">
          <label>Local Hindi voice (computer)</label>
          <select value={settings.hindiVoiceName} onChange={(e) => update({ hindiVoiceName: e.target.value })}>
            <option value="">Automatic — best Hindi voice</option>
            {hiVoices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          <span className="hint">
            {hiVoices.length
              ? "Used for Hindi replies when ElevenLabs is off."
              : "This computer reports no Hindi system voice. Hindi replies need ElevenLabs, or add a Hindi speech voice in Windows settings."}
          </span>
        </div>
        <div className="field">
          <label>Voice volume {Math.round(settings.voiceVolume * 100)}%</label>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.voiceVolume}
            onChange={(e) => update({ voiceVolume: Number(e.target.value) })}
          />
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn" onClick={() => void resetVoice()} disabled={busy}>
            Reset language and voice
          </button>
        </div>
        <span className="hint">
          Voice commands: “speak slower”, “make your voice quieter”, “turn captions off”, “turn off the wake word”.
        </span>
      </div>

      <div className="section">
        <span className="section-title">Voice output</span>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label>Speed {settings.voiceRate.toFixed(2)}×</label>
            <input
              type="range"
              min={0.6}
              max={1.8}
              step={0.05}
              value={settings.voiceRate}
              onChange={(e) => update({ voiceRate: Number(e.target.value) })}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Pitch {settings.voicePitch.toFixed(2)}</label>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.02}
              value={settings.voicePitch}
              onChange={(e) => update({ voicePitch: Number(e.target.value) })}
            />
          </div>
        </div>
        <div className="row">
          <button className="btn" onClick={test}>
            Test voice
          </button>
          <button className="btn" onClick={stopAllSpeech}>
            Stop speaking
          </button>
        </div>
      </div>

      <div className="section">
        <span className="section-title">Listening</span>
        <div className="field">
          <label>Wake word</label>
          <input defaultValue={settings.wakeWord} onBlur={(e) => e.target.value !== settings.wakeWord && update({ wakeWord: e.target.value })} />
          <span className="hint">
            Say this phrase, then your request, for example "hey aeli what is my battery". You can also say the name alone
            first: "AELI, what is my battery". AELI accepts "Ailey", "ay-lee" and "Ellie" too, with or without commas.
            Recognition runs in your browser, so the phrase is matched on this device.
          </span>
        </div>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.voiceActivation}
            onChange={(e) => update({ voiceActivation: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Voice activation: wait for the wake word, then listen until I say sleep
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.continuousMode}
            onChange={(e) => update({ continuousMode: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Keep the conversation open after each reply
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.autospeak}
            onChange={(e) => update({ autospeak: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Speak replies aloud
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.voiceCaptions}
            onChange={(e) => update({ voiceCaptions: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Voice captions: show what AELI says as small text at the bottom
        </label>
        <span className="hint">
          Captions follow the spoken answer, one line at a time, and fade out when she stops. They need “Speak replies
          aloud”. The conversation history keeps the full text.
        </span>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.voiceInterruption}
            onChange={(e) => update({ voiceInterruption: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Voice interruption: speak over a reply, or say “stop”, to stop it
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.autoListening}
            onChange={(e) => update({ autoListening: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Automatic listening: turn the mic back on after each reply
        </label>
        <span className="hint">
          Microphone: {capture.opened ? "on" : "closed"} · Echo cancellation: {capture.echoCancellation ? "active" : "off"} ·
          Noise suppression: {capture.noiseSuppression ? "active" : "off"}. {capture.reason}
        </span>
        <span className="hint">
          The Stop button and the Escape key always stop the voice. While AELI speaks, her own voice is ignored, so she cannot
          answer herself. A short order such as “stop”, “wait” or “be quiet” stops her, and so do clear new words that are not
          part of her answer.
        </span>
      </div>

      <div className="section">
        <span className="section-title">Desktop &amp; Screen Awareness</span>
        <div className={`banner ${settings.screenAwareness ? "info" : ""}`}>
          Screen awareness is {settings.screenAwareness ? "on" : "off (default)"}. AELI looks at the screen only when you press
          Screen, use the companion window, or say “AELI, look at my screen”. One screenshot is taken, read, and not stored. There
          is no continuous recording.
        </div>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.screenAwareness}
            onChange={(e) => update({ screenAwareness: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Screen awareness: allow one screenshot when I ask (off by default)
        </label>
        <div className="field">
          <label>Capture mode</label>
          <select
            value={settings.screenCaptureMode}
            onChange={(e) => update({ screenCaptureMode: e.target.value as Settings["screenCaptureMode"] })}
          >
            <option value="full">Full screen</option>
            <option value="window">Application window</option>
            <option value="region">Selected region</option>
          </select>
          <span className="hint">
            In Edge and Chrome the browser asks what to share. “Selected region” then shows the snapshot so you can drag a
            rectangle. The Windows companion shortcut captures the whole screen.
          </span>
        </div>
        <div className="field">
          <label>Vision provider</label>
          <select
            value={settings.visionProvider}
            onChange={(e) => update({ visionProvider: e.target.value as Settings["visionProvider"] })}
          >
            <option value="auto">Auto — use what .env provides</option>
            <option value="groq">Groq (qwen/qwen3.8-27b)</option>
            <option value="openai">OpenAI (gpt-4o-mini, needs a key)</option>
            <option value="openrouter">OpenRouter (set AELI_VISION_MODEL)</option>
            <option value="custom">Custom OpenAI-compatible endpoint</option>
            <option value="off">Off — OCR text only</option>
          </select>
          <span className="hint">
            OCR uses the built-in Windows text reader. The vision model describes the picture. Keys stay on the server and are
            never sent to the browser. To use another provider, set AELI_VISION_PROVIDER, AELI_VISION_BASE_URL,
            AELI_VISION_MODEL and AELI_VISION_API_KEY in .env.
          </span>
        </div>
        <div className="field">
          <label>Screen context expires after</label>
          <select
            value={settings.screenContextMinutes}
            onChange={(e) => update({ screenContextMinutes: Number(e.target.value) })}
          >
            {[1, 3, 5, 10, 30].map((m) => (
              <option key={m} value={m}>
                {m} minute{m === 1 ? "" : "s"}
              </option>
            ))}
          </select>
          <span className="hint">
            Follow-up questions can use the last screenshot while it is fresh. After this time it is dropped and never treated
            as current. Turning screen awareness off or pressing Clear drops it at once.
          </span>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn" onClick={onClearScreen}>
            Clear screen context
          </button>
          <button className="btn" onClick={onPopOut} disabled={!pipSupported} title={pipSupported ? "Open a small floating AELI window" : "Needs Microsoft Edge or Chrome"}>
            {poppedOut ? "Pop-out is open" : "Pop Out AELI"}
          </button>
        </div>
        <span className="hint">
          {pipSupported
            ? "Pop Out AELI opens a small always-on-top window with the same orb, microphone, Stop, screen control and captions. It shares this conversation and voice session."
            : "Pop Out AELI needs the Document Picture-in-Picture API. Use Microsoft Edge or Chrome. The rest of AELI works here."}
        </span>

        <span className="section-title" style={{ marginTop: 10 }}>Windows companion</span>
        <span className="hint" style={{ marginTop: 0 }}>
          {desktopOnline
            ? "The Windows companion is online. Changes here are sent to it at once."
            : "The Windows companion is offline. Start Start Laptop Companion.cmd, then changes here reach it."}
        </span>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.desktopFloating}
            onChange={(e) => update({ desktopFloating: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Show the AELI floating window on the laptop (off by default)
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.desktopAlwaysOnTop}
            onChange={(e) => update({ desktopAlwaysOnTop: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Keep the floating window above other windows
        </label>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label>Show / hide shortcut</label>
            <input
              defaultValue={settings.shortcutToggle}
              onBlur={(e) => e.target.value.trim() !== settings.shortcutToggle && update({ shortcutToggle: e.target.value.trim() })}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Activate listening shortcut</label>
            <input
              defaultValue={settings.shortcutListen}
              onBlur={(e) => e.target.value.trim() !== settings.shortcutListen && update({ shortcutListen: e.target.value.trim() })}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Capture screen shortcut</label>
            <input
              defaultValue={settings.shortcutCapture}
              onBlur={(e) => e.target.value.trim() !== settings.shortcutCapture && update({ shortcutCapture: e.target.value.trim() })}
            />
          </div>
        </div>
        <span className="hint">
          Use names like Ctrl, Shift, Alt, Win plus one key or F1–F12, for example Ctrl+Shift+Space. The floating window has a tray
          icon with show, restore, minimize, listen, capture and exit. If a shortcut is already used by another app, Windows
          refuses it; pick a different one.
        </span>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.startWithWindows}
            onChange={(e) => update({ startWithWindows: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Start the companion with Windows (off by default; only turns on when you tick this)
        </label>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.voiceCaptions}
            onChange={(e) => update({ voiceCaptions: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Voice captions on the main screen and pop-out (off by default; needs “Speak replies aloud”)
        </label>
        <span className="hint">
          AELI never enables automatic startup, screen capture or the floating window without your consent. The same caption
          switch is in Listening above.
        </span>
      </div>

      <div className="section">
        <span className="section-title">Memory and privacy</span>
        <label className="row" style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          <input
            type="checkbox"
            checked={settings.memoryEnabled}
            onChange={(e) => update({ memoryEnabled: e.target.checked })}
            style={{ width: 16, accentColor: "#4fe6ff" }}
          />
          Use persistent memory
        </label>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn" onClick={exportData}>
            Export my data
          </button>
          <button className="btn danger" onClick={() => clear("conversations", "all conversations")}>
            Clear conversations
          </button>
          <button className="btn danger" onClick={() => clear("all", "all local data")}>
            Delete all data
          </button>
        </div>
        <span className="hint">
          Data stays in data/aeli.db on this machine. Audio is processed by your browser's speech service and is not sent to AELI.
        </span>
      </div>

      <div className="section">
        <span className="section-title">Session</span>
        <button className="btn" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </Panel>
  );
}

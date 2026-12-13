import { useEffect, useState } from "react";
import Panel from "../components/Panel.tsx";
import { listVoices, pickVoice, speak, stopSpeaking, synthSupported } from "../lib/voice.ts";
import { patch, post } from "../lib/api.ts";
import { micCapture, type CaptureInfo } from "../lib/audio.ts";
import type { Provider, Settings } from "../types.ts";

interface Props {
  settings: Settings;
  provider: Provider;
  onClose: () => void;
  onChanged: () => void;
  onSignOut: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function SettingsPanel({ settings, provider, onClose, onChanged, onSignOut, toast }: Props) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<CaptureInfo>(micCapture.captureInfo);

  useEffect(() => {
    const timer = window.setInterval(() => setCapture(micCapture.captureInfo), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const load = () => setVoices(listVoices());
    load();
    if (synthSupported()) window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => {
      if (synthSupported()) window.speechSynthesis.removeEventListener("voiceschanged", load);
    };
  }, []);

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
    speak({
      text: "AELI online. Voice check complete.",
      voiceName: settings.voiceName || pickVoice("")?.name || "",
      rate: settings.voiceRate,
      pitch: settings.voicePitch,
    });
  };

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

      <div className="section">
        <span className="section-title">Voice</span>
        <div className="field">
          <label>Voice</label>
          <select value={settings.voiceName} onChange={(e) => update({ voiceName: e.target.value })}>
            <option value="">Automatic — best soft feminine voice</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
          <span className="hint">Voices come from your operating system. AELI prefers a soft feminine voice automatically.</span>
        </div>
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
          <button className="btn" onClick={stopSpeaking}>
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

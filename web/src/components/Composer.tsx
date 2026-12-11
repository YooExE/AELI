import { useEffect, useRef, useState } from "react";
import { IconMic, IconMicOff, IconSend, IconStop } from "./Icons.tsx";
import type { Settings } from "../types.ts";

interface Props {
  busy: boolean;
  listening: boolean;
  micSupported: boolean;
  micError: string | null;
  interim: string;
  heard: string;
  settings: Settings;
  onSend: (text: string) => void;
  onToggleMic: () => void;
  onStop: () => void;
  onSettingChange: (patch: Partial<Settings>) => void;
  onPushToTalkStart: () => void;
  onPushToTalkEnd: () => void;
}

export default function Composer({
  busy,
  listening,
  micSupported,
  micError,
  interim,
  heard,
  settings,
  onSend,
  onToggleMic,
  onStop,
  onSettingChange,
  onPushToTalkStart,
  onPushToTalkEnd,
}: Props) {
  const [text, setText] = useState("");
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const holding = useRef(false);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(132, area.scrollHeight)}px`;
  }, [text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && e.ctrlKey) {
        e.preventDefault();
        if (!holding.current && micSupported) {
          holding.current = true;
          onPushToTalkStart();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && holding.current) {
        holding.current = false;
        onPushToTalkEnd();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [micSupported, onPushToTalkStart, onPushToTalkEnd]);

  const submit = () => {
    const value = text.trim();
    if (!value || busy) return;
    onSend(value);
    setText("");
  };

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={areaRef}
          rows={1}
          value={text}
          placeholder={interim ? interim : listening ? "I am listening…" : "Ask AELI, or hold Control and Space to talk"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="Message AELI"
        />
        <div className="composer-row">
          <button
            className={`mic-btn ${listening ? "live" : ""} ${micError ? "blocked" : ""}`}
            onClick={onToggleMic}
            title={
              micSupported
                ? listening
                  ? "Microphone on. Click to stop."
                  : "Turn the microphone on"
                : "This browser has no speech recognition"
            }
            aria-pressed={listening}
            aria-label="Toggle microphone"
          >
            {listening ? <IconMic size={17} /> : <IconMicOff size={17} />}
          </button>

          <button
            className="icon-btn"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              onPushToTalkStart();
            }}
            onPointerUp={onPushToTalkEnd}
            onPointerCancel={onPushToTalkEnd}
            title="Hold to talk"
            aria-label="Hold to talk"
          >
            <IconMic size={16} />
          </button>

          <select
            className="mode-select"
            value={settings.responseStyle}
            onChange={(e) => onSettingChange({ responseStyle: e.target.value as Settings["responseStyle"] })}
            aria-label="Response style"
            title="Response style"
          >
            <option value="brief">Brief</option>
            <option value="conversational">Conversation</option>
            <option value="detailed">Detailed</option>
          </select>

          <span style={{ flex: 1 }} />

          {busy ? (
            <button className="btn" onClick={onStop} title="Stop the current reply">
              <IconStop size={14} /> Stop
            </button>
          ) : null}

          <button className="send-btn" onClick={submit} disabled={!text.trim() || busy} aria-label="Send message">
            <IconSend size={15} /> Send
          </button>
        </div>
      </div>
      <div className="composer-hint">
        <span style={heard ? { color: "#ffb347" } : undefined}>
          {heard
            ? `I heard "${heard}". ${settings.voiceActivation ? `Say "${settings.wakeWord}" first, then your request.` : ""}`
            : listening
              ? "Microphone active. Audio is handled by your browser."
              : micError
                ? micError
                : "Microphone off. Click the mic button once to start hands-free use."}
        </span>
        <span>
          {settings.voiceActivation
            ? `Say "${settings.wakeWord}" to start · Enter to send`
            : "Continuous conversation on · Enter to send"}
        </span>
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";
import type { PendingAction, TurnMessage } from "../types.ts";

interface Props {
  messages: TurnMessage[];
  pending: PendingAction[];
  busy: boolean;
  onSuggestion: (text: string) => void;
  onConfirm: (id: string) => void;
  onCancel: (id: string) => void;
}

const SUGGESTIONS = [
  "What is on my schedule today?",
  "Open my study workspace",
  "Explain this error in my build",
  "Remember that I study best in the morning",
];

export default function ChatView({ messages, pending, busy, onSuggestion, onConfirm, onCancel }: Props) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onScroll = () => {
      stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    };
    box.addEventListener("scroll", onScroll);
    return () => box.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (stick.current) endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, pending]);

  return (
    <div className="transcript" ref={boxRef}>
      <div className="transcript-inner">
        {messages.length === 0 && (
          <div className="empty-state">
            <strong>I am ready.</strong>
            <br />
            Speak, or type. Ask a question, open a program, or set a routine.
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => onSuggestion(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div className={`msg ${m.role === "user" ? "user" : "aeli"}`} key={m.id}>
            <span className="who">{m.role === "user" ? "You" : "AELI"}</span>
            <div className={`bubble ${m.error ? "error" : ""}`}>
              {m.content}
              {m.streaming && !m.content && <span className="caret" />}
              {m.tools && m.tools.length > 0 && (
                <div className="tool-list">
                  {m.tools.map((t, i) => (
                    <span className={`tool-chip ${t.ok ? "ok" : "fail"}`} key={`${t.name}-${i}`} title={t.summary}>
                      <span className={t.ok ? "tick" : "cross"}>{t.ok ? "✓" : "✕"}</span>
                      <b>{t.name}</b>
                      <span>{t.summary.length > 62 ? `${t.summary.slice(0, 62)}…` : t.summary}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {pending.map((action) => (
          <div className="confirm-card" key={action.id}>
            <span className="h">Confirmation needed</span>
            <span className="q">{action.summary}</span>
            <div className="row">
              <button className="btn primary" onClick={() => onConfirm(action.id)} disabled={busy}>
                Confirm
              </button>
              <button className="btn" onClick={() => onCancel(action.id)}>
                Cancel
              </button>
            </div>
          </div>
        ))}

        <div ref={endRef} />
      </div>
    </div>
  );
}

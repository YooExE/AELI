import { useEffect, useState } from "react";
import type { ScreenStatus } from "../types.ts";

interface Props {
  busy: boolean;
  needGesture: boolean;
  context: ScreenStatus | null;
  awarenessOn: boolean;
  onLook: () => void;
  onRefresh: () => void;
  onClear: () => void;
  onStop: () => void;
  variant?: "main" | "pip";
}

/**
 * Visible capture indicator and controls.
 *
 * It shows while a capture runs (with an immediate Stop), when the browser
 * needs one click to open the share picker, and while a screen context is
 * fresh (with Refresh and Clear). It shows nothing when screen awareness is
 * off and no capture is running.
 */
export default function ScreenBar(props: Props) {
  const { busy, needGesture, context, awarenessOn, onLook, onRefresh, onClear, onStop, variant = "main" } = props;
  const active = Boolean(context?.active);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, context?.id]);

  if (!awarenessOn && !busy && !needGesture && !active) return null;
  const stale = active && context ? context.expiresAt <= now : false;
  const age = context ? Math.max(0, Math.round((now - context.capturedAt) / 1000)) : 0;
  const left = context ? Math.max(0, Math.round((context.expiresAt - now) / 1000)) : 0;

  return (
    <div className={`screen-bar ${variant === "pip" ? "pip" : ""}`} role="status" aria-live="polite">
      {busy ? (
        <>
          <span className="screen-dot on" />
          <span className="screen-text">Capturing screen…</span>
          <button type="button" className="screen-btn danger" onClick={onStop}>
            Stop
          </button>
        </>
      ) : needGesture ? (
        <>
          <span className="screen-dot" />
          <span className="screen-text">AELI needs one tap to open the screen picker.</span>
          <button type="button" className="screen-btn primary" onClick={onLook}>
            Share screen
          </button>
          <button type="button" className="screen-btn" onClick={onStop}>
            Cancel
          </button>
        </>
      ) : active && context ? (
        <>
          <span className="screen-dot on" />
          <span
            className="screen-text"
            title={
              context.hasOcr && context.hasVision
                ? "OCR text and vision description are in the context."
                : context.hasOcr
                  ? "OCR text only. No vision model is configured."
                  : "Vision description only. OCR found no text."
            }
          >
            Screen context · {stale ? "expired" : `${age} s ago`} · {context.mode}
            {stale ? "" : ` · clears in ${left} s`}
          </span>
          <button type="button" className="screen-btn" onClick={onRefresh}>
            Refresh
          </button>
          <button type="button" className="screen-btn" onClick={onClear}>
            Clear
          </button>
        </>
      ) : (
        <>
          <span className="screen-dot" />
          <span className="screen-text">Screen awareness is on. AELI looks only when you ask.</span>
        </>
      )}
    </div>
  );
}

import { useState } from "react";
import Orb from "./Orb.tsx";
import ScreenBar from "./ScreenBar.tsx";
import type { OrbState, ScreenStatus } from "../types.ts";

interface Props {
  state: OrbState;
  level: number;
  listening: boolean;
  awake: boolean;
  micSupported: boolean;
  micError: string | null;
  busy: boolean;
  speaking: boolean;
  replyLines: string[];
  activeLine: number;
  fadeReply: boolean;
  screenBusy: boolean;
  screenNeedGesture: boolean;
  screenContext: ScreenStatus | null;
  screenAwareness: boolean;
  onMic: () => void;
  onStop: () => void;
  onLook: () => void;
  onRefreshScreen: () => void;
  onClearScreen: () => void;
  onStopCapture: () => void;
  onCompact: () => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Compact AELI interface for the Document Picture-in-Picture window.
 * It renders inside the PiP document through a portal, so it shares the
 * conversation, voice engine, microphone pipeline and captions with the
 * main window.
 */
export default function PiPView(props: Props) {
  const {
    state,
    level,
    listening,
    awake,
    micError,
    busy,
    speaking,
    replyLines,
    activeLine,
    fadeReply,
    screenBusy,
    screenNeedGesture,
    screenContext,
    screenAwareness,
    onMic,
    onStop,
    onLook,
    onRefreshScreen,
    onClearScreen,
    onStopCapture,
    onCompact,
    onBack,
    onClose,
  } = props;
  const [notice, setNotice] = useState("");

  // Screen awareness must be on before anything is captured. Tell the user
  // here inside the small window, because the main window may be behind it.
  const look = () => {
    if (!screenAwareness) {
      setNotice("Screen awareness is off. Turn it on in Settings, Desktop & Screen Awareness.");
      return;
    }
    setNotice("");
    onLook();
  };

  const status = micError
    ? "Mic error"
    : !listening
      ? "Mic off"
      : !awake
        ? "Asleep · say the wake word"
        : speaking
          ? "Speaking"
          : busy
            ? "Thinking…"
            : "Listening";
  const firstLine = Math.max(0, activeLine - 2);
  const shownLines = replyLines.slice(firstLine, activeLine + 1);

  return (
    <div className="pip-root">
      <div className="pip-head">
        <span className="pip-mark">AELI</span>
        <span className={`pip-status ${state}`}>
          <i />
          {status}
        </span>
      </div>

      <button
        type="button"
        className="pip-orb"
        onClick={onMic}
        aria-label={listening ? "Microphone on. Tap to stop or stop the answer." : "Turn the microphone on"}
        title={listening ? "Mic on" : "Turn the microphone on"}
      >
        <Orb state={state} level={listening ? level : 0} />
      </button>

      <div className="pip-caption" aria-live="polite">
        {replyLines.length > 0 ? (
          <div className={`voice-lines ${fadeReply ? "faded" : ""}`}>
            {shownLines.map((line, i) => (
              <p key={firstLine + i} className={`voice-line ${firstLine + i === activeLine ? "current" : "prev"}`}>
                {line}
              </p>
            ))}
          </div>
        ) : (
          <p className="pip-hint">{micError ? micError : listening ? (awake ? "Speak naturally." : "Say the wake word.") : "Tap the ring to start voice."}</p>
        )}
      </div>

      {notice && <p className="pip-notice" role="status">{notice}</p>}

      <div className="pip-actions">
        <button type="button" className={`pip-btn ${listening ? "on" : ""}`} onClick={onMic} title={listening ? "Turn the microphone off" : "Turn the microphone on"}>
          Mic
        </button>
        <button type="button" className="pip-btn danger" onClick={onStop} title="Stop the voice and the turn">
          Stop
        </button>
        <button type="button" className="pip-btn" onClick={look} title="Look at the screen once">
          Screen
        </button>
      </div>

      <ScreenBar
        variant="pip"
        busy={screenBusy}
        needGesture={screenNeedGesture}
        context={screenContext}
        awarenessOn={screenAwareness}
        onLook={look}
        onRefresh={onRefreshScreen}
        onClear={onClearScreen}
        onStop={onStopCapture}
      />

      <div className="pip-foot">
        <button type="button" className="pip-link" onClick={onBack}>
          Back to AELI
        </button>
        <button type="button" className="pip-link" onClick={onCompact} title="Set the small compact window size">
          Compact size
        </button>
        <button type="button" className="pip-link" onClick={onClose}>
          Close pop-out
        </button>
      </div>
    </div>
  );
}

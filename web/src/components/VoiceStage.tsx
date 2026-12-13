import type { CSSProperties } from "react";
import Orb from "./Orb.tsx";
import { useAudioState } from "../lib/audio.ts";
import type { OrbState, PendingAction } from "../types.ts";

interface Props {
  state: OrbState;
  level: number;
  listening: boolean;
  awake: boolean;
  micSupported: boolean;
  micError: string | null;
  interim: string;
  heard: string;
  /** The answer, already split into short lines. */
  replyLines: string[];
  /** The line she is saying now. Older lines stay dim for a moment. */
  activeLine: number;
  /** The reply was read aloud and the voice has stopped, so it fades away. */
  fadeReply: boolean;
  wakeWord: string;
  pending: PendingAction[];
  toolNote: string | null;
  toolNoteFading: boolean;
  onActivate: () => void;
  onConfirm: (id: string) => void;
}

const DOT_SHAPE = [0.55, 0.82, 1, 0.82, 0.55];
const SPEAK_DELAY = [0, 0.1, 0.2, 0.1, 0];

function hintFor(props: Props): string {
  if (props.micError) return props.micError;
  if (!props.micSupported) return "This browser has no speech recognition. Use Microsoft Edge.";
  if (!props.listening) return "Tap the ring to start voice.";
  if (!props.awake) return `Listening — say “${props.wakeWord}” to wake her.`;
  if (props.state === "thinking" || props.state === "analysing" || props.state === "executing") return "Thinking…";
  return "Listening — speak naturally.";
}

/** Voice-first stage: halo, five activity dots, one caption and an optional pill. */
export default function VoiceStage(props: Props) {
  const { state, level, listening, interim, heard, replyLines, activeLine, fadeReply, pending, toolNote, toolNoteFading, onActivate, onConfirm } = props;
  const firstLine = Math.max(0, activeLine - 2);
  const shownLines = replyLines.slice(firstLine, activeLine + 1);
  const audioState = useAudioState();
  const dotMode =
    state === "listening"
      ? "listening"
      : state === "thinking" || state === "analysing" || state === "executing"
        ? "thinking"
        : state === "speaking"
          ? "speaking"
          : "idle";
  const hint = hintFor(props);
  const hasSpeech = Boolean(interim || heard);

  return (
    <div className="voice-stage">
      <div className="voice-core">
        <div
          className="orb-touch"
          role="button"
          tabIndex={0}
          aria-label={listening ? "Microphone on. Tap to stop or stop the answer." : "Turn the microphone on"}
          onClick={onActivate}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onActivate();
            }
          }}
        >
          <Orb state={state} level={listening ? level : 0} interrupted={audioState === "interrupted"} />
        </div>
      </div>

      <div className="voice-lower">
        <div className="voice-dots" data-mode={dotMode} aria-hidden="true">
          {DOT_SHAPE.map((shape, i) => {
            const style = {
              "--i": i,
              "--d": `${SPEAK_DELAY[i]}s`,
              transform: dotMode === "listening" ? `scale(${0.72 + Math.min(1, level) * shape * 0.9})` : undefined,
              opacity: dotMode === "listening" ? 0.42 + Math.min(1, level) * 0.58 : undefined,
            } as CSSProperties;
            return <span key={i} style={style} />;
          })}
        </div>

        <div className="voice-caption-wrap" aria-live="polite">
          {hasSpeech && (
            <p className={`voice-caption heard ${interim ? "live" : ""}`}>{interim || heard}</p>
          )}
          {replyLines.length > 0 ? (
            <div className={`voice-lines ${fadeReply ? "faded" : ""}`}>
              {shownLines.map((line, i) => (
                <p
                  key={firstLine + i}
                  className={`voice-line ${firstLine + i === activeLine ? "current" : "prev"}`}
                >
                  {line}
                </p>
              ))}
            </div>
          ) : (
            !hasSpeech && <p className="voice-caption hint">{hint}</p>
          )}
        </div>

        <div className="voice-pill-slot">
          {pending.length > 0 ? (
            <button
              type="button"
              className="context-pill confirm"
              onClick={() => onConfirm(pending[0].id)}
              title="Click to confirm"
            >
              <span className="pill-text">{pending[0].summary}</span>
              <span className="pill-hint">Say “Yes” to confirm · “Cancel” to stop</span>
            </button>
          ) : toolNote ? (
            <div className={`context-pill tool ${toolNoteFading ? "leaving" : ""}`}>
              <span className="pill-dot" />
              <span className="pill-text">{toolNote}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

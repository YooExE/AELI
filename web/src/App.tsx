import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import VoiceStage from "./components/VoiceStage.tsx";
import AuthScreen from "./components/AuthScreen.tsx";
import AccessPanel from "./panels/AccessPanel.tsx";
import MemoryPanel from "./panels/MemoryPanel.tsx";
import DevicesPanel from "./panels/DevicesPanel.tsx";
import RoutinesPanel from "./panels/RoutinesPanel.tsx";
import ModulesPanel from "./panels/ModulesPanel.tsx";
import SettingsPanel from "./panels/SettingsPanel.tsx";
import AuditPanel from "./panels/AuditPanel.tsx";
import ConversationsPanel from "./panels/ConversationsPanel.tsx";
import {
  IconChat,
  IconChip,
  IconGear,
  IconGrid,
  IconLayers,
  IconLock,
  IconMemory,
  IconShield,
  IconClose,
} from "./components/Icons.tsx";
import { api, del, getToken, patch, post, setToken, streamChat } from "./lib/api.ts";
import { VoiceEngine, pickVoice, speak, speechSupported, stopSpeaking } from "./lib/voice.ts";
import { audioState, type AudioState } from "./lib/audio.ts";
import { captionLines } from "./lib/captions.ts";
import type { Bootstrap, OrbState, PendingAction, Settings, StoredMessage, TurnMessage } from "./types.ts";

type PanelKey = "memory" | "devices" | "routines" | "modules" | "settings" | "audit" | "conversations" | "access" | null;

interface Toast {
  id: number;
  text: string;
  kind: "ok" | "error" | "info";
}

let localId = 0;
const nextId = () => `local_${++localId}`;

const compactToolNote = (name: string, summary: string): string => {
  const label = name
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
  const detail = summary.trim().replace(/\s+/g, " ");
  if (!detail) return label;
  return `${label} · ${detail.length > 72 ? `${detail.slice(0, 72)}…` : detail}`;
};

export default function App() {
  const [phase, setPhase] = useState<"loading" | "auth" | "ready">("loading");
  const [ownerExists, setOwnerExists] = useState(true);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [messages, setMessages] = useState<TurnMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction[]>([]);
  const [committing, setCommitting] = useState(false);
  const [turnState, setTurnState] = useState<"thinking" | "analysing" | "executing">("thinking");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<PanelKey>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [interim, setInterim] = useState("");
  const [heard, setHeard] = useState("");
  /** The answer split into short lines, and the one she is saying now. */
  const [replyLines, setReplyLines] = useState<string[]>([]);
  const [activeLine, setActiveLine] = useState(0);
  const [awake, setAwake] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  /** The shown reply was read aloud, so it may fade when the voice stops. */
  const [replySpoken, setReplySpoken] = useState(false);
  const [socketState, setSocketState] = useState<"connecting" | "online" | "offline">("connecting");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toolNote, setToolNote] = useState<string | null>(null);
  const [toolNoteFading, setToolNoteFading] = useState(false);

  const engineRef = useRef<VoiceEngine | null>(null);
  /** True while the microphone opens on its own after a reload. */
  const autoMic = useRef(false);
  const settingsRef = useRef<Settings | null>(null);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  /** Known before the stream ends, so Stop can reach the server turn. */
  const conversationIdRef = useRef<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const socketTimer = useRef<number | null>(null);
  const stopAllRef = useRef<() => void>(() => undefined);
  /** Words from the owner heard over AELI's own voice. */
  const bargeRef = useRef<(text: string) => void>(() => undefined);
  /** Last time the interface said the wake word is missing. */
  const ignoredAt = useRef(0);
  /** Hides the answer captions. The voice engine effect is made before it. */
  const clearCaptionsRef = useRef<() => void>(() => undefined);
  /** A turn gets a number, so an aborted turn cannot reset the next one. */
  const turnRef = useRef(0);
  const pendingRef = useRef<PendingAction[]>([]);
  /** Local voice commands run before the request goes to the core. */
  const commandRef = useRef<(text: string) => boolean>(() => false);
  pendingRef.current = pending;

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list, { id, text, kind }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api<Bootstrap>("/api/bootstrap");
      setBoot(data);
      settingsRef.current = data.settings;
      setPending(data.pending);
      if (!data.provider.configured && !sessionStorage.getItem("aeli.model-noted")) {
        sessionStorage.setItem("aeli.model-noted", "1");
        toast("No reasoning model is connected. Device and memory actions still work.", "info");
      }
    } catch (err) {
      if ((err as { status?: number }).status === 401) {
        setToken(null);
        setPhase("auth");
      }
    }
  }, [toast]);

  // ---------- startup ----------
  useEffect(() => {
    (async () => {
      try {
        const status = await api<{ ownerExists: boolean }>("/api/status");
        setOwnerExists(status.ownerExists);
        if (!status.ownerExists) {
          setPhase("auth");
          return;
        }
        if (!getToken()) {
          setPhase("auth");
          return;
        }
        await refresh();
        setPhase("ready");
      } catch {
        setPhase("auth");
      }
    })();
  }, [refresh]);

  const onAuthed = useCallback(async () => {
    await refresh();
    setPhase("ready");
  }, [refresh]);

  // ---------- device socket ----------
  useEffect(() => {
    if (phase !== "ready") return;
    let closed = false;

    const connect = () => {
      const token = getToken();
      if (!token) return;
      setSocketState("connecting");
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}&role=owner`);
      socketRef.current = ws;
      ws.onopen = () => setSocketState("online");
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as { type?: string };
          if (msg.type === "devices.changed") void refresh();
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        setSocketState("offline");
        if (closed) return;
        socketTimer.current = window.setTimeout(connect, 4000);
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closed = true;
      if (socketTimer.current) window.clearTimeout(socketTimer.current);
      socketRef.current?.close();
    };
  }, [phase, refresh]);

  // ---------- voice engine ----------
  const sendRef = useRef<(text: string) => void>(() => undefined);

  useEffect(() => {
    if (phase !== "ready") return;
    const engine = new VoiceEngine({
      onInterim: (text) => setInterim(text),
      onFinal: (text) => {
        setInterim("");
        setHeard("");
        const lower = text.toLowerCase().trim();
        if (/^(stop speaking|be quiet|silence|stop)$/.test(lower)) {
          stopSpeaking();
          setSpeaking(false);
          clearCaptionsRef.current();
          return;
        }
        if (commandRef.current(text)) return;
        sendRef.current(text);
      },
      onWakeWord: (command) => {
        setInterim("");
        const clean = command.trim();
        if (!clean) {
          // The phrase came on its own. AELI waits for the next sentence.
          setHeard("");
          toast("Wake word heard. Say your request now.", "ok");
          return;
        }
        setHeard("");
        if (commandRef.current(clean)) return;
        sendRef.current(clean);
      },
      onStopCommand: () => {
        if (settingsRef.current?.voiceInterruption === false) return;
        stopAllRef.current();
      },
      onInterruption: (text) => {
        if (settingsRef.current?.voiceInterruption === false) return;
        bargeRef.current(text);
      },
      onIgnored: () => {
        // She is asleep. Say why nothing happened, but not on every sentence.
        const now = Date.now();
        if (now - ignoredAt.current < 6000) return;
        ignoredAt.current = now;
        toast("Say “aeli” first, then your request.", "info");
      },
      onSleep: () => {
        setAwake(false);
        stopSpeaking();
        setSpeaking(false);
        setInterim("");
        toast("Going to sleep. Say the wake word when you need me.", "ok");
      },
      onAwakeChange: (value) => setAwake(value),
      onStateChange: (state) => {
        setListening(state);
        if (state) setMicError(null);
      },
      onError: (message) => {
        setMicError(message);
        if (autoMic.current) {
          autoMic.current = false;
          localStorage.removeItem("aeli.mic-on");
          return;
        }
        toast(message, "error");
      },
      onLevel: (level) => setMicLevel(level),
    });
    engineRef.current = engine;
    return () => {
      engine.stop();
      engineRef.current = null;
    };
  }, [phase, toast]);

  useEffect(() => {
    const engine = engineRef.current;
    const settings = boot?.settings;
    if (!engine || !settings) return;
    engine.setWakeWord(settings.wakeWord || "aeli");
    engine.setContinuous(settings.continuousMode);
    engine.setRequireWake(settings.voiceActivation);
    setAwake(engine.isAwake());
  }, [boot?.settings]);

  // One place decides the audio state that the whole interface shows.
  useEffect(() => {
    if (audioState.get() === "interrupted") return;
    const next: AudioState =
      micError && !listening ? "error" : speaking ? "speaking" : busy ? "thinking" : listening ? "listening" : "idle";
    audioState.set(next);
  }, [micError, listening, speaking, busy]);

  /** Hide the answer captions at once, for a stop or a new turn. */
  const clearCaptions = useCallback(() => {
    setReplyLines([]);
    setActiveLine(0);
    setReplySpoken(false);
  }, []);
  clearCaptionsRef.current = clearCaptions;

  // Captions stay while she speaks, fade after the voice stops, then leave.
  useEffect(() => {
    if (!replyLines.length || speaking) return;
    const timer = window.setTimeout(() => {
      setReplyLines([]);
      setActiveLine(0);
      setReplySpoken(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [speaking, replyLines.length]);

  // Turning the setting off hides any caption at once, without a reload.
  useEffect(() => {
    if (boot?.settings.voiceCaptions) return;
    setReplyLines([]);
    setActiveLine(0);
    setReplySpoken(false);
  }, [boot?.settings.voiceCaptions]);

  // Tool summaries are useful for a moment, then the screen goes clean again.
  useEffect(() => {
    if (!toolNote || busy || speaking) return;
    const fade = window.setTimeout(() => setToolNoteFading(true), 8000);
    const clear = window.setTimeout(() => {
      setToolNote(null);
      setToolNoteFading(false);
    }, 8500);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(clear);
    };
  }, [toolNote, busy, speaking]);

  // Hands-free start: if the microphone was on last time, open it again when
  // the permission already exists. A browser block only clears the flag.
  useEffect(() => {
    if (phase !== "ready") return;
    const engine = engineRef.current;
    if (!engine || !speechSupported()) return;
    if (localStorage.getItem("aeli.mic-on") !== "1") return;
    if (engine.isListening()) return;
    if (boot?.settings.autoListening === false) return;
    autoMic.current = true;
    window.setTimeout(() => (autoMic.current = false), 5000);
    void engine.start();
  }, [phase, boot?.settings.autoListening]);

  // ---------- speech ----------
  const speakReply = useCallback((text: string, lines: string[]) => {
    const settings = settingsRef.current;
    if (!settings?.autospeak) return;
    engineRef.current?.setSpeaking(true, text);
    audioState.set("speaking");
    const rate = Math.max(0.5, settings.voiceRate || 1);
    const last = Math.max(0, lines.length - 1);
    let done = false;
    let tick = 0;
    let hard = 0;
    /** When the voice really started. The end check must wait for this. */
    let startedAt = 0;
    /** Ends a silent answer when the voice never starts. */
    let startGuard = 0;
    const lineTimers: number[] = [];
    // Lines only move forward, so a late word event cannot go back.
    const advance = (index: number) =>
      setActiveLine((shown) => Math.min(last, Math.max(shown, index)));
    const finish = () => {
      if (done) return;
      done = true;
      if (tick) window.clearInterval(tick);
      if (hard) window.clearTimeout(hard);
      if (startGuard) window.clearTimeout(startGuard);
      for (const id of lineTimers) window.clearTimeout(id);
      // Keep the line that is on screen. It fades from there, so the last
      // moment of the answer does not jump to another line.
      setSpeaking(false);
      engineRef.current?.setSpeaking(false);
      engineRef.current?.resumeAfterSpeech();
      // Some browsers close recognition without a new session. Ask for one.
      window.setTimeout(() => engineRef.current?.ensureListening(), 500);
      // Automatic listening: turn the mic back on, or leave it off when the
      // owner wants to activate it by hand each time.
      if (settingsRef.current?.autoListening === false) {
        engineRef.current?.stop();
        localStorage.removeItem("aeli.mic-on");
        audioState.set("idle");
      } else {
        audioState.set(engineRef.current?.isListening() ? "listening" : "idle");
      }
    };
    // Show each line as she says it. The timing is a guess for browsers that
    // send no word events; a word event from the voice overrides it.
    let at = 0;
    for (let i = 1; i < lines.length; i++) {
      const words = lines[i - 1].split(" ").length;
      at += Math.max(550, (words / (2.6 * rate)) * 1000);
      lineTimers.push(window.setTimeout(() => advance(i), at));
    }
    // Safety net: if the browser never reports the end of speech, the
    // microphone must still start again after the answer is long over.
    const estimate = Math.max(8000, (text.length / 9) * 1000);
    tick = window.setInterval(() => {
      const synth = window.speechSynthesis;
      if (!startedAt && synth?.speaking) startedAt = Date.now();
      // Before the voice starts, "not speaking" is normal, not the end.
      if (startedAt && !synth?.speaking) finish();
    }, 500);
    hard = window.setTimeout(finish, estimate + 5000);
    // If the browser never starts the voice, the microphone must not stay
    // deaf while she is silent. This was one cause of long silent waits.
    startGuard = window.setTimeout(() => {
      if (startedAt) return;
      stopSpeaking();
      finish();
    }, 3000);
    const clean = text.replace(/\s+/g, " ").trim();
    speak({
      text,
      voiceName: settings.voiceName || pickVoice("")?.name || "",
      rate: settings.voiceRate,
      pitch: settings.voicePitch,
      onStart: () => {
        startedAt = Date.now();
        setSpeaking(true);
      },
      onEnd: finish,
      onBoundary: (charIndex) => {
        if (!clean.length) return;
        advance(Math.floor((charIndex / clean.length) * lines.length));
      },
    });
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        stopAllRef.current();
        setPanel(null);
        setMenuOpen(false);
        if (engineRef.current?.isListening()) engineRef.current.stop();
      }
    });
    return () => undefined;
  }, []);

  // ---------- chat ----------
  const send = useCallback(
    async (text: string) => {
      if (busyRef.current) {
        // The owner asked again. Stop the running turn and take the new words.
        // The short wait lets the core drop the old turn first, so its stop
        // cannot reach this one.
        stopAllRef.current?.();
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
      const turn = ++turnRef.current;
      busyRef.current = true;
      setBusy(true);
      stopSpeaking();
      setSpeaking(false);
      engineRef.current?.setSpeaking(false);
      setMicError(null);

      const controller = new AbortController();
      abortRef.current = controller;
      let idle = window.setTimeout(() => controller.abort(), 90000);
      const keepAlive = () => {
        window.clearTimeout(idle);
        idle = window.setTimeout(() => controller.abort(), 90000);
      };

      setHeard(text);
      clearCaptions();
      setToolNote(null);
      setToolNoteFading(false);
      const userId = nextId();
      const assistantId = nextId();
      setMessages((list) => [
        ...list,
        { id: userId, role: "user", content: text },
        { id: assistantId, role: "assistant", content: "", streaming: true, tools: [] },
      ]);

      const patchMessage = (id: string, update: (m: TurnMessage) => TurnMessage) =>
        setMessages((list) => list.map((m) => (m.id === id ? update(m) : m)));

      try {
        await streamChat({ text, conversationId }, {
          onEvent: (event) => {
            // A stopped turn must not speak or change anything after the stop.
            if (turnRef.current !== turn) return;
            keepAlive();
            const type = String(event.type ?? "");
            if (type === "meta") {
              if (typeof event.conversationId === "string") {
                conversationIdRef.current = event.conversationId;
                setConversationId(event.conversationId);
              }
            } else if (type === "state") {
              setTurnState(event.state as "thinking" | "analysing" | "executing");
            } else if (type === "token") {
              const piece = String(event.text ?? "");
              patchMessage(assistantId, (m) => ({ ...m, content: m.content + piece }));
            } else if (type === "tool") {
              const chip = {
                name: String(event.name ?? "tool"),
                ok: Boolean(event.ok),
                summary: String(event.summary ?? ""),
                data: event.data,
              };
              patchMessage(assistantId, (m) => ({ ...m, tools: [...(m.tools ?? []), chip] }));
              setToolNote(compactToolNote(chip.name, chip.summary));
              setToolNoteFading(false);
            } else if (type === "confirm") {
              const action = event.action as PendingAction;
              setPending((list) => [...list, action]);
              toast("AELI needs your confirmation.", "info");
            } else if (type === "done") {
              const textOut = String(event.text ?? "");
              patchMessage(assistantId, (m) => ({ ...m, content: textOut || m.content, streaming: false }));
              if (textOut) {
                const lines = captionLines(textOut);
                const show = Boolean(settingsRef.current?.voiceCaptions && settingsRef.current?.autospeak);
                setReplyLines(show ? lines : []);
                setReplySpoken(show);
                setActiveLine(0);
                speakReply(textOut, show ? lines : []);
              }
            } else if (type === "error") {
              const message = String(event.message ?? "AELI could not answer.");
              patchMessage(assistantId, (m) => ({ ...m, content: m.content || message, streaming: false, error: true }));
            }
          },
        }, controller.signal);
      } catch (err) {
        const aborted = controller.signal.aborted;
        patchMessage(assistantId, (m) => ({
          ...m,
          content: m.content || (aborted ? "" : `I could not reach the core. ${(err as Error).message}`),
          streaming: false,
          error: !aborted,
        }));
      } finally {
        window.clearTimeout(idle);
        if (abortRef.current === controller) abortRef.current = null;
        patchMessage(assistantId, (m) => ({ ...m, streaming: false }));
        // An aborted turn must not unlock the turn that replaced it.
        if (turnRef.current === turn) {
          busyRef.current = false;
          setBusy(false);
          void refresh();
        }
      }
    },
    [clearCaptions, conversationId, refresh, speakReply, toast],
  );

  sendRef.current = send;

  /** Manual stop: stop the voice, stop the turn, and show that it stopped. */
  const stopEverything = useCallback(() => {
    const wasActive = busyRef.current || Boolean(window.speechSynthesis?.speaking);
    stopSpeaking();
    setSpeaking(false);
    clearCaptions();
    engineRef.current?.setSpeaking(false);
    turnRef.current++;
    // The browser stream alone is not the turn: tell the core to stop too, so
    // it cannot run a device action after the owner pressed Stop.
    const cid = conversationIdRef.current;
    if (cid) void post("/api/stop", { conversationId: cid }).catch(() => undefined);
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    setBusy(false);
    if (wasActive) {
      audioState.set("interrupted");
      window.setTimeout(() => {
        if (audioState.get() !== "interrupted") return;
        audioState.set(engineRef.current?.isListening() ? "listening" : "idle");
      }, 1000);
    }
  }, [clearCaptions]);
  stopAllRef.current = stopEverything;

  /** The owner spoke over AELI. Stop her, then use their words as a request. */
  bargeRef.current = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    stopEverything();
    setHeard(clean);
    window.setTimeout(() => sendRef.current(clean), 250);
  };

  const confirmAction = async (actionId: string) => {
    setCommitting(true);
    try {
      const result = await post<{ ok: boolean; summary: string; needsConfirmation?: boolean }>(`/api/actions/${actionId}/confirm`);
      setPending((list) => list.filter((a) => a.id !== actionId));
      setToolNote(compactToolNote("Done", result.summary));
      setToolNoteFading(false);
      setMessages((list) => [
        ...list,
        { id: nextId(), role: "assistant", content: result.summary, tools: [{ name: "confirmed", ok: result.ok, summary: result.summary }] },
      ]);
      toast(result.summary, result.ok ? "ok" : "error");
      if (result.ok) {
        const lines = captionLines(result.summary);
        const show = Boolean(settingsRef.current?.voiceCaptions && settingsRef.current?.autospeak);
        setReplyLines(show ? lines : []);
        setReplySpoken(show);
        setActiveLine(0);
        speakReply(result.summary, show ? lines : []);
      }
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setCommitting(false);
      void refresh();
    }
  };

  const cancelAction = async (actionId: string) => {
    await post(`/api/actions/${actionId}/cancel`).catch(() => undefined);
    setPending((list) => list.filter((a) => a.id !== actionId));
  };

  const startNewConversation = useCallback(() => {
    setMessages([]);
    conversationIdRef.current = null;
    setConversationId(null);
    setReplyLines([]);
    setActiveLine(0);
    setHeard("");
    setInterim("");
    setToolNote(null);
    setToolNoteFading(false);
    setPanel(null);
    setMenuOpen(false);
  }, []);

  const openPanel = useCallback((key: PanelKey) => {
    setPanel(key);
    setMenuOpen(false);
  }, []);

  commandRef.current = (text: string): boolean => {
    const lower = text.toLowerCase().replace(/[.!?,;:]+$/g, "").replace(/\s+/g, " ").trim();
    const panels: Record<string, PanelKey> = {
      "open settings": "settings",
      "open memory": "memory",
      "open access": "access",
      "open devices": "devices",
      "open chats": "conversations",
      "open routines": "routines",
      "open modules": "modules",
      "open log": "audit",
    };
    if (Object.prototype.hasOwnProperty.call(panels, lower)) {
      openPanel(panels[lower]);
      return true;
    }
    if (lower === "close" || lower === "close panel" || lower === "go back") {
      setPanel(null);
      setMenuOpen(false);
      return true;
    }
    if (lower === "new conversation" || lower === "start over") {
      startNewConversation();
      return true;
    }
    const waiting = pendingRef.current;
    if (waiting.length > 0) {
      if (lower === "yes" || lower === "yes do it" || lower === "confirm") {
        void confirmAction(waiting[0].id);
        return true;
      }
      if (lower === "no" || lower === "cancel") {
        void cancelAction(waiting[0].id);
        return true;
      }
    }
    return false;
  };

  const toggleMic = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.isListening()) {
      engine.stop();
      localStorage.removeItem("aeli.mic-on");
      return;
    }
    if (!speechSupported()) {
      toast("This browser has no speech recognition. Push-to-talk with typed text still works.", "error");
      return;
    }
    setMicError(null);
    localStorage.setItem("aeli.mic-on", "1");
    await engine.start();
  };

  const activateOrb = () => {
    if (speaking || busyRef.current) {
      stopEverything();
      return;
    }
    void toggleMic();
  };

  const updateSettings = async (data: Partial<Settings>) => {
    try {
      const next = await patch<Settings>("/api/settings", data);
      setBoot((b) => (b ? { ...b, settings: next } : b));
      settingsRef.current = next;
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const openConversation = async (id: string) => {
    try {
      const data = await api<{ id: string; messages: StoredMessage[] }>(`/api/conversations/${id}`);
      conversationIdRef.current = data.id;
      setConversationId(data.id);
      setMessages(
        data.messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .filter((m) => m.content.trim().length > 0)
          .map((m) => ({
            id: m.id,
            role: m.role as "user" | "assistant",
            content: m.content,
            tools: Array.isArray(m.meta.tools) ? (m.meta.tools as TurnMessage["tools"]) : undefined,
          })),
      );
      setPanel(null);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const signOut = async () => {
    await post("/api/logout").catch(() => undefined);
    setToken(null);
    setBoot(null);
    setMessages([]);
    setConversationId(null);
    setPhase("auth");
  };

  const orbState: OrbState = useMemo(() => {
    if (speaking) return "speaking";
    if (busy) return turnState;
    if (micError && !listening) return "error";
    if (listening) return "listening";
    return "idle";
  }, [speaking, busy, turnState, micError, listening]);

  if (phase === "loading") {
    return (
      <div className="auth">
        <div className="auth-card" style={{ alignItems: "center", gap: 14 }}>
          <div className="mark">AE</div>
          <p style={{ letterSpacing: "0.24em", textTransform: "uppercase", fontSize: 10 }}>starting core</p>
        </div>
      </div>
    );
  }

  if (phase === "auth" || !boot) {
    return <AuthScreen ownerExists={ownerExists} onAuthed={onAuthed} />;
  }

  const desktopOnline = boot.devices.some((d) => d.status === "online" && (d.platform === "windows" || d.platform === "desktop"));
  const micMode = micError ? "error" : !listening ? "off" : awake ? "awake" : "asleep";
  const micLabel = micMode === "error" ? "Mic error" : micMode === "off" ? "Mic off" : micMode === "awake" ? "Awake" : "Asleep";

  return (
    <>
      <div className="app">
        <main className="stage">
          <header className="topbar">
            <span className="wordmark">AELI</span>
            <div className="topbar-right">
              <span className={`top-status presence ${micMode}`} title="Microphone and wake state">
                <i />
                {micLabel}
              </span>
              <span className={`top-status laptop ${desktopOnline ? "on" : "off"}`} title={desktopOnline ? "The Windows companion is online" : "No companion connected"}>
                <i />
                Laptop
              </span>
              <button className="menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu" title="Menu">
                <span />
                <span />
              </button>
            </div>
          </header>

          <VoiceStage
            state={orbState}
            level={micLevel}
            listening={listening}
            awake={awake}
            micSupported={speechSupported()}
            micError={micError}
            interim={interim}
            heard={heard}
            replyLines={replyLines}
            activeLine={activeLine}
            fadeReply={replySpoken && !speaking}
            wakeWord={boot.settings.wakeWord || "aeli"}
            pending={pending}
            toolNote={toolNote}
            toolNoteFading={toolNoteFading}
            onActivate={activateOrb}
            onConfirm={(id) => void confirmAction(id)}
          />

          {panel === "access" && (
            <AccessPanel
              settings={boot.settings}
              desktopOnline={desktopOnline}
              onClose={() => setPanel(null)}
              onChanged={() => void refresh()}
              toast={toast}
            />
          )}

          {panel === "memory" && (
            <MemoryPanel memories={boot.memories} settings={boot.settings} onClose={() => setPanel(null)} onChanged={() => void refresh()} toast={toast} />
          )}
          {panel === "devices" && (
            <DevicesPanel devices={boot.devices} provider={boot.provider} serverUrl={location.origin} onClose={() => setPanel(null)} onChanged={() => void refresh()} toast={toast} />
          )}
          {panel === "routines" && (
            <RoutinesPanel routines={boot.routines} onClose={() => setPanel(null)} onChanged={() => void refresh()} toast={toast} />
          )}
          {panel === "modules" && (
            <ModulesPanel items={boot.moduleItems} reminders={boot.reminders} routines={boot.routines} onClose={() => setPanel(null)} onChanged={() => void refresh()} toast={toast} />
          )}
          {panel === "settings" && (
            <SettingsPanel settings={boot.settings} provider={boot.provider} onClose={() => setPanel(null)} onChanged={() => void refresh()} onSignOut={signOut} toast={toast} />
          )}
          {panel === "audit" && <AuditPanel entries={boot.audit} onClose={() => setPanel(null)} />}
          {panel === "conversations" && (
            <ConversationsPanel
              conversations={boot.conversations}
              currentId={conversationId}
              onSelect={(id) => void openConversation(id)}
              onNew={startNewConversation}
              onClose={() => setPanel(null)}
              onChanged={() => void refresh()}
              toast={toast}
            />
          )}
        </main>

        {menuOpen && (
          <div
            className="drawer-scrim"
            onMouseDown={(event) => event.target === event.currentTarget && setMenuOpen(false)}
          >
            <aside className="menu-drawer" role="dialog" aria-modal="true" aria-label="Menu">
              <div className="drawer-head">
                <span className="drawer-title">AELI</span>
                <button className="icon-btn" onClick={() => setMenuOpen(false)} aria-label="Close menu">
                  <IconClose size={16} />
                </button>
              </div>

              <nav className="drawer-nav" aria-label="Panels">
                <button className={`drawer-item ${panel === "access" ? "active" : ""}`} onClick={() => openPanel("access")}>
                  <IconLock size={17} />
                  <span>Access</span>
                </button>
                <button className={`drawer-item ${panel === "conversations" ? "active" : ""}`} onClick={() => openPanel("conversations")}>
                  <IconChat size={17} />
                  <span>Chats</span>
                </button>
                <button className={`drawer-item ${panel === "memory" ? "active" : ""}`} onClick={() => openPanel("memory")}>
                  <IconMemory size={17} />
                  <span>Memory</span>
                </button>
                <button className={`drawer-item ${panel === "devices" ? "active" : ""}`} onClick={() => openPanel("devices")}>
                  <IconChip size={17} />
                  <span>Devices</span>
                </button>
                <button className={`drawer-item ${panel === "routines" ? "active" : ""}`} onClick={() => openPanel("routines")}>
                  <IconLayers size={17} />
                  <span>Auto</span>
                </button>
                <button className={`drawer-item ${panel === "modules" ? "active" : ""}`} onClick={() => openPanel("modules")}>
                  <IconGrid size={17} />
                  <span>Modules</span>
                </button>
                <button className={`drawer-item ${panel === "audit" ? "active" : ""}`} onClick={() => openPanel("audit")}>
                  <IconShield size={17} />
                  <span>Log</span>
                </button>
                <button className={`drawer-item ${panel === "settings" ? "active" : ""}`} onClick={() => openPanel("settings")}>
                  <IconGear size={17} />
                  <span>Config</span>
                </button>
              </nav>

              <div className="drawer-divider" />

              <button className="drawer-item drawer-new" onClick={startNewConversation}>
                <span className="drawer-plus">+</span>
                <span>New conversation</span>
              </button>
            </aside>
          </div>
        )}
      </div>

      <div className="toast-stack">
        {toasts.map((t) => (
          <div className={`toast ${t.kind === "ok" ? "ok" : t.kind === "error" ? "error" : ""}`} key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}

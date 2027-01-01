import { appendMessage, ensureConversation, recentMessages, updateMessage } from "../conversations.ts";
import { getSettings } from "../settings.ts";
import { TOOLS, executeTool, localCommand, toolsForLlm } from "../tools.ts";
import { addPending } from "../actions.ts";
import { audit } from "../audit.ts";
import { onlineDesktop } from "../devices/hub.ts";
import { screenContextText } from "../screen.ts";
import { analysisPrompt, needsAnalysis, systemPrompt, timeNote } from "./persona.ts";
import { complete, providerInfo, streamChat, type ChatMessage } from "./provider.ts";
import { replyLanguage, type ReplyLang } from "../language.ts";
import { runSettingsCommand } from "../settings-commands.ts";
import { findSettingDef, formatSettingValue, parseSettingValue, settingNeedsConfirmation } from "../settings-registry.ts";

export type TurnEvent =
  | { type: "meta"; conversationId: string; messageId: string; lang: ReplyLang }
  | { type: "lang"; lang: ReplyLang }
  | { type: "state"; state: "thinking" | "executing" | "analysing" }
  | { type: "token"; text: string }
  | { type: "tool"; name: string; ok: boolean; summary: string; data?: unknown }
  | { type: "confirm"; action: { id: string; tool: string; summary: string; args: Record<string, unknown> } }
  | { type: "done"; messageId: string; text: string }
  | { type: "error"; message: string };

const MAX_TOOL_ROUNDS = 5;

/** Turns that are running on the server, so Stop can really stop them. */
const activeTurns = new Map<string, AbortController>();

/** Stop the turn for one conversation. Returns false when nothing was running. */
export function stopTurn(conversationId: string): boolean {
  const controller = activeTurns.get(conversationId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export async function* runTurn(input: {
  conversationId?: string | null;
  text: string;
  actor?: string;
  /** Aborted when the browser closes the answer stream. */
  signal?: AbortSignal;
}): AsyncGenerator<TurnEvent> {
  const conversationId = ensureConversation(input.conversationId);
  const local = new AbortController();
  const onAbort = () => local.abort();
  input.signal?.addEventListener("abort", onAbort);
  activeTurns.set(conversationId, local);
  try {
    yield* turnBody({ conversationId, text: input.text, stopped: local.signal });
  } finally {
    input.signal?.removeEventListener("abort", onAbort);
    if (activeTurns.get(conversationId) === local) activeTurns.delete(conversationId);
  }
}

async function* turnBody(input: {
  conversationId: string;
  text: string;
  stopped: AbortSignal;
}): AsyncGenerator<TurnEvent> {
  const settings = getSettings();
  const conversationId = input.conversationId;
  appendMessage(conversationId, "user", input.text);
  const assistantId = appendMessage(conversationId, "assistant", "", { streaming: true });
  const turnLang = replyLanguage(settings, input.text);
  yield { type: "meta", conversationId, messageId: assistantId, lang: turnLang };

  const stopped = input.stopped;
  const finishStopped = (textSoFar: string) => {
    audit("aeli", "chat.stopped", { conversationId, chars: textSoFar.length });
    updateMessage(assistantId, textSoFar, { stopped: true, tools: [] });
  };

  const info = providerInfo();
  const desktopAvailable = onlineDesktop() !== null;

  if (stopped.aborted) {
    finishStopped("");
    return;
  }

  // A spoken settings command changes the real settings store before the model
  // is asked anything. It works with no model connected and is not passed to
  // the model, so the model cannot misread or skip it.
  const settingsCommand = await runSettingsCommand(input.text);
  if (settingsCommand) {
    const tools = [{ name: "change_setting", ok: settingsCommand.ok, summary: settingsCommand.summary }];
    yield { type: "tool", name: "change_setting", ok: settingsCommand.ok, summary: settingsCommand.summary };
    yield { type: "lang", lang: settingsCommand.lang };
    yield { type: "token", text: settingsCommand.reply };
    audit("aeli", "chat.settings", { ok: settingsCommand.ok, summary: settingsCommand.summary }, settingsCommand.ok ? "ok" : "error");
    updateMessage(assistantId, settingsCommand.reply, { tools });
    yield { type: "done", messageId: assistantId, text: settingsCommand.reply };
    return;
  }

  if (!info.configured) {
    yield* offlineTurn(conversationId, assistantId, input.text);
    return;
  }

  // A long history makes every answer slower, because the model reads all of it
  // first. Ten turns and a length cap keep the wait short.
  const history: ChatMessage[] = [
    { role: "system", content: systemPrompt(settings, input.text) },
    ...recentMessages(conversationId, 10)
      .filter((m) => m.role === "user" || m.role === "assistant")
      .filter((m) => m.id !== assistantId && m.content.trim().length > 0)
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content.length > 900 ? `${m.content.slice(0, 900)} …` : m.content,
      })),
  ];

  // Fresh, owner-authorized screen context, when one exists. It is a past
  // capture with a time stamp and an expiry, never a live view.
  const screenContext = screenContextText();
  if (screenContext) {
    history.splice(1, 0, { role: "system", content: screenContext });
  }

  // Short styles stop the model sooner, so the reply ends sooner.
  const maxTokens = settings.responseStyle === "brief" ? 400 : settings.responseStyle === "detailed" ? 1600 : 800;

  // Give the model the live time in the last sentence. The system prompt stays
  // the same, so a local model can reuse its cache and answer fast.
  const last = history[history.length - 1];
  if (last && last.role === "user") last.content = `${last.content}\n\n${timeNote()}`;

  // Real, extra analysis for complex detailed-mode questions. Not a fake delay.
  // Skip it on any free, keyless lane (a second full pass doubles the wait) and on
  // a local model (a second pass doubles the wait on the CPU). A paid key keeps it.
  const skipAnalysis = info.throttled || info.keyless || info.local;
  if (!skipAnalysis && needsAnalysis(input.text, settings.responseStyle)) {
    yield { type: "state", state: "analysing" };
    const analysis = await complete([
      { role: "system", content: "You are AELI's reasoning module. Be brief, concrete and critical. No filler." },
      { role: "user", content: analysisPrompt(input.text) },
    ], 500, undefined, stopped);
    if (analysis.trim()) {
      history.splice(1, 0, {
        role: "system",
        content: `Your private analysis of the current question (do not quote it back; use it to answer well):\n${analysis.trim()}`,
      });
    }
  }

  const tools = toolsForLlm(desktopAvailable);
  let full = "";
  const usedTools: Array<{ name: string; ok: boolean; summary: string }> = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (stopped.aborted) {
      finishStopped(full);
      return;
    }
    yield { type: "state", state: "thinking" };
    let assistantText = "";
    let calls: Array<{ id: string; name: string; arguments: string }> = [];
    let failed: string | null = null;

    for await (const event of streamChat(history, tools, undefined, stopped, maxTokens)) {
      if (event.type === "text") {
        assistantText += event.delta;
        full += event.delta;
        yield { type: "token", text: event.delta };
      } else if (event.type === "tool_calls") {
        calls = event.calls;
      } else if (event.type === "error") {
        failed = event.message;
        break;
      }
    }

    if (stopped.aborted) {
      finishStopped(full);
      return;
    }

    if (failed) {
      const message =
        failed === "no_model"
          ? "No reasoning model is connected."
          : `I could not reach the reasoning model. ${failed}`;
      const note = full.trim() ? "" : message;
      if (note) {
        full += note;
        yield { type: "token", text: note };
      }
      audit("aeli", "chat.error", { failed }, "error");
      break;
    }

    if (calls.length === 0) break;

    history.push({
      role: "assistant",
      content: assistantText || null,
      tool_calls: calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: c.arguments } })),
    });

    let needsStop = false;
    for (const call of calls) {
      const def = TOOLS.find((t) => t.name === call.name);
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
      } catch {
        args = {};
      }

      if (def?.risk === "destructive" || def?.confirm === true) {
        const label = String(args.target ?? args.path ?? args.url ?? args.phone ?? "the laptop").slice(0, 80);
        const summary =
          call.name === "open_path"
            ? `Open ${label}`
            : call.name === "send_whatsapp"
              ? `Send a WhatsApp message to ${label}`
              : call.name === "type_text"
                ? "Type text into the front window"
                : call.name === "press_keys"
                  ? `Press ${String(args.keys ?? "a key")} in the front window`
                  : `Run ${call.name} on ${label}`;
        const pending = addPending(call.name, args, summary, "destructive");
        yield { type: "confirm", action: { id: pending.id, tool: pending.tool, summary: pending.summary, args: pending.args } };
        history.push({ role: "tool", tool_call_id: call.id, content: "Waiting for the owner to confirm. Do not claim it executed." });
        needsStop = true;
        continue;
      }

      // Some settings need the owner's explicit yes: screen awareness on,
      // startup with Windows and the access switches.
      if (call.name === "change_setting") {
        const settingDef = findSettingDef(String(args.setting ?? ""));
        const parsed = settingDef ? parseSettingValue(settingDef, args.value) : null;
        if (settingDef && parsed?.ok && settingNeedsConfirmation(settingDef, parsed.value)) {
          const shown = formatSettingValue(settingDef, parsed.value);
          const summary = `${settingDef.label}: ${shown}`;
          const pending = addPending(call.name, args, summary, "sensitive");
          yield { type: "confirm", action: { id: pending.id, tool: pending.tool, summary: pending.summary, args: pending.args } };
          history.push({ role: "tool", tool_call_id: call.id, content: "Waiting for the owner to confirm. Do not claim it changed." });
          needsStop = true;
          continue;
        }
      }

      if (stopped.aborted) {
        finishStopped(full);
        return;
      }
      yield { type: "state", state: "executing" };
      const outcome = await executeTool(call.name, args, { confirmed: true });
      usedTools.push({ name: call.name, ok: outcome.ok, summary: outcome.summary });
      yield { type: "tool", name: call.name, ok: outcome.ok, summary: outcome.summary, data: outcome.data };
      history.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({ ok: outcome.ok, result: outcome.summary, data: outcome.data ?? null }).slice(0, 4000),
      });
    }

    if (needsStop) break;
  }

  if (stopped.aborted) {
    finishStopped(full);
    return;
  }

  if (!full.trim()) {
    const fallback = usedTools.length
      ? usedTools.map((t) => t.summary).join(" ")
      : "I do not have a useful answer for that.";
    full = fallback;
    yield { type: "token", text: fallback };
  }

  audit("aeli", "chat.reply", { conversationId, tools: usedTools.length });
  updateMessage(assistantId, full, { tools: usedTools });
  yield { type: "done", messageId: assistantId, text: full };
}

/** No model connected: run real local actions, and say honestly what cannot be done. */
async function* offlineTurn(conversationId: string, assistantId: string, text: string): AsyncGenerator<TurnEvent> {
  yield { type: "state", state: "executing" };
  let reply = "";
  let result: Awaited<ReturnType<typeof localCommand>> = null;
  try {
    result = await localCommand(text);
  } catch (err) {
    reply = `The action failed: ${(err as Error).message}`;
  }

  if (result) {
    yield { type: "tool", name: "local_action", ok: result.ok, summary: result.summary, data: result.data };
    reply = result.summary;
  } else if (!reply) {
    reply =
      "No reasoning model is connected, so I cannot think through that request yet. I can still run device and memory commands. " +
      "To turn on reasoning, add a model key to the .env file and restart me.";
  }

  yield { type: "token", text: reply };
  updateMessage(assistantId, reply, { offline: true, tools: result ? [{ name: "local_action", ok: result.ok, summary: result.summary }] : [] });
  yield { type: "done", messageId: assistantId, text: reply };
}

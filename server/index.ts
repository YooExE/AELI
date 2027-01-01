import { HOST, IS_PROD, PORT, ROOT, WEB_DIST, llmConfig } from "./config.ts";
import { existsSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import {
  checkDeviceToken,
  checkSession,
  createOwner,
  createPairingCode,
  createSession,
  getOwner,
  listDevices,
  ownerExists,
  redeemPairingCode,
  revokeDevice,
  revokeSession,
  verifyOwner,
  type Owner,
} from "./auth.ts";
import { audit, listAudit } from "./audit.ts";
import {
  clearAllConversations,
  createConversation,
  deleteConversation,
  ensureConversation,
  getMessages,
  listConversations,
} from "./conversations.ts";
import { addMemory, deleteMemory, ensureIdentity, listMemories, updateMemory } from "./memory.ts";
import { desktopSettings, getSettings } from "./settings.ts";
import { applySettingsPatch } from "./settings-registry.ts";
import { replyLanguage, type ReplyLang } from "./language.ts";
import { TtsError, listElevenVoices, synthesize, ttsInfo } from "./tts.ts";
import { captureAndAnalyze, clearScreenContext, currentScreenStatus, screenAllowed } from "./screen.ts";
import { visionInfo } from "./ai/vision.ts";
import { runTurn, stopTurn } from "./ai/chat.ts";
import { IS_PACKAGED } from "./runtime.ts";
import { providerInfo } from "./ai/provider.ts";
import { ensureLocalEngine } from "./ai/local-engine.ts";
import { TOOLS, executeTool } from "./tools.ts";
import { addPending, listPending, peekPending, takePending } from "./actions.ts";
import { broadcast, callDevice, deviceSummary, logDeviceAction, registerSocket, resolveDeviceResult, unregisterSocket, type WsData } from "./devices/hub.ts";
import { deleteRoutine, listRoutines, runRoutine, saveRoutine } from "./automation.ts";
import { addModuleItem, deleteModuleItem, listModuleItems, updateModuleItem } from "./modules.ts";
import { db } from "./db.ts";

const ALLOWED_ORIGIN = (origin: string | null): string => {
  if (!origin) return "*";
  try {
    const url = new URL(origin);
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return origin;
  } catch {
    /* ignore */
  }
  return "null";
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}

async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

function bearer(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return null;
  return header.slice(7);
}

async function requireOwner(req: Request): Promise<Owner | null> {
  return checkSession(bearer(req));
}

const loginAttempts = new Map<string, { count: number; reset: number }>();

function rateLimited(key: string, limit = 8, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.reset < now) {
    loginAttempts.set(key, { count: 1, reset: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

function sseStream(gen: AsyncGenerator<unknown>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      try {
        for await (const event of gen) send(event);
      } catch (err) {
        send({ type: "error", message: (err as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

const server = Bun.serve<WsData>({
  port: PORT,
  hostname: HOST,
  // A slow model can think for more than 10 seconds with nothing to send.
  // The default idle timeout would cut the answer stream. 0 turns it off.
  idleTimeout: 0,
  async fetch(req, srv) {
    const url = new URL(req.url);
    const path = url.pathname;
    const origin = ALLOWED_ORIGIN(req.headers.get("origin"));

    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Headers": "authorization, content-type",
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
          Vary: "Origin",
        },
      });
    }

    // ---------- WebSocket: owner UI and paired devices ----------
    if (path === "/ws") {
      const token = url.searchParams.get("token");
      const role = url.searchParams.get("role") === "device" ? "device" : "owner";
      if (role === "device") {
        const device = await checkDeviceToken(token);
        if (!device) return fail("Invalid device token.", 401);
        const upgraded = srv.upgrade(req, {
          data: { role: "device", deviceId: device.deviceId, socketId: crypto.randomUUID() },
        });
        return upgraded ? undefined : fail("Upgrade failed.", 400);
      }
      const owner = await checkSession(token);
      if (!owner) return fail("Invalid session.", 401);
      const upgraded = srv.upgrade(req, { data: { role: "owner", socketId: crypto.randomUUID() } });
      return upgraded ? undefined : fail("Upgrade failed.", 400);
    }

    if (!path.startsWith("/api/")) {
      return serveStatic(path);
    }

    // ---------- Public endpoints ----------
    if (path === "/api/status" && req.method === "GET") {
      return json({
        aeli: "ready",
        ownerExists: ownerExists(),
        provider: providerInfo(),
        version: "1.2.0",
      }, 200, { "Access-Control-Allow-Origin": origin });
    }

    if (path === "/api/setup" && req.method === "POST") {
      const input = await body<{ username?: string; password?: string }>(req);
      if (ownerExists()) return fail("An owner account already exists.", 409);
      try {
        await createOwner(String(input.username ?? ""), String(input.password ?? ""));
        const owner = getOwner()!;
        const token = await createSession(owner.id);
        return json({ token, username: owner.username });
      } catch (err) {
        return fail((err as Error).message);
      }
    }

    if (path === "/api/login" && req.method === "POST") {
      const ip = req.headers.get("x-forwarded-for") ?? "local";
      if (rateLimited(ip)) return fail("Too many attempts. Wait a minute.", 429);
      const input = await body<{ username?: string; password?: string }>(req);
      const owner = await verifyOwner(String(input.username ?? ""), String(input.password ?? ""));
      if (!owner) {
        audit("anonymous", "auth.login", { ok: false }, "denied");
        return fail("Wrong username or password.", 401);
      }
      audit(owner.username, "auth.login", { ok: true });
      return json({ token: await createSession(owner.id), username: owner.username });
    }

    if (path === "/api/pair" && req.method === "POST") {
      const ip = req.headers.get("x-forwarded-for") ?? "local";
      if (rateLimited(`pair:${ip}`, 10)) return fail("Too many pairing attempts.", 429);
      const input = await body<{ code?: string; name?: string; platform?: string }>(req);
      try {
        const paired = await redeemPairingCode(String(input.code ?? ""), String(input.name ?? "Companion"), String(input.platform ?? "unknown"));
        return json(paired);
      } catch (err) {
        audit("anonymous", "device.pair", { ok: false }, "denied");
        return fail((err as Error).message, 400);
      }
    }

    // ---------- Authenticated endpoints ----------
    const owner = await requireOwner(req);
    if (!owner) return fail("Not signed in.", 401);

    if (path === "/api/logout" && req.method === "POST") {
      const token = bearer(req);
      if (token) await revokeSession(token);
      return json({ ok: true });
    }

    if (path === "/api/bootstrap" && req.method === "GET") {
      return json({
        owner: owner.username,
        settings: getSettings(),
        provider: providerInfo(),
        devices: deviceSummary(),
        pending: listPending(),
        conversations: listConversations(),
        memories: listMemories(),
        routines: listRoutines(),
        reminders: db.query("SELECT * FROM reminders WHERE done = 0 ORDER BY due_at IS NULL, due_at").all(),
        moduleItems: listModuleItems(),
        audit: listAudit(60),
        capabilities: { desktopTools: TOOLS.filter((t) => t.device).map((t) => t.name) },
        screen: currentScreenStatus(),
        vision: visionInfo(),
        tts: ttsInfo(),
      });
    }

    if (path === "/api/chat" && req.method === "POST") {
      const input = await body<{ text?: string; conversationId?: string | null }>(req);
      const text = String(input.text ?? "").trim();
      if (!text) return fail("Empty message.");
      if (text.length > 8000) return fail("Message is too long.");
      return sseStream(runTurn({ conversationId: input.conversationId ?? null, text, signal: req.signal }));
    }

    // Stop is a real stop: the turn, and any device action it has not started yet.
    if (path === "/api/stop" && req.method === "POST") {
      const input = await body<{ conversationId?: string }>(req);
      const conversationId = String(input.conversationId ?? "");
      const stopped = conversationId ? stopTurn(conversationId) : false;
      if (stopped) audit(owner.username, "chat.stop", { conversationId });
      return json({ ok: true, stopped });
    }

    if (path === "/api/settings" && req.method === "GET") return json(getSettings());
    if (path === "/api/settings" && req.method === "PATCH") {
      const patch = await body<Record<string, unknown>>(req);
      // Same store as the voice settings tool. Audit and companion updates
      // happen in one place.
      const settings = applySettingsPatch(patch, owner.username);
      return json(settings);
    }

    // ---------- Speech output (ElevenLabs when a key is set) ----------
    if (path === "/api/tts" && req.method === "GET") return json(ttsInfo());
    if (path === "/api/tts/voices" && req.method === "GET") {
      if (!ttsInfo().configured) return fail("ElevenLabs is not set up. Add ELEVENLABS_API_KEY to .env and restart AELI.", 503);
      try {
        return json({ voices: await listElevenVoices() });
      } catch (err) {
        return fail((err as Error).message, err instanceof TtsError ? err.status : 502);
      }
    }
    if (path === "/api/tts" && req.method === "POST") {
      if (!ttsInfo().configured) {
        return fail("ElevenLabs is not set up. Add ELEVENLABS_API_KEY to .env and restart AELI. The browser uses local voices meanwhile.", 503);
      }
      const input = await body<{ text?: string; lang?: string }>(req);
      const text = String(input.text ?? "").trim();
      if (!text) return fail("There is no text to speak.");
      if (text.length > 6000) return fail("The text is too long to speak.");
      const requested = String(input.lang ?? "");
      const lang: ReplyLang = requested === "en" || requested === "hi" || requested === "hi-en" ? requested : replyLanguage(getSettings(), "");
      try {
        const speech = await synthesize(text, lang);
        return new Response(speech.audio, {
          headers: { "Content-Type": speech.contentType, "Cache-Control": "no-store" },
        });
      } catch (err) {
        const status = err instanceof TtsError ? err.status : 502;
        audit(owner.username, "tts.error", { status }, "error");
        return fail((err as Error).message, status >= 400 && status < 600 ? status : 502);
      }
    }

    if (path === "/api/conversations" && req.method === "GET") return json(listConversations());
    if (path === "/api/conversations" && req.method === "POST") return json({ id: createConversation() });
    if (path.startsWith("/api/conversations/") && req.method === "GET") {
      const cid = path.split("/")[3] ?? "";
      return json({ id: ensureConversation(cid), messages: getMessages(cid) });
    }
    if (path.startsWith("/api/conversations/") && req.method === "DELETE") {
      deleteConversation(path.split("/")[3] ?? "");
      return json({ ok: true });
    }
    if (path === "/api/conversations/clear" && req.method === "POST") {
      clearAllConversations();
      audit(owner.username, "conversations.clear", {});
      return json({ ok: true });
    }

    if (path === "/api/memories" && req.method === "GET") return json(listMemories(url.searchParams.get("category") ?? undefined));
    if (path === "/api/memories" && req.method === "POST") {
      const input = await body<{ category?: string; content?: string; force?: boolean }>(req);
      try {
        return json(addMemory(String(input.category ?? "preferences"), String(input.content ?? ""), "owner", { force: input.force === true }));
      } catch (err) {
        return fail((err as Error).message);
      }
    }
    if (path.startsWith("/api/memories/") && req.method === "PATCH") {
      const mid = path.split("/")[3] ?? "";
      return json(updateMemory(mid, await body(req)));
    }
    if (path.startsWith("/api/memories/") && req.method === "DELETE") {
      return json({ ok: deleteMemory(path.split("/")[3] ?? "") });
    }

    if (path === "/api/devices" && req.method === "GET") return json(deviceSummary());
    if (path === "/api/devices/pairing-code" && req.method === "POST") return json(createPairingCode());
    if (path.startsWith("/api/devices/") && req.method === "DELETE") {
      const id = path.split("/")[3] ?? "";
      revokeDevice(id);
      return json({ ok: true });
    }
    if (path === "/api/devices/command" && req.method === "POST") {
      const input = await body<{ deviceId?: string; action?: string; args?: Record<string, unknown> }>(req);
      return json(await callDevice(String(input.deviceId ?? ""), String(input.action ?? ""), input.args ?? {}));
    }

    if (path === "/api/actions" && req.method === "GET") return json(listPending());
    if (path.startsWith("/api/actions/") && req.method === "POST") {
      const parts = path.split("/");
      const actionId = parts[3] ?? "";
      const verb = parts[4] ?? "";
      if (verb === "cancel") {
        const action = takePending(actionId);
        audit(owner.username, "action.cancel", { action: action?.tool ?? actionId }, "denied");
        return json({ ok: true });
      }
      if (verb === "confirm") {
        const action = takePending(actionId);
        if (!action) return fail("This request expired or was already handled.", 410);
        const outcome = await executeTool(action.tool, action.args, { confirmed: true });
        audit(owner.username, "action.confirm", { tool: action.tool, ok: outcome.ok }, outcome.ok ? "ok" : "error");
        return json(outcome);
      }
      return fail("Unknown action.", 404);
    }

    if (path === "/api/routines" && req.method === "GET") return json(listRoutines());
    if (path === "/api/routines" && req.method === "POST") {
      try {
        return json(saveRoutine(await body(req)));
      } catch (err) {
        return fail((err as Error).message);
      }
    }
    if (path.startsWith("/api/routines/") && req.method === "POST" && path.endsWith("/run")) {
      const rid = path.split("/")[3] ?? "";
      return json(await runRoutine(rid));
    }
    if (path.startsWith("/api/routines/") && req.method === "DELETE") {
      deleteRoutine(path.split("/")[3] ?? "");
      return json({ ok: true });
    }

    if (path === "/api/module-items" && req.method === "GET") return json(listModuleItems(url.searchParams.get("module") ?? undefined));
    if (path === "/api/module-items" && req.method === "POST") {
      try {
        return json(addModuleItem(await body(req)));
      } catch (err) {
        return fail((err as Error).message);
      }
    }
    if (path.startsWith("/api/module-items/") && req.method === "PATCH") {
      return json(updateModuleItem(path.split("/")[3] ?? "", await body(req)));
    }
    if (path.startsWith("/api/module-items/") && req.method === "DELETE") {
      deleteModuleItem(path.split("/")[3] ?? "");
      return json({ ok: true });
    }

    // ---------- Screen awareness (owner-initiated only) ----------
    if (path === "/api/screen/status" && req.method === "GET") {
      return json({ allowed: screenAllowed(), status: currentScreenStatus(), vision: visionInfo() });
    }
    if (path === "/api/screen/capture" && req.method === "POST") {
      if (!screenAllowed()) {
        return fail("Screen awareness is off. Turn it on in Settings, section Desktop and Screen Awareness.", 403);
      }
      const input = await body<{ imageDataUrl?: string; mode?: string; width?: number; height?: number }>(req);
      const outcome = await captureAndAnalyze({
        imageDataUrl: String(input.imageDataUrl ?? ""),
        mode: input.mode,
        source: "browser",
        width: input.width,
        height: input.height,
      });
      return json(outcome, outcome.ok ? 200 : outcome.error?.startsWith("Screen awareness is off") ? 403 : 422);
    }
    if (path === "/api/screen/clear" && req.method === "POST") {
      clearScreenContext();
      audit(owner.username, "screen.clear", {});
      return json({ ok: true, status: currentScreenStatus() });
    }

    if (path === "/api/tools" && req.method === "GET") return json(TOOLS);
    if (path === "/api/audit" && req.method === "GET") return json(listAudit(300));

    if (path === "/api/export" && req.method === "GET") {
      audit(owner.username, "data.export", {});
      return json(
        {
          exportedAt: new Date().toISOString(),
          owner: owner.username,
          settings: getSettings(),
          conversations: listConversations().map((c) => ({ ...c, messages: getMessages(c.id) })),
          memories: listMemories(),
          routines: listRoutines(),
          moduleItems: listModuleItems(),
          reminders: db.query("SELECT * FROM reminders").all(),
          audit: listAudit(1000),
        },
        200,
        { "Content-Disposition": 'attachment; filename="aeli-export.json"' },
      );
    }

    if (path === "/api/data/clear" && req.method === "POST") {
      const input = await body<{ target?: string }>(req);
      if (input.target === "conversations") clearAllConversations();
      if (input.target === "memories") db.query("DELETE FROM memories").run();
      if (input.target === "all") {
        clearAllConversations();
        db.query("DELETE FROM memories").run();
        db.query("DELETE FROM reminders").run();
        db.query("DELETE FROM module_items").run();
      }
      audit(owner.username, "data.clear", { target: input.target });
      return json({ ok: true });
    }

    return fail("Not found.", 404);
  },

  websocket: {
    open(socket) {
      registerSocket(socket, socket.data);
    },
    message(socket, raw) {
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const data = socket.data;
      if (data.role === "device") {
        if (msg.type === "hello") {
          db.query("UPDATE devices SET status = 'online', last_seen = ?, capabilities = ? WHERE id = ?").run(
            Date.now(),
            JSON.stringify(msg.capabilities ?? {}),
            data.deviceId ?? "",
          );
          socket.send(JSON.stringify({ type: "welcome", deviceId: data.deviceId }));
          // Send the current floating-window and shortcut preferences.
          socket.send(JSON.stringify({ type: "configure", settings: desktopSettings() }));
          broadcast({ type: "devices.changed" }, "owner");
        } else if (msg.type === "event") {
          // Companion shortcut or floating window asked for something.
          const name = String(msg.name ?? "");
          if (name === "listen" || name === "stop") {
            broadcast({ type: "companion." + name }, "owner");
          }
        } else if (msg.type === "screen.capture") {
          // The companion captured one screenshot on the owner's command.
          const deviceId = data.deviceId ?? "device";
          void (async () => {
            if (!screenAllowed()) {
              broadcast(
                { type: "screen.blocked", error: "Screen awareness is off. Turn it on in Settings, section Desktop and Screen Awareness." },
                "owner",
              );
              return;
            }
            const outcome = await captureAndAnalyze({
              imageDataUrl: String(msg.imageDataUrl ?? ""),
              mode: String(msg.mode ?? "full"),
              source: "companion",
              width: Number(msg.width) || 0,
              height: Number(msg.height) || 0,
            }).catch((err) => ({ ok: false, status: currentScreenStatus(), error: (err as Error).message }));
            if (outcome.ok) {
              logDeviceAction(deviceId, "screen_capture", { mode: msg.mode }, { ok: true, summary: "Screen captured for analysis." });
              broadcast({ type: "screen.updated", status: outcome.status, autoAsk: true }, "owner");
            } else {
              broadcast({ type: "screen.blocked", error: outcome.error ?? "I could not read the screen." }, "owner");
            }
          })();
        } else if (msg.type === "result" && typeof msg.callId === "string") {
          const result = {
            ok: Boolean(msg.ok),
            summary: String(msg.summary ?? ""),
            data: msg.data,
            error: msg.error,
          };
          resolveDeviceResult(msg.callId, result);
          logDeviceAction(data.deviceId ?? "device", String(msg.action ?? "result"), msg.args, result);
        } else if (msg.type === "status") {
          logDeviceAction(data.deviceId ?? "device", "status", msg, { ok: true, summary: "status" });
        }
        return;
      }
      if (msg.type === "ping") socket.send(JSON.stringify({ type: "pong" }));
    },
    close(socket) {
      unregisterSocket(socket);
    },
  },
});

function serveStatic(path: string): Response {
  if (!existsSync(WEB_DIST)) {
    return new Response(
      IS_PROD || IS_PACKAGED
        ? "The interface files are missing. Keep the web folder next to AELI.exe."
        : "AELI API is running. Open the Vite dev server at http://127.0.0.1:5173 (or run bun run dev).",
      { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
  const rel = path === "/" ? "/index.html" : path;
  const filePath = normalize(join(WEB_DIST, rel));
  if (!filePath.startsWith(normalize(WEB_DIST))) return new Response("Forbidden", { status: 403 });
  const file = Bun.file(filePath);
  if (existsSync(filePath)) {
    return new Response(file, { headers: { "Cache-Control": rel === "/index.html" ? "no-store" : "public, max-age=31536000, immutable" } });
  }
  // A missing script or style must be a real 404, not the HTML page.
  if (path.startsWith("/assets/")) return new Response("Not found", { status: 404 });
  return new Response(Bun.file(join(WEB_DIST, "index.html")), { headers: { "Content-Type": "text/html" } });
}

// Bootstrap the owner account from .env when provided.
if (!ownerExists() && process.env.AELI_OWNER_USERNAME && process.env.AELI_OWNER_PASSWORD) {
  createOwner(process.env.AELI_OWNER_USERNAME, process.env.AELI_OWNER_PASSWORD).catch((err) =>
    console.error("Could not create the owner account:", err.message),
  );
}

// AELI must know who created her, from the first start.
ensureIdentity();

// With a local model, start the engine (Ollama) if it is not running.
// It is not an error when it is missing: the provider then uses its fallback.
void ensureLocalEngine().then((up) => {
  if (!up && llmConfig().local) console.log("  local engine: not running (fallback in use)");
});

console.log("");
console.log("  A E L I   core online");
const openHost = HOST === "0.0.0.0" ? "127.0.0.1" : HOST;
console.log(`  interface: http://${openHost}:${PORT}`);
console.log(`  model:     ${llmConfig().configured ? `${llmConfig().provider} / ${llmConfig().model}` : "not connected (device and memory actions only)"}`);
console.log(`  folder:    ${ROOT}`);
console.log("");
if (IS_PACKAGED) console.log("  Keep this window open. Close it to stop AELI.");

// A packaged app opens the browser by itself, so one double click is enough.
if (IS_PACKAGED && process.platform === "win32" && process.env.AELI_NO_BROWSER !== "1") {
  setTimeout(() => {
    try {
      Bun.spawn(["cmd", "/c", "start", "", `http://${openHost}:${PORT}`], {
        stdout: "ignore",
        stderr: "ignore",
      });
    } catch {
      /* The owner can open the address by hand. */
    }
  }, 900);
}

#!/usr/bin/env bun
/**
 * AELI Windows companion.
 *
 * Pairs with the AELI core using a six digit code, then stays connected over
 * WebSocket and executes the actions it is asked to run. It has a fixed action
 * allowlist and never executes arbitrary shell text from the network.
 *
 * It also runs the optional AELI floating window (always on top, tray icon,
 * global shortcuts). The window is off until the owner turns it on in
 * Settings, section Desktop and Screen Awareness.
 *
 * Usage:
 *   bun run companion/index.ts --server http://127.0.0.1:8787 --code 123456
 *   bun run companion/index.ts --probe
 */
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { capabilities, captureImage, dispatch } from "./win.ts";
import { BASE_DIR, IS_PACKAGED } from "../server/runtime.ts";

const DATA_DIR = join(BASE_DIR, "data");
const CONFIG = join(DATA_DIR, "companion.json");
const PS_DIR = process.env.AELI_PS_DIR || join(BASE_DIR, "companion", "ps");

interface DesktopPrefs {
  floating: boolean;
  alwaysOnTop: boolean;
  shortcuts: { toggle: string; listen: string; capture: string };
  startWithWindows: boolean;
  captureMode: string;
}

const DEFAULT_PREFS: DesktopPrefs = {
  floating: false,
  alwaysOnTop: true,
  shortcuts: { toggle: "Ctrl+Shift+Space", listen: "Ctrl+Shift+A", capture: "Ctrl+Shift+S" },
  startWithWindows: false,
  captureMode: "full",
};

interface CompanionConfig {
  server: string;
  deviceId: string;
  token: string;
  name: string;
  prefs?: DesktopPrefs;
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function loadConfig(): CompanionConfig | null {
  if (!existsSync(CONFIG)) return null;
  try {
    return JSON.parse(readFileSync(CONFIG, "utf8")) as CompanionConfig;
  } catch {
    return null;
  }
}

function saveConfig(cfg: CompanionConfig): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
}

function normalizeServer(raw: string): string {
  const url = new URL(raw);
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) throw new Error("Unsupported server protocol.");
  return `${url.protocol === "https:" || url.protocol === "wss:" ? "https" : "http"}://${url.host}`;
}

async function pair(server: string, code: string, name: string): Promise<CompanionConfig> {
  const caps = await capabilities();
  const res = await fetch(`${server}/api/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, name, platform: "windows", capabilities: caps }),
  });
  const data = (await res.json()) as { deviceId?: string; token?: string; error?: string };
  if (!res.ok || !data.token || !data.deviceId) throw new Error(data.error ?? "Pairing failed.");
  const cfg: CompanionConfig = { server, deviceId: data.deviceId, token: data.token, name };
  saveConfig(cfg);
  return cfg;
}

// ---------- floating window ----------

let floatProc: ReturnType<typeof Bun.spawn> | null = null;
let activeSocket: WebSocket | null = null;
let prefs: DesktopPrefs = { ...DEFAULT_PREFS };
let eventUrl = "";
let eventServer: ReturnType<typeof Bun.serve> | null = null;

function stopFloatingWindow(): void {
  if (floatProc) {
    try {
      floatProc.kill();
    } catch {
      /* already closed */
    }
    floatProc = null;
  }
}

function startFloatingWindow(): void {
  stopFloatingWindow();
  if (!prefs.floating) return;
  if (process.platform !== "win32") {
    console.log("Floating window needs Windows. Skipped.");
    return;
  }
  const script = join(PS_DIR, "floating-window.ps1");
  if (!existsSync(script)) {
    console.log("floating-window.ps1 is missing. Floating window skipped.");
    return;
  }
  if (!eventUrl) return;
  const shortcuts = `toggle=${prefs.shortcuts.toggle};listen=${prefs.shortcuts.listen};capture=${prefs.shortcuts.capture}`;
  try {
    floatProc = Bun.spawn(
      [
        "powershell.exe",
        "-NoProfile",
        "-STA",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        script,
        "-EventUrl",
        eventUrl,
        "-AlwaysOnTop",
        prefs.alwaysOnTop ? "1" : "0",
        "-Shortcuts",
        shortcuts,
      ],
      { stdout: "ignore", stderr: "ignore", stdin: "ignore" },
    );
    console.log("Floating AELI window started.");
  } catch (err) {
    console.log(`Floating window could not start: ${(err as Error).message}`);
  }
}

/** Write or remove the Windows startup entry. Only an explicit owner opt-in turns it on. */
async function applyStartup(enabled: boolean): Promise<void> {
  if (process.platform !== "win32") return;
  const cfg = loadConfig();
  if (!cfg) return;
  try {
    if (enabled) {
      const command = IS_PACKAGED
        ? `"${process.execPath}" --server ${cfg.server}`
        : `"${join(BASE_DIR, "Start Laptop Companion.cmd")}"`;
      const proc = Bun.spawn(
        ["reg.exe", "add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "AELICompanion", "/t", "REG_SZ", "/d", command, "/f"],
        { stdout: "ignore", stderr: "ignore" },
      );
      await proc.exited;
    } else {
      const proc = Bun.spawn(
        ["reg.exe", "delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "AELICompanion", "/f"],
        { stdout: "ignore", stderr: "ignore" },
      );
      await proc.exited;
    }
  } catch {
    /* Startup change is best effort. */
  }
}

function applySettings(raw: unknown): void {
  const incoming = (raw ?? {}) as Partial<DesktopPrefs>;
  const next: DesktopPrefs = {
    floating: incoming.floating === true,
    alwaysOnTop: incoming.alwaysOnTop !== false,
    shortcuts: {
      toggle: String(incoming.shortcuts?.toggle || DEFAULT_PREFS.shortcuts.toggle).slice(0, 40),
      listen: String(incoming.shortcuts?.listen || DEFAULT_PREFS.shortcuts.listen).slice(0, 40),
      capture: String(incoming.shortcuts?.capture || DEFAULT_PREFS.shortcuts.capture).slice(0, 40),
    },
    startWithWindows: incoming.startWithWindows === true,
    captureMode: String(incoming.captureMode || "full"),
  };
  const cfg = loadConfig();
  const previousStartup = prefs.startWithWindows;
  prefs = next;
  if (cfg) {
    cfg.prefs = next;
    saveConfig(cfg);
  }
  if (previousStartup !== next.startWithWindows) void applyStartup(next.startWithWindows);
  if (next.floating) startFloatingWindow();
  else stopFloatingWindow();
}

/** The companion captured a screenshot from the floating window or its shortcut. */
async function sendScreenCapture(): Promise<void> {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) return;
  const shot = await captureImage();
  if (!shot.ok) {
    console.log(`Screen capture failed: ${shot.summary}`);
    return;
  }
  const data = shot.data as { path?: string; width?: number; height?: number } | undefined;
  if (!data?.path) return;
  try {
    const file = Bun.file(data.path);
    const bytes = Buffer.from(await file.arrayBuffer());
    const dataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
    activeSocket.send(
      JSON.stringify({
        type: "screen.capture",
        imageDataUrl: dataUrl,
        mode: prefs.captureMode === "region" || prefs.captureMode === "window" ? "full" : prefs.captureMode,
        width: data.width ?? 0,
        height: data.height ?? 0,
      }),
    );
  } finally {
    try {
      rmSync(data.path, { force: true });
    } catch {
      /* temp file removal is best effort */
    }
  }
}

function startEventServer(): void {
  if (eventServer) return;
  const token = crypto.randomUUID().replace(/-/g, "");
  try {
    eventServer = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== "/event" || url.searchParams.get("token") !== token) {
          return new Response("Not found", { status: 404 });
        }
        const name = url.searchParams.get("name") ?? "";
        if (name === "listen" || name === "stop") {
          if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
            activeSocket.send(JSON.stringify({ type: "event", name, key: name }));
          }
          return new Response("ok");
        }
        if (name === "capture") {
          void sendScreenCapture();
          return new Response("ok");
        }
        return new Response("unknown", { status: 400 });
      },
    });
  } catch {
    return;
  }
  eventUrl = `http://127.0.0.1:${eventServer.port}/event?token=${token}`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.probe) {
    console.log(JSON.stringify(await capabilities(), null, 2));
    return;
  }

  let cfg = loadConfig();
  const serverArg = typeof args.server === "string" ? normalizeServer(args.server) : null;
  const codeArg = typeof args.code === "string" ? args.code : null;
  const name = typeof args.name === "string" ? args.name : hostname();
  const debug = args.debug === true;

  if (serverArg && codeArg) {
    cfg = await pair(serverArg, codeArg, name);
    console.log(`Paired as "${cfg.name}". Device ${cfg.deviceId}. Keep this window open.`);
  }
  if (!cfg) {
    console.error("This companion is not paired yet.");
    console.error("Create a pairing code in AELI (Devices panel), then run:");
    console.error(
      IS_PACKAGED
        ? "  AELI-Laptop.exe --server http://127.0.0.1:8787 --code 123456"
        : "  bun run companion/index.ts --server http://127.0.0.1:8787 --code 123456",
    );
    process.exit(1);
  }
  if (serverArg) cfg.server = serverArg;
  prefs = { ...DEFAULT_PREFS, ...(cfg.prefs ?? {}) };

  connect(cfg, debug);
}

function hostname(): string {
  const name = process.env.COMPUTERNAME ?? "Windows laptop";
  return name.replace(/\s+/g, " ").trim().slice(0, 40);
}

function connect(cfg: CompanionConfig, debug: boolean): void {
  const wsUrl = `${cfg.server.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(cfg.token)}&role=device`;
  let backoff = 1000;
  let closedByUs = false;
  startEventServer();

  const open = () => {
    console.log(`Connecting to ${cfg.server} ...`);
    const ws = new WebSocket(wsUrl);
    activeSocket = ws;

    ws.addEventListener("open", async () => {
      backoff = 1000;
      console.log("Connected. AELI can now control this laptop.");
      ws.send(JSON.stringify({ type: "hello", capabilities: await capabilities() }));
    });

    ws.addEventListener("message", async (event) => {
      let msg: any;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      // Preferences pushed by the core: floating window, always on top, shortcuts, startup.
      if (msg.type === "configure") {
        if (debug) console.log("> configure", JSON.stringify(msg.settings ?? {}));
        const wasFloating = prefs.floating;
        const wasTop = prefs.alwaysOnTop;
        const wasShortcuts = JSON.stringify(prefs.shortcuts);
        applySettings(msg.settings);
        if (debug && (wasFloating !== prefs.floating || wasTop !== prefs.alwaysOnTop || wasShortcuts !== JSON.stringify(prefs.shortcuts))) {
          console.log("  preferences applied");
        }
        return;
      }
      if (msg.type !== "command") return;
      const started = Date.now();
      if (debug) console.log(`> ${msg.action}`, JSON.stringify(msg.args ?? {}));
      let result;
      try {
        result = await dispatch(String(msg.action), (msg.args ?? {}) as Record<string, unknown>);
      } catch (err) {
        result = { ok: false, summary: `The action failed: ${(err as Error).message}` };
      }
      if (debug) console.log(`< ${result.ok ? "ok" : "failed"} ${result.summary} (${Date.now() - started} ms)`);
      ws.send(
        JSON.stringify({
          type: "result",
          callId: msg.callId,
          action: msg.action,
          args: msg.args ?? {},
          ok: result.ok,
          summary: result.summary,
          data: result.data,
        }),
      );
    });

    ws.addEventListener("close", (event) => {
      if (activeSocket === ws) activeSocket = null;
      if (closedByUs) return;
      const wait = backoff;
      backoff = Math.min(backoff * 2, 30_000);
      console.log(`Disconnected (${event.code || "network"}). Reconnecting in ${Math.round(wait / 1000)} s.`);
      setTimeout(open, wait);
    });

    ws.addEventListener("error", () => {
      console.log("Connection error. Is the AELI core running?");
    });

    process.on("SIGINT", () => {
      closedByUs = true;
      stopFloatingWindow();
      ws.close();
      console.log("\nCompanion stopped.");
      process.exit(0);
    });
  };

  open();
}

await main();

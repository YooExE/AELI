#!/usr/bin/env bun
/**
 * AELI Windows companion.
 *
 * Pairs with the AELI core using a six digit code, then stays connected over
 * WebSocket and executes the actions it is asked to run. It has a fixed action
 * allowlist and never executes arbitrary shell text from the network.
 *
 * Usage:
 *   bun run companion/index.ts --server http://127.0.0.1:8787 --code 123456
 *   bun run companion/index.ts --probe
 */
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { capabilities, dispatch } from "./win.ts";
import { BASE_DIR, IS_PACKAGED } from "../server/runtime.ts";

const DATA_DIR = join(BASE_DIR, "data");
const CONFIG = join(DATA_DIR, "companion.json");

interface CompanionConfig {
  server: string;
  deviceId: string;
  token: string;
  name: string;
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

  const open = () => {
    console.log(`Connecting to ${cfg.server} ...`);
    const ws = new WebSocket(wsUrl);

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
      ws.close();
      console.log("\nCompanion stopped.");
      process.exit(0);
    });
  };

  open();
}

await main();

import { db, now } from "../db.ts";
import { audit } from "../audit.ts";
import { listDevices } from "../auth.ts";

type Socket = import("bun").ServerWebSocket<WsData>;

export interface WsData {
  role: "owner" | "device";
  deviceId?: string;
  socketId: string;
}

interface PendingCall {
  resolve: (value: DeviceResult) => void;
  timer: Timer;
}

export interface DeviceResult {
  ok: boolean;
  summary: string;
  data?: unknown;
  error?: string;
}

const sockets = new Map<string, Socket>();
const deviceSockets = new Map<string, Socket>();
const pending = new Map<string, PendingCall>();

export function registerSocket(socket: Socket, data: WsData): void {
  sockets.set(data.socketId, socket);
  if (data.role === "device" && data.deviceId) {
    deviceSockets.set(data.deviceId, socket);
    setDeviceStatus(data.deviceId, "online");
  }
}

export function unregisterSocket(socket: Socket): void {
  const data = socket.data;
  sockets.delete(data.socketId);
  if (data.role === "device" && data.deviceId) {
    // A fast reconnect can replace the socket. Only the current one marks the device offline.
    if (deviceSockets.get(data.deviceId) !== socket) return;
    deviceSockets.delete(data.deviceId);
    setDeviceStatus(data.deviceId, "offline");
  }
}

export function setDeviceStatus(deviceId: string, status: string): void {
  db.query("UPDATE devices SET status = ?, last_seen = ? WHERE id = ?").run(status, now(), deviceId);
  broadcast({ type: "devices.changed" });
}

export function deviceOnline(deviceId: string): boolean {
  return deviceSockets.has(deviceId);
}

export function onlineDesktop(): string | null {
  const rows = db.query("SELECT id, platform FROM devices WHERE revoked = 0 ORDER BY last_seen DESC").all() as Array<{
    id: string;
    platform: string;
  }>;
  for (const row of rows) {
    if (deviceSockets.has(row.id) && (row.platform === "windows" || row.platform === "desktop")) return row.id;
  }
  return null;
}

/** Push companion preferences (floating window, shortcuts) to connected devices. */
export function configureDevices(settings: unknown): void {
  const text = JSON.stringify({ type: "configure", settings });
  for (const [, socket] of deviceSockets) {
    try {
      socket.send(text);
    } catch {
      /* the socket is closing; nothing to do */
    }
  }
}

export function broadcast(payload: unknown, role?: "owner" | "device"): void {
  const text = JSON.stringify(payload);
  for (const [socketId, socket] of sockets) {
    const data = socket.data as WsData;
    if (role && data.role !== role) continue;
    try {
      socket.send(text);
    } catch {
      sockets.delete(socketId);
    }
  }
}

/** Ask a paired device to run one action and wait for its real result. */
export function callDevice(deviceId: string, action: string, args: Record<string, unknown>, timeoutMs = 25_000): Promise<DeviceResult> {
  const socket = deviceSockets.get(deviceId);
  if (!socket) {
    return Promise.resolve({ ok: false, summary: "The device is not connected right now.", error: "device_offline" });
  }
  const callId = crypto.randomUUID();
  return new Promise<DeviceResult>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(callId);
      resolve({ ok: false, summary: "The device did not answer in time.", error: "timeout" });
    }, timeoutMs);
    pending.set(callId, { resolve, timer });
    socket.send(JSON.stringify({ type: "command", callId, action, args }));
  });
}

export function resolveDeviceResult(callId: string, result: DeviceResult): void {
  const entry = pending.get(callId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(callId);
  entry.resolve(result);
}

export function deviceSummary() {
  return listDevices().map((d) => ({
    id: d.id,
    name: d.name,
    platform: d.platform,
    status: deviceSockets.has(d.id) ? "online" : d.revoked ? "revoked" : "offline",
    capabilities: safeJson(d.capabilities),
    lastSeen: d.last_seen,
  }));
}

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function logDeviceAction(deviceId: string, action: string, args: unknown, result: DeviceResult): void {
  audit("device", `device.${action}`, { deviceId, args, result: result.summary }, result.ok ? "ok" : "error");
}

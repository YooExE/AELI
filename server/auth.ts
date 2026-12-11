import { db, id, now } from "./db.ts";
import { audit } from "./audit.ts";

const SESSION_MS = 1000 * 60 * 60 * 24 * 14;

async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 210_000, hash: "SHA-256" },
    key,
    256,
  );
  return Buffer.from(bits).toString("hex");
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(digest).toString("hex");
}

export interface Owner {
  id: string;
  username: string;
}

export function ownerExists(): boolean {
  const row = db.query("SELECT COUNT(*) AS c FROM users").get() as { c: number };
  return row.c > 0;
}

export function getOwner(): Owner | null {
  const row = db.query("SELECT id, username FROM users ORDER BY created_at LIMIT 1").get() as Owner | undefined;
  return row ?? null;
}

export async function createOwner(username: string, password: string): Promise<Owner> {
  if (ownerExists()) throw new Error("An owner account already exists.");
  if (username.trim().length < 2) throw new Error("Username is too short.");
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const salt = crypto.randomUUID();
  const passHash = `${salt}:${await hashPassword(password, salt)}`;
  const ownerId = id("usr");
  db.query("INSERT INTO users (id, username, pass_hash, created_at) VALUES (?, ?, ?, ?)").run(
    ownerId,
    username.trim(),
    passHash,
    now(),
  );
  audit("owner", "account.create", { username });
  return { id: ownerId, username: username.trim() };
}

export async function verifyOwner(username: string, password: string): Promise<Owner | null> {
  const row = db.query("SELECT id, username, pass_hash FROM users WHERE username = ?").get(username.trim()) as
    | { id: string; username: string; pass_hash: string }
    | undefined;
  if (!row) return null;
  const [salt, expected] = row.pass_hash.split(":");
  if (!salt || !expected) return null;
  const actual = await hashPassword(password, salt);
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { id: row.id, username: row.username };
}

export async function createSession(ownerId: string): Promise<string> {
  const token = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  db.query("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    await hashToken(token),
    ownerId,
    now(),
    now() + SESSION_MS,
  );
  return token;
}

export async function checkSession(token: string | null): Promise<Owner | null> {
  if (!token) return null;
  const row = db
    .query(
      `SELECT u.id, u.username, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(await hashToken(token)) as { id: string; username: string; expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at < now()) {
    db.query("DELETE FROM sessions WHERE token_hash = ?").run(await hashToken(token));
    return null;
  }
  return { id: row.id, username: row.username };
}

export async function revokeSession(token: string): Promise<void> {
  db.query("DELETE FROM sessions WHERE token_hash = ?").run(await hashToken(token));
}

/** One-time code the Windows/Android companion types in to pair. */
export function createPairingCode(): { code: string; expiresAt: number } {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = now() + 1000 * 60 * 10;
  db.query("INSERT INTO pairing_codes (code, created_at, expires_at, used) VALUES (?, ?, ?, 0)").run(code, now(), expiresAt);
  audit("owner", "pairing.code", { expiresAt });
  return { code, expiresAt };
}

export interface PairedDevice {
  deviceId: string;
  token: string;
  name: string;
  platform: string;
}

export async function redeemPairingCode(code: string, name: string, platform: string): Promise<PairedDevice> {
  const row = db.query("SELECT code, expires_at, used FROM pairing_codes WHERE code = ?").get(code.trim()) as
    | { code: string; expires_at: number; used: number }
    | undefined;
  if (!row) throw new Error("Pairing code not found.");
  if (row.used) throw new Error("Pairing code already used.");
  if (row.expires_at < now()) throw new Error("Pairing code expired.");
  db.query("UPDATE pairing_codes SET used = 1 WHERE code = ?").run(row.code);

  const deviceId = id("dev");
  const token = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  db.query(
    "INSERT INTO devices (id, name, platform, token_hash, paired_at) VALUES (?, ?, ?, ?, ?)",
  ).run(deviceId, name, platform, await hashToken(token), now());
  audit("device", "device.pair", { deviceId, name, platform });
  return { deviceId, token, name, platform };
}

export async function checkDeviceToken(token: string | null): Promise<{ deviceId: string } | null> {
  if (!token) return null;
  const row = db
    .query("SELECT id, revoked FROM devices WHERE token_hash = ?")
    .get(await hashToken(token)) as { id: string; revoked: number } | undefined;
  if (!row || row.revoked) return null;
  return { deviceId: row.id };
}

export function listDevices() {
  return db
    .query(
      "SELECT id, name, platform, capabilities, status, last_seen, paired_at, revoked FROM devices ORDER BY paired_at DESC",
    )
    .all() as Array<{
    id: string;
    name: string;
    platform: string;
    capabilities: string;
    status: string;
    last_seen: number | null;
    paired_at: number;
    revoked: number;
  }>;
}

export function revokeDevice(deviceId: string): void {
  db.query("UPDATE devices SET revoked = 1, status = 'revoked' WHERE id = ?").run(deviceId);
  audit("owner", "device.revoke", { deviceId });
}

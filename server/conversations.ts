import { db, id, now } from "./db.ts";

export interface StoredMessage {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  meta: Record<string, unknown>;
  created_at: number;
}

export function listConversations(): Array<{ id: string; title: string; updated_at: number; count: number }> {
  return db
    .query(
      `SELECT c.id, c.title, c.updated_at, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS count
       FROM conversations c ORDER BY c.updated_at DESC LIMIT 60`,
    )
    .all() as Array<{ id: string; title: string; updated_at: number; count: number }>;
}

export function createConversation(title = "New conversation"): string {
  const cid = id("cnv");
  db.query("INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)").run(cid, title, now(), now());
  return cid;
}

export function ensureConversation(cid?: string | null): string {
  if (cid) {
    const row = db.query("SELECT id FROM conversations WHERE id = ?").get(cid) as { id: string } | undefined;
    if (row) return row.id;
  }
  return createConversation();
}

export function getMessages(conversationId: string, limit = 200): StoredMessage[] {
  const rows = db
    .query("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT ?")
    .all(conversationId, limit) as Array<Omit<StoredMessage, "meta"> & { meta: string }>;
  return rows.map((r) => ({ ...r, meta: safe(r.meta) }));
}

export function recentMessages(conversationId: string, limit = 16): StoredMessage[] {
  const rows = db
    .query("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(conversationId, limit) as Array<Omit<StoredMessage, "meta"> & { meta: string }>;
  return rows.reverse().map((r) => ({ ...r, meta: safe(r.meta) }));
}

function safe(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function appendMessage(
  conversationId: string,
  role: StoredMessage["role"],
  content: string,
  meta: Record<string, unknown> = {},
): string {
  const mid = id("msg");
  db.query("INSERT INTO messages (id, conversation_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    mid,
    conversationId,
    role,
    content,
    JSON.stringify(meta),
    now(),
  );
  db.query("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now(), conversationId);
  const conv = db.query("SELECT title FROM conversations WHERE id = ?").get(conversationId) as { title: string } | undefined;
  if (conv && conv.title === "New conversation" && role === "user") {
    db.query("UPDATE conversations SET title = ? WHERE id = ?").run(content.slice(0, 60), conversationId);
  }
  return mid;
}

export function updateMessage(messageId: string, content: string, meta: Record<string, unknown> = {}): void {
  db.query("UPDATE messages SET content = ?, meta = ? WHERE id = ?").run(content, JSON.stringify(meta), messageId);
}

export function deleteConversation(cid: string): void {
  db.query("DELETE FROM conversations WHERE id = ?").run(cid);
}

export function clearAllConversations(): void {
  db.query("DELETE FROM messages").run();
  db.query("DELETE FROM conversations").run();
}

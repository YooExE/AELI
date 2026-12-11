import { db, id, now, MEMORY_CATEGORIES, type MemoryCategory } from "./db.ts";
import { audit } from "./audit.ts";
import { getSettings } from "./settings.ts";

export interface Memory {
  id: string;
  category: MemoryCategory;
  content: string;
  source: string;
  created_at: number;
  updated_at: number;
}

/**
 * Things that must never be stored silently: credentials, keys, tokens, secrets.
 * If a memory looks like one of these, it is refused unless the owner insists
 * through the explicit memory editor.
 */
const SENSITIVE_PATTERN =
  /(password|passcode|api[\s_-]?key|secret|token|seed phrase|private key|credit card|cvv|ssn|aadhaar|otp)\s*[:=]?\s*\S{4,}/i;

export function looksSensitive(text: string): boolean {
  return SENSITIVE_PATTERN.test(text);
}

export function addMemory(
  category: string,
  content: string,
  source = "owner",
  opts: { force?: boolean } = {},
): Memory {
  const cat = (MEMORY_CATEGORIES as readonly string[]).includes(category) ? (category as MemoryCategory) : "session";
  const clean = content.trim().slice(0, 600);
  if (!clean) throw new Error("Memory content is empty.");
  if (!opts.force && looksSensitive(clean)) {
    throw new Error("That looks like a credential or secret. AELI does not store secrets automatically.");
  }
  if (!opts.force && !getSettings().memoryEnabled) {
    throw new Error("Memory is currently disabled in settings.");
  }
  const existing = db
    .query("SELECT id FROM memories WHERE lower(content) = lower(?) AND category = ?")
    .get(clean, cat) as { id: string } | undefined;
  if (existing) {
    db.query("UPDATE memories SET updated_at = ? WHERE id = ?").run(now(), existing.id);
    return db.query("SELECT * FROM memories WHERE id = ?").get(existing.id) as Memory;
  }
  const memId = id("mem");
  db.query("INSERT INTO memories (id, category, content, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    memId,
    cat,
    clean,
    source,
    now(),
    now(),
  );
  audit("aeli", "memory.add", { category: cat, content: clean });
  return db.query("SELECT * FROM memories WHERE id = ?").get(memId) as Memory;
}

export function listMemories(category?: string): Memory[] {
  if (category) {
    return db.query("SELECT * FROM memories WHERE category = ? ORDER BY updated_at DESC").all(category) as Memory[];
  }
  return db.query("SELECT * FROM memories ORDER BY updated_at DESC").all() as Memory[];
}

export function updateMemory(memId: string, patch: { category?: string; content?: string }): Memory | null {
  const row = db.query("SELECT * FROM memories WHERE id = ?").get(memId) as Memory | undefined;
  if (!row) return null;
  const content = patch.content?.trim() ?? row.content;
  const category = patch.category ?? row.category;
  if (!content) throw new Error("Memory content is empty.");
  db.query("UPDATE memories SET content = ?, category = ?, updated_at = ? WHERE id = ?").run(
    content.slice(0, 600),
    category,
    now(),
    memId,
  );
  audit("owner", "memory.update", { id: memId });
  return db.query("SELECT * FROM memories WHERE id = ?").get(memId) as Memory;
}

export function deleteMemory(memId: string): boolean {
  const res = db.query("DELETE FROM memories WHERE id = ?").run(memId);
  audit("owner", "memory.delete", { id: memId });
  return res.changes > 0;
}

export function searchMemories(query: string, limit = 8): Memory[] {
  const q = `%${query.replace(/[%_]/g, "")}%`;
  return db
    .query("SELECT * FROM memories WHERE content LIKE ? ORDER BY updated_at DESC LIMIT ?")
    .all(q, limit) as Memory[];
}

/** Create the identity memories once: AELI knows who built her. */
export function ensureIdentity(): void {
  const creator = getSettings().creator?.trim() || "Yogesh";
  try {
    addMemory(
      "preferences",
      `${creator} created AELI and is her owner. He built her on this Windows laptop.`,
      "system",
      { force: true },
    );
    addMemory("preferences", `AELI is the personal AI assistant of ${creator}. She is voice first and runs on his laptop.`, "system", {
      force: true,
    });
  } catch {
    /* Memory may be disabled by the owner. The prompt still names the creator. */
  }
}

/** Compact memory block injected into the system prompt. */
export function memoryContext(limit = 40): string {
  if (!getSettings().memoryEnabled) return "Memory is disabled by the owner. Do not claim to remember anything.";
  const rows = db.query("SELECT category, content FROM memories ORDER BY updated_at DESC LIMIT ?").all(limit) as Array<{
    category: string;
    content: string;
  }>;
  if (rows.length === 0) return "No stored memories yet.";
  const grouped = new Map<string, string[]>();
  for (const r of rows) {
    const list = grouped.get(r.category) ?? [];
    list.push(r.content);
    grouped.set(r.category, list);
  }
  let out = "";
  for (const [cat, items] of grouped) out += `- ${cat}: ${items.join(" | ")}\n`;
  return out.trim();
}

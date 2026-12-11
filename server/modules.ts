import { db, id, now } from "./db.ts";

export const MODULES = ["academics", "fitness", "cybersecurity", "projects", "productivity"] as const;
export type ModuleKey = (typeof MODULES)[number];

export interface ModuleItem {
  id: string;
  module: ModuleKey;
  kind: string;
  title: string;
  detail: string;
  status: string;
  due_at: number | null;
  created_at: number;
  updated_at: number;
}

export function listModuleItems(module?: string): ModuleItem[] {
  if (module) {
    return db.query("SELECT * FROM module_items WHERE module = ? ORDER BY updated_at DESC").all(module) as ModuleItem[];
  }
  return db.query("SELECT * FROM module_items ORDER BY updated_at DESC").all() as ModuleItem[];
}

export function addModuleItem(input: {
  module: string;
  title: string;
  kind?: string;
  detail?: string;
  status?: string;
  due?: string;
}): ModuleItem {
  const module = (MODULES as readonly string[]).includes(input.module) ? (input.module as ModuleKey) : "productivity";
  const title = input.title?.trim();
  if (!title) throw new Error("A title is required.");
  const due = input.due ? Date.parse(input.due) : NaN;
  const itemId = id("mod");
  db.query(
    "INSERT INTO module_items (id, module, kind, title, detail, status, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    itemId,
    module,
    input.kind ?? "note",
    title.slice(0, 200),
    (input.detail ?? "").slice(0, 4000),
    input.status ?? "open",
    Number.isFinite(due) ? due : null,
    now(),
    now(),
  );
  return db.query("SELECT * FROM module_items WHERE id = ?").get(itemId) as ModuleItem;
}

export function updateModuleItem(itemId: string, patch: Partial<Pick<ModuleItem, "title" | "detail" | "status" | "kind">>): ModuleItem | null {
  const row = db.query("SELECT * FROM module_items WHERE id = ?").get(itemId) as ModuleItem | undefined;
  if (!row) return null;
  db.query("UPDATE module_items SET title = ?, detail = ?, status = ?, kind = ?, updated_at = ? WHERE id = ?").run(
    patch.title ?? row.title,
    patch.detail ?? row.detail,
    patch.status ?? row.status,
    patch.kind ?? row.kind,
    now(),
    itemId,
  );
  return db.query("SELECT * FROM module_items WHERE id = ?").get(itemId) as ModuleItem;
}

export function deleteModuleItem(itemId: string): void {
  db.query("DELETE FROM module_items WHERE id = ?").run(itemId);
}

/** Short digest for the system prompt so AELI knows what is currently open. */
export function moduleDigest(): string {
  const open = db
    .query("SELECT module, title, status FROM module_items WHERE status != 'done' ORDER BY updated_at DESC LIMIT 12")
    .all() as Array<{ module: string; title: string; status: string }>;
  if (!open.length) return "No open module items.";
  return open.map((i) => `- [${i.module}] ${i.title} (${i.status})`).join("\n");
}

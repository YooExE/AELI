import { db, id, now } from "./db.ts";

/** Write one audit row. Never throws — auditing must not break an action. */
export function audit(actor: string, action: string, detail: unknown, status: "ok" | "denied" | "error" | "pending" = "ok"): void {
  try {
    const text = typeof detail === "string" ? detail : JSON.stringify(detail ?? {});
    db.query("INSERT INTO audit (id, actor, action, detail, status, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      id("aud"),
      actor,
      action,
      text.slice(0, 2000),
      status,
      now(),
    );
  } catch {
    /* ignore audit failures */
  }
}

export function listAudit(limit = 200) {
  return db
    .query("SELECT id, actor, action, detail, status, created_at FROM audit ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Array<{ id: string; actor: string; action: string; detail: string; status: string; created_at: number }>;
}

import { db, id, now, type MemoryCategory } from "./db.ts";
import { callDevice, onlineDesktop } from "./devices/hub.ts";
import { audit } from "./audit.ts";

export interface RoutineStep {
  tool: string;
  args: Record<string, unknown>;
}

export interface Routine {
  id: string;
  name: string;
  description: string;
  steps: RoutineStep[];
  enabled: boolean;
  created_at: number;
}

export function listRoutines(): Routine[] {
  const rows = db.query("SELECT * FROM routines ORDER BY created_at DESC").all() as Array<{
    id: string;
    name: string;
    description: string;
    steps: string;
    enabled: number;
    created_at: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    steps: safeSteps(r.steps),
    enabled: r.enabled === 1,
    created_at: r.created_at,
  }));
}

function safeSteps(text: string): RoutineStep[] {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is RoutineStep => !!s && typeof s === "object" && typeof (s as RoutineStep).tool === "string");
  } catch {
    return [];
  }
}

export function saveRoutine(input: { id?: string; name: string; description?: string; steps: RoutineStep[]; enabled?: boolean }): Routine {
  const name = input.name.trim();
  if (!name) throw new Error("Routine name is required.");
  const steps = input.steps.filter((s) => typeof s.tool === "string");
  if (input.id) {
    db.query("UPDATE routines SET name = ?, description = ?, steps = ?, enabled = ? WHERE id = ?").run(
      name,
      input.description ?? "",
      JSON.stringify(steps),
      input.enabled === false ? 0 : 1,
      input.id,
    );
    return listRoutines().find((r) => r.id === input.id)!;
  }
  const rid = id("rtn");
  db.query("INSERT INTO routines (id, name, description, steps, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    rid,
    name,
    input.description ?? "",
    JSON.stringify(steps),
    input.enabled === false ? 0 : 1,
    now(),
  );
  audit("owner", "routine.save", { name, steps: steps.length });
  return listRoutines().find((r) => r.id === rid)!;
}

export function deleteRoutine(rid: string): void {
  db.query("DELETE FROM routines WHERE id = ?").run(rid);
  audit("owner", "routine.delete", { id: rid });
}

export interface RoutineRunResult {
  ok: boolean;
  summary: string;
  steps: Array<{ tool: string; ok: boolean; summary: string }>;
}

/**
 * Run every step for real, in order, and stop at the first failure.
 * The summary comes from real step results, never from an assumption.
 */
export async function runRoutine(routineId: string): Promise<RoutineRunResult> {
  const routine = listRoutines().find((r) => r.id === routineId);
  if (!routine) return { ok: false, summary: "Routine not found.", steps: [] };
  if (!routine.enabled) return { ok: false, summary: `"${routine.name}" is disabled.`, steps: [] };

  const results: Array<{ tool: string; ok: boolean; summary: string }> = [];
  for (const step of routine.steps) {
    if (step.tool === "wait") {
      const ms = Math.min(8000, Number(step.args.ms ?? 1000));
      await Bun.sleep(ms);
      results.push({ tool: "wait", ok: true, summary: `Waited ${ms} ms.` });
      continue;
    }
    const { executeTool } = await import("./tools.ts");
    const outcome = await executeTool(step.tool, step.args, { confirmed: true });
    results.push({ tool: step.tool, ok: outcome.ok, summary: outcome.summary });
    if (!outcome.ok) {
      audit("aeli", "routine.run", { routine: routine.name, failedAt: step.tool }, "error");
      return { ok: false, summary: `${routine.name} stopped: ${outcome.summary}`, steps: results };
    }
  }
  audit("aeli", "routine.run", { routine: routine.name, steps: results.length }, "ok");
  return { ok: true, summary: `${routine.name} finished ${results.length} steps.`, steps: results };
}

export function listReminders() {
  return db.query("SELECT * FROM reminders WHERE done = 0 ORDER BY due_at IS NULL, due_at").all();
}

export const MODULE_KEYS: { key: string; label: string; memory: MemoryCategory }[] = [
  { key: "academics", label: "Academics", memory: "learning" },
  { key: "fitness", label: "Fitness", memory: "goals" },
  { key: "cybersecurity", label: "Cybersecurity", memory: "learning" },
  { key: "projects", label: "Projects", memory: "projects" },
  { key: "productivity", label: "Productivity", memory: "routines" },
];

export async function executeDevice(deviceId: string, action: string, args: Record<string, unknown>) {
  return callDevice(deviceId, action, args);
}

export function desktopOnline(): string | null {
  return onlineDesktop();
}

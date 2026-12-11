import { id } from "./db.ts";

export interface PendingAction {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  risk: "sensitive" | "destructive";
  createdAt: number;
  expiresAt: number;
}

const pending = new Map<string, PendingAction>();
const TTL = 1000 * 60 * 5;

export function addPending(tool: string, args: Record<string, unknown>, summary: string, risk: PendingAction["risk"]): PendingAction {
  const action: PendingAction = {
    id: id("act"),
    tool,
    args,
    summary,
    risk,
    createdAt: Date.now(),
    expiresAt: Date.now() + TTL,
  };
  pending.set(action.id, action);
  return action;
}

export function takePending(actionId: string): PendingAction | null {
  const action = pending.get(actionId);
  if (!action) return null;
  pending.delete(actionId);
  if (action.expiresAt < Date.now()) return null;
  return action;
}

export function peekPending(actionId: string): PendingAction | null {
  const action = pending.get(actionId);
  if (!action || action.expiresAt < Date.now()) return null;
  return action;
}

export function listPending(): PendingAction[] {
  const now = Date.now();
  for (const [key, action] of pending) if (action.expiresAt < now) pending.delete(key);
  return [...pending.values()];
}

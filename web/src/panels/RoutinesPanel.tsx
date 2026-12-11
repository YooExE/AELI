import { useState } from "react";
import Panel from "../components/Panel.tsx";
import { IconPlay, IconPlus, IconTrash } from "../components/Icons.tsx";
import { del, post } from "../lib/api.ts";
import type { Routine } from "../types.ts";

interface ToolOption {
  name: string;
  params: string[];
  description: string;
}

const STEP_TOOLS: ToolOption[] = [
  { name: "open_app", params: ["target"], description: "Launch an application" },
  { name: "open_path", params: ["path"], description: "Open a file or folder" },
  { name: "open_url", params: ["url"], description: "Open a website" },
  { name: "set_volume", params: ["level"], description: "Set volume 0-100" },
  { name: "mute_system", params: ["muted"], description: "Mute true or false" },
  { name: "media_control", params: ["action"], description: "play_pause, next, previous, stop" },
  { name: "create_reminder", params: ["text"], description: "Create a reminder" },
  { name: "search_files", params: ["query"], description: "Search files by name" },
  { name: "wait", params: ["ms"], description: "Pause between steps" },
];

interface Props {
  routines: Routine[];
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

interface DraftStep {
  tool: string;
  value: string;
}

export default function RoutinesPanel({ routines, onClose, onChanged, toast }: Props) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<DraftStep[]>([{ tool: "open_app", value: "" }]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; summary: string; steps: Array<{ tool: string; ok: boolean; summary: string }> } | null>(
    null,
  );

  const toArgs = (step: DraftStep): Record<string, unknown> => {
    const meta = STEP_TOOLS.find((t) => t.name === step.tool);
    const key = meta?.params[0] ?? "target";
    if (key === "level" || key === "ms") return { [key]: Number(step.value) || (key === "ms" ? 1000 : 50) };
    if (key === "muted") return { muted: step.value.trim().toLowerCase() === "true" };
    return { [key]: step.value.trim() };
  };

  const create = async () => {
    if (!name.trim()) return toast("Give the routine a name.", "error");
    const built = steps.filter((s) => s.value.trim() || s.tool === "wait").map((s) => ({ tool: s.tool, args: toArgs(s) }));
    if (!built.length) return toast("Add at least one step.", "error");
    setSaving(true);
    try {
      await post("/api/routines", { name, description, steps: built });
      setName("");
      setDescription("");
      setSteps([{ tool: "open_app", value: "" }]);
      onChanged();
      toast("Routine saved.", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const run = async (routine: Routine) => {
    setRunning(routine.id);
    setResult(null);
    try {
      const res = await post<{ ok: boolean; summary: string; steps: Array<{ tool: string; ok: boolean; summary: string }> }>(
        `/api/routines/${routine.id}/run`,
      );
      setResult(res);
      toast(res.summary, res.ok ? "ok" : "error");
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setRunning(null);
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this routine?")) return;
    await del(`/api/routines/${id}`);
    onChanged();
  };

  return (
    <Panel title="Automation" onClose={onClose}>
      <div className="section">
        <span className="section-title">Routines</span>
        {routines.length === 0 && <p className="empty">No routines yet. A routine is a saved set of approved steps, like a study workspace.</p>}
        {routines.map((r) => (
          <div className="item" key={r.id}>
            <div className="body">
              <div className="title">{r.name}</div>
              <div className="meta">
                {r.steps.length} steps · {r.steps.map((s) => s.tool).join(" → ")}
                {r.description ? ` · ${r.description}` : ""}
              </div>
            </div>
            <button className="btn" onClick={() => run(r)} disabled={running === r.id}>
              <IconPlay size={13} />
              {running === r.id ? "Running" : "Run"}
            </button>
            <button className="btn ghost" onClick={() => remove(r.id)} aria-label="Delete routine">
              <IconTrash size={15} />
            </button>
          </div>
        ))}
      </div>

      {result && (
        <div className="card">
          <div style={{ color: result.ok ? "var(--ok)" : "var(--danger)", fontSize: 12, marginBottom: 8 }}>{result.summary}</div>
          {result.steps.map((s, i) => (
            <div key={i} className="meta" style={{ display: "flex", gap: 8, padding: "3px 0" }}>
              <span style={{ fontFamily: "var(--mono)", color: s.ok ? "var(--ok)" : "var(--danger)" }}>{s.ok ? "ok" : "fail"}</span>
              <span style={{ fontFamily: "var(--mono)" }}>{s.tool}</span>
              <span style={{ flex: 1 }}>{s.summary}</span>
            </div>
          ))}
        </div>
      )}

      <div className="section">
        <span className="section-title">New routine</span>
        <input placeholder="Name, for example Study mode" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />

        {steps.map((step, index) => {
          const meta = STEP_TOOLS.find((t) => t.name === step.tool);
          return (
            <div className="row" key={index}>
              <select
                value={step.tool}
                style={{ width: 160 }}
                onChange={(e) => setSteps(steps.map((s, i) => (i === index ? { ...s, tool: e.target.value } : s)))}
              >
                {STEP_TOOLS.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
              <input
                placeholder={meta ? meta.description : "Value"}
                value={step.value}
                onChange={(e) => setSteps(steps.map((s, i) => (i === index ? { ...s, value: e.target.value } : s)))}
              />
              <button
                className="btn ghost"
                onClick={() => setSteps(steps.filter((_, i) => i !== index))}
                disabled={steps.length === 1}
                aria-label="Remove step"
              >
                <IconTrash size={14} />
              </button>
            </div>
          );
        })}

        <div className="row">
          <button className="btn" onClick={() => setSteps([...steps, { tool: "open_app", value: "" }])}>
            <IconPlus size={14} /> Step
          </button>
          <button className="btn primary" onClick={create} disabled={saving}>
            Save routine
          </button>
        </div>
        <span className="hint">
          Steps run in order on the paired laptop. If one step fails, the routine stops and reports the real failure.
        </span>
      </div>
    </Panel>
  );
}

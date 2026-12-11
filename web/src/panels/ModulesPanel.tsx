import { useMemo, useState } from "react";
import Panel from "../components/Panel.tsx";
import { IconPlus, IconTrash } from "../components/Icons.tsx";
import { del, patch, post } from "../lib/api.ts";
import type { ModuleItem, Reminder, Routine } from "../types.ts";

const MODULES = [
  { key: "academics", label: "Academics", kinds: ["subject", "exam", "assignment", "note", "session"] },
  { key: "fitness", label: "Fitness", kinds: ["gym", "run", "recovery", "goal"] },
  { key: "cybersecurity", label: "Cybersecurity", kinds: ["lab", "lesson", "roadmap", "news"] },
  { key: "projects", label: "Projects", kinds: ["task", "milestone", "idea", "repo"] },
  { key: "productivity", label: "Productivity", kinds: ["task", "routine", "calendar", "note"] },
];

interface Props {
  items: ModuleItem[];
  reminders: Reminder[];
  routines: Routine[];
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function ModulesPanel({ items, reminders, routines, onClose, onChanged, toast }: Props) {
  const [active, setActive] = useState("academics");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [kind, setKind] = useState("note");
  const [due, setDue] = useState("");

  const moduleDef = MODULES.find((m) => m.key === active)!;
  const visible = useMemo(() => items.filter((i) => i.module === active), [items, active]);

  const add = async () => {
    if (!title.trim()) return;
    try {
      await post("/api/module-items", { module: active, title, detail, kind, due: due || undefined });
      setTitle("");
      setDetail("");
      setDue("");
      onChanged();
      toast("Item added.", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const toggle = async (item: ModuleItem) => {
    await patch(`/api/module-items/${item.id}`, { status: item.status === "done" ? "open" : "done" });
    onChanged();
  };

  const remove = async (id: string) => {
    await del(`/api/module-items/${id}`);
    onChanged();
  };

  return (
    <Panel title="Modules" onClose={onClose}>
      <div className="tabs">
        {MODULES.map((m) => {
          const open = items.filter((i) => i.module === m.key && i.status !== "done").length;
          return (
            <button key={m.key} className={active === m.key ? "active" : ""} onClick={() => setActive(m.key)}>
              {m.label} {open ? `(${open})` : ""}
            </button>
          );
        })}
      </div>

      <div className="section">
        <span className="section-title">Add to {moduleDef.label.toLowerCase()}</span>
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 130 }}>
            {moduleDef.kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button className="btn primary" onClick={add} disabled={!title.trim()} aria-label="Add item">
            <IconPlus size={15} />
          </button>
        </div>
        <div className="row">
          <input placeholder="Detail (optional)" value={detail} onChange={(e) => setDetail(e.target.value)} />
          <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 200 }} title="Due time" />
        </div>
      </div>

      <div className="section">
        {visible.length === 0 && <p className="empty">Nothing here yet. AELI can also add items when you ask it to.</p>}
        {visible.map((item) => (
          <div className="item" key={item.id}>
            <input
              type="checkbox"
              checked={item.status === "done"}
              onChange={() => toggle(item)}
              style={{ width: 16, marginTop: 3, accentColor: "#4fe6ff" }}
              aria-label={`Mark ${item.title} as done`}
            />
            <div className="body">
              <div className="title" style={{ textDecoration: item.status === "done" ? "line-through" : "none", opacity: item.status === "done" ? 0.5 : 1 }}>
                {item.title}
              </div>
              {item.detail && <div className="meta" style={{ color: "var(--text-dim)" }}>{item.detail}</div>}
              <div className="meta">
                <span className="tag off">{item.kind}</span>
                {item.due_at ? ` · due ${new Date(item.due_at).toLocaleString()}` : ""}
              </div>
            </div>
            <button className="btn ghost" onClick={() => remove(item.id)} aria-label="Delete item">
              <IconTrash size={14} />
            </button>
          </div>
        ))}
      </div>

      {active === "productivity" && (
        <div className="section">
          <span className="section-title">Reminders and routines</span>
          {reminders.length === 0 && routines.length === 0 && <p className="empty">No reminders or routines yet.</p>}
          {reminders.map((r) => (
            <div className="item" key={r.id}>
              <div className="body">
                <div className="title">{r.text}</div>
                <div className="meta">{r.due_at ? new Date(r.due_at).toLocaleString() : "no time set"}</div>
              </div>
            </div>
          ))}
          {routines.map((r) => (
            <div className="item" key={r.id}>
              <div className="body">
                <div className="title">{r.name}</div>
                <div className="meta">{r.steps.length} steps</div>
              </div>
              <span className="tag">{r.enabled ? "enabled" : "off"}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

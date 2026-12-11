import { useMemo, useState } from "react";
import Panel from "../components/Panel.tsx";
import { IconPlus, IconTrash } from "../components/Icons.tsx";
import { del, patch, post } from "../lib/api.ts";
import type { Memory, Settings } from "../types.ts";

const CATEGORIES = ["preferences", "goals", "projects", "conversations", "learning", "routines", "devices", "session"];

interface Props {
  memories: Memory[];
  settings: Settings;
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function MemoryPanel({ memories, settings, onClose, onChanged, toast }: Props) {
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("preferences");
  const [content, setContent] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const visible = useMemo(
    () => (filter === "all" ? memories : memories.filter((m) => m.category === filter)),
    [memories, filter],
  );

  const add = async () => {
    if (!content.trim()) return;
    setBusy(true);
    try {
      await post("/api/memories", { category, content });
      setContent("");
      onChanged();
      toast("Saved to memory.", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const save = async (id: string) => {
    try {
      await patch(`/api/memories/${id}`, { content: draft });
      setEditing(null);
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const remove = async (id: string) => {
    try {
      await del(`/api/memories/${id}`);
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const clearAll = async () => {
    if (!confirm("Delete every stored memory? This cannot be undone.")) return;
    try {
      await post("/api/data/clear", { target: "memories" });
      onChanged();
      toast("All memories deleted.", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <Panel title="Memory" onClose={onClose}>
      {!settings.memoryEnabled && (
        <div className="banner">Memory is turned off. AELI will not store or use remembered facts until you enable it in Settings.</div>
      )}

      <div className="section">
        <span className="section-title">Add a memory</span>
        <div className="row">
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 150 }}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            value={content}
            placeholder="A durable fact about you or your work"
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <button className="btn primary" onClick={add} disabled={busy || !content.trim()} aria-label="Add memory">
            <IconPlus size={15} />
          </button>
        </div>
        <span className="hint">Secrets and credentials are refused. AELI never stores passwords automatically.</span>
      </div>

      <div className="section">
        <div className="tabs">
          <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
            all ({memories.length})
          </button>
          {CATEGORIES.map((c) => {
            const n = memories.filter((m) => m.category === c).length;
            return (
              <button key={c} className={filter === c ? "active" : ""} onClick={() => setFilter(c)} disabled={!n && filter !== c}>
                {c} {n ? `(${n})` : ""}
              </button>
            );
          })}
        </div>

        {visible.length === 0 && <p className="empty">Nothing stored here yet. Memories appear when you ask AELI to remember something.</p>}

        {visible.map((m) => (
          <div className="item" key={m.id}>
            <div className="body">
              {editing === m.id ? (
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <textarea rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} />
                  <button className="btn primary" onClick={() => save(m.id)}>
                    Save
                  </button>
                </div>
              ) : (
                <div className="title">{m.content}</div>
              )}
              <div className="meta">
                <span className="tag off">{m.category}</span> &nbsp;{m.source} · {new Date(m.updated_at).toLocaleDateString()}
              </div>
            </div>
            {editing !== m.id && (
              <>
                <button
                  className="btn ghost"
                  onClick={() => {
                    setEditing(m.id);
                    setDraft(m.content);
                  }}
                >
                  Edit
                </button>
                <button className="btn ghost" onClick={() => remove(m.id)} aria-label="Delete memory">
                  <IconTrash size={15} />
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="section">
        <button className="btn danger" onClick={clearAll}>
          Clear all memories
        </button>
      </div>
    </Panel>
  );
}

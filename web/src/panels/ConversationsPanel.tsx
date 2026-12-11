import Panel from "../components/Panel.tsx";
import { IconPlus, IconTrash } from "../components/Icons.tsx";
import { del, post } from "../lib/api.ts";
import type { Conversation } from "../types.ts";

interface Props {
  conversations: Conversation[];
  currentId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function ConversationsPanel({ conversations, currentId, onSelect, onNew, onClose, onChanged, toast }: Props) {
  const remove = async (id: string) => {
    if (!confirm("Delete this conversation?")) return;
    try {
      await del(`/api/conversations/${id}`);
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const clearAll = async () => {
    if (!confirm("Delete every conversation?")) return;
    await post("/api/data/clear", { target: "conversations" });
    onChanged();
  };

  return (
    <Panel
      title="Conversations"
      onClose={onClose}
      actions={
        <button className="btn" onClick={onNew}>
          <IconPlus size={14} /> New
        </button>
      }
    >
      {conversations.length === 0 && <p className="empty">No conversations yet.</p>}
      {conversations.map((c) => (
        <div className="item" key={c.id} style={{ borderColor: c.id === currentId ? "var(--line-strong)" : undefined }}>
          <button
            className="body"
            style={{ textAlign: "left" }}
            onClick={() => {
              onSelect(c.id);
              onClose();
            }}
          >
            <div className="title">{c.title || "New conversation"}</div>
            <div className="meta">
              {c.count} messages · {new Date(c.updated_at).toLocaleString()}
            </div>
          </button>
          <button className="btn ghost" onClick={() => remove(c.id)} aria-label="Delete conversation">
            <IconTrash size={14} />
          </button>
        </div>
      ))}
      {conversations.length > 0 && (
        <button className="btn danger" onClick={clearAll}>
          Clear all conversations
        </button>
      )}
    </Panel>
  );
}

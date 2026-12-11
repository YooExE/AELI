import Panel from "../components/Panel.tsx";
import type { AuditEntry } from "../types.ts";

interface Props {
  entries: AuditEntry[];
  onClose: () => void;
}

export default function AuditPanel({ entries, onClose }: Props) {
  return (
    <Panel title="Audit log" onClose={onClose}>
      <p className="empty" style={{ padding: 0 }}>
        Every command, memory change, pairing and confirmation attempt is recorded here, on this machine.
      </p>
      {entries.length === 0 && <p className="empty">Nothing recorded yet.</p>}
      {entries.map((entry) => (
        <div className="audit-line" key={entry.id}>
          <span className="t">{new Date(entry.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          <span className="a">
            <b style={{ fontWeight: 500, color: "var(--text-dim)" }}>{entry.action}</b> · {entry.actor}
            {entry.detail && entry.detail !== "{}" ? <span style={{ color: "var(--text-faint)" }}> — {entry.detail.slice(0, 160)}</span> : null}
          </span>
          <span className={`s ${entry.status}`}>{entry.status}</span>
        </div>
      ))}
    </Panel>
  );
}

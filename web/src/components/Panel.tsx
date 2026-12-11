import type { ReactNode } from "react";
import { IconClose } from "./Icons.tsx";

interface PanelProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
}

export default function Panel({ title, children, onClose, actions }: PanelProps) {
  return (
    <div className="panel-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="panel" role="dialog" aria-label={title}>
        <header className="panel-head">
          <h2>{title}</h2>
          <span className="spacer" />
          {actions}
          <button className="icon-btn" onClick={onClose} aria-label="Close panel">
            <IconClose />
          </button>
        </header>
        <div className="panel-body">{children}</div>
      </section>
    </div>
  );
}

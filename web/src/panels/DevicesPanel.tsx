import { useState } from "react";
import Panel from "../components/Panel.tsx";
import { IconLaptop, IconPhone } from "../components/Icons.tsx";
import { del, post } from "../lib/api.ts";
import type { Device, Provider } from "../types.ts";

interface Props {
  devices: Device[];
  provider: Provider;
  serverUrl: string;
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

export default function DevicesPanel({ devices, provider, onClose, onChanged, toast }: Props) {
  const [code, setCode] = useState<string | null>(null);
  const [expires, setExpires] = useState<number>(0);
  const [busy, setBusy] = useState(false);

  const makeCode = async () => {
    setBusy(true);
    try {
      const res = await post<{ code: string; expiresAt: number }>("/api/devices/pairing-code");
      setCode(res.code);
      setExpires(res.expiresAt);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string, name: string) => {
    if (!confirm(`Revoke ${name}? It will lose all access immediately.`)) return;
    try {
      await del(`/api/devices/${id}`);
      onChanged();
      toast("Device revoked.", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const online = devices.filter((d) => d.status === "online");
  const desktopOnline = online.some((d) => d.platform === "windows" || d.platform === "desktop");

  return (
    <Panel title="Devices" onClose={onClose}>
      <div className="banner info">
        Reasoning model: {provider.configured ? `${provider.provider} · ${provider.model}` : "not connected"}. Device control works
        without a model, but AELI cannot reason about requests until one is set.
      </div>

      <div className="section">
        <span className="section-title">Pair a companion</span>
        <p className="empty" style={{ padding: 0 }}>
          Open a pairing code, then run the companion on the laptop. The code works once and expires in ten minutes.
        </p>
        <button className="btn primary" onClick={makeCode} disabled={busy}>
          {code ? "New pairing code" : "Create pairing code"}
        </button>
        {code && (
          <div className="card" style={{ marginTop: 4 }}>
            <div style={{ fontFamily: "var(--mono)", fontSize: 30, letterSpacing: "0.24em", color: "var(--cyan)" }}>{code}</div>
            <div className="meta" style={{ marginTop: 6, fontSize: 10.5, color: "var(--text-faint)" }}>
              Expires {new Date(expires).toLocaleTimeString()}
            </div>
            <div className="section" style={{ marginTop: 12 }}>
              <span className="section-title">On the Windows laptop</span>
              <code
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  background: "rgba(4,8,13,0.8)",
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                  padding: "9px 10px",
                  wordBreak: "break-all",
                  display: "block",
                  lineHeight: 1.7,
                }}
              >
                bun run companion/index.ts --server http://127.0.0.1:8787 --code {code}
              </code>
              <span className="hint">
                Both devices must reach the same AELI core. For a phone, use the laptop's local address instead of 127.0.0.1.
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="section">
        <span className="section-title">Connected devices ({online.length} online)</span>
        {devices.length === 0 && <p className="empty">No companion is paired yet. AELI can only control devices that you pair here.</p>}
        {devices.map((d) => (
          <div className="item" key={d.id}>
            <div style={{ color: d.status === "online" ? "var(--ok)" : "var(--text-faint)", marginTop: 2 }}>
              {d.platform === "android" ? <IconPhone /> : <IconLaptop />}
            </div>
            <div className="body">
              <div className="title">{d.name}</div>
              <div className="meta">
                {d.status} · {d.platform} {d.lastSeen ? `· seen ${new Date(d.lastSeen).toLocaleTimeString()}` : ""}
              </div>
            </div>
            {d.status !== "revoked" && (
              <button className="btn ghost danger" onClick={() => revoke(d.id, d.name)}>
                Revoke
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="section">
        <span className="section-title">What the companion can do</span>
        <p className="empty" style={{ padding: 0 }}>
          {desktopOnline
            ? "Launch approved applications only (Calculator, File Explorer, VS Code, Notepad, Paint, Edge, Chrome), open links, search files, control media, set volume, mute, show notifications, take screenshots, capture the screen for screen awareness, and run the floating window with a tray icon and global shortcuts. Closing an application, opening a file and sending a message need your confirmation. There is no shell and no administrator access."
            : "The Windows companion provides approved app launch, file search, media and volume control, notifications, screenshots, screen capture for screen awareness and the floating window once it is connected."}
        </p>
        <p className="empty" style={{ padding: 0 }}>
          The companion uses a fixed action list. It never runs shell text sent from the network.
        </p>
      </div>
    </Panel>
  );
}

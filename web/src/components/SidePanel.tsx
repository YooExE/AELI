import { IconChip, IconLaptop, IconPhone } from "./Icons.tsx";
import type { Device, Memory, Provider, Reminder, Routine, Settings } from "../types.ts";

interface Props {
  devices: Device[];
  provider: Provider;
  settings: Settings;
  memories: Memory[];
  routines: Routine[];
  reminders: Reminder[];
  onQuick: (text: string) => void;
  onOpen: (panel: string) => void;
}

export default function SidePanel({ devices, provider, settings, memories, routines, reminders, onQuick, onOpen }: Props) {
  const online = devices.filter((d) => d.status === "online");
  const desktop = devices.find((d) => d.platform === "windows" || d.platform === "desktop");

  return (
    <aside className="side">
      <div>
        <h2>System</h2>
        <div className="card">
          <div className="device-row">
            <span className={`status-dot ${provider.configured ? "online" : "offline"}`} />
            <div className="meta">
              <div className="name">{provider.configured ? `${provider.provider} · ${provider.model}` : "Reasoning offline"}</div>
              <div className="kind">{provider.configured ? "model connected" : "device actions only"}</div>
            </div>
          </div>
          <div className="device-row">
            <span className={`status-dot ${online.length ? "online" : "offline"}`} />
            <div className="meta">
              <div className="name">{online.length ? `${online.length} device online` : "No device online"}</div>
              <div className="kind">{desktop ? desktop.name : "pair a companion"}</div>
            </div>
          </div>
          <div className="device-row">
            <span className={`status-dot ${settings.memoryEnabled ? "online" : "offline"}`} />
            <div className="meta">
              <div className="name">{memories.length} memories</div>
              <div className="kind">{settings.memoryEnabled ? "memory active" : "memory off"}</div>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h2>Devices</h2>
        <div className="card">
          {devices.length === 0 && <div className="empty">No companion is paired.</div>}
          {devices.slice(0, 4).map((d) => (
            <div className="device-row" key={d.id}>
              <span style={{ color: d.status === "online" ? "var(--ok)" : "var(--text-faint)" }}>
                {d.platform === "android" ? <IconPhone size={16} /> : <IconLaptop size={16} />}
              </span>
              <div className="meta">
                <div className="name">{d.name}</div>
                <div className="kind">{d.status}</div>
              </div>
            </div>
          ))}
          <button className="btn" style={{ marginTop: 8, width: "100%", justifyContent: "center" }} onClick={() => onOpen("devices")}>
            Manage devices
          </button>
        </div>
      </div>

      <div>
        <h2>Quick actions</h2>
        <div className="quick">
          <button onClick={() => onQuick("Open the browser")}>Open browser</button>
          <button onClick={() => onQuick("What do I have scheduled today?")}>Today's schedule</button>
          <button onClick={() => onQuick("Activate study mode")}>Study mode</button>
          <button onClick={() => onOpen("routines")}>Routines ({routines.length})</button>
          <button onClick={() => onOpen("modules")}>Modules and tasks</button>
        </div>
      </div>

      {(reminders.length > 0 || routines.length > 0) && (
        <div>
          <h2>Open reminders</h2>
          <div className="card">
            {reminders.length === 0 && <div className="empty">No open reminders.</div>}
            {reminders.slice(0, 4).map((r) => (
              <div className="device-row" key={r.id}>
                <IconChip size={15} />
                <div className="meta">
                  <div className="name">{r.text}</div>
                  <div className="kind">{r.due_at ? new Date(r.due_at).toLocaleString() : "no time"}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}

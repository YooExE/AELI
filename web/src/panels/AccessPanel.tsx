import { useState } from "react";
import Panel from "../components/Panel.tsx";
import { patch } from "../lib/api.ts";
import type { Access, Settings } from "../types.ts";

interface Props {
  settings: Settings;
  desktopOnline: boolean;
  onClose: () => void;
  onChanged: () => void;
  toast: (text: string, kind?: "ok" | "error") => void;
}

interface Row {
  key: keyof Access;
  label: string;
  note: string;
  tone?: "care" | "limited";
}

const ROWS: Row[] = [
  { key: "weather", label: "Weather", note: "Current conditions and the forecast. Works without a key." },
  { key: "web", label: "Web search and pages", note: "Search the web and read a page. AELI answers from the result and names the source." },
  { key: "apps", label: "Open, switch and close apps", note: "Uses the Windows companion on this laptop." },
  { key: "media", label: "Media and sound", note: "Play, pause, skip, volume and mute." },
  { key: "files", label: "Your files", note: "Finds files by name in Desktop, Documents, Downloads, Pictures and Projects." },
  { key: "screen", label: "The screen", note: "Screen awareness and screenshots. Needs Screen awareness turned on in Settings." },
  { key: "keyboard", label: "Keyboard typing", note: "Types into the window in front. Turn this on only when you need it.", tone: "care" },
  {
    key: "messages",
    label: "WhatsApp sending",
    note: "Needs WhatsApp Desktop and a phone number with country code. Reading chats is not supported in this version.",
    tone: "limited",
  },
];

export default function AccessPanel({ settings, desktopOnline, onClose, onChanged, toast }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  const update = async (data: Partial<Settings>, key: string) => {
    setBusy(key);
    try {
      await patch("/api/settings", data);
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const toggle = (key: keyof Access, value: boolean) =>
    void update({ access: { ...settings.access, [key]: value } }, key);

  return (
    <Panel title="Access" onClose={onClose}>
      <div className="section">
        <span className="section-title">Device access</span>
        <p className="hint" style={{ marginTop: 0 }}>
          AELI asks before she touches anything. Turn a switch off and the matching action is refused, even if you ask for it.
        </p>
        {ROWS.map((row) => {
          const on = settings.access[row.key];
          return (
            <div className="access-row" key={row.key}>
              <div className="meta">
                <div className="name">
                  {row.label}
                  {row.tone === "limited" && <span className="tag">partial</span>}
                  {row.tone === "care" && <span className="tag warn">care</span>}
                </div>
                <div className="kind">{row.note}</div>
              </div>
              <button
                className={`switch ${on ? "on" : ""}`}
                onClick={() => toggle(row.key, !on)}
                disabled={busy === row.key}
                aria-pressed={on}
                aria-label={`${row.label} ${on ? "on" : "off"}`}
              >
                <span />
              </button>
            </div>
          );
        })}
        <p className="hint">
          {desktopOnline
            ? "The Windows companion is online. Laptop actions can run."
            : "The Windows companion is offline. Laptop actions will fail until it is started."}
        </p>
      </div>

      <div className="section">
        <span className="section-title">Weather place</span>
        <div className="field">
          <label>Your city</label>
          <input
            defaultValue={settings.location}
            placeholder="For example Pune"
            onBlur={(e) => e.target.value.trim() !== settings.location && update({ location: e.target.value.trim() }, "location")}
          />
          <span className="hint">
            The weather uses this city. Leave it empty and AELI asks the network for an approximate place. Press Tab after
            typing to save.
          </span>
        </div>
      </div>

      <div className="section">
        <span className="section-title">Who built AELI</span>
        <div className="field">
          <label>Creator</label>
          <input
            defaultValue={settings.creator}
            placeholder="Yogesh"
            onBlur={(e) => e.target.value.trim() !== settings.creator && update({ creator: e.target.value.trim() }, "creator")}
          />
          <span className="hint">AELI says this name when someone asks who made her. The name is also saved in her memory.</span>
        </div>
      </div>

      <div className="section">
        <span className="section-title">Not in this version</span>
        <p className="hint" style={{ marginTop: 0 }}>
          Reading WhatsApp or other message apps is not supported yet. AELI can send one message but cannot read a chat. She
          also cannot hear one person better than another: while she is awake she listens to the room, so other voices can wake
          her.
        </p>
      </div>
    </Panel>
  );
}

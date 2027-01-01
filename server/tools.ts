import { addMemory, searchMemories } from "./memory.ts";
import { callDevice, deviceOnline, onlineDesktop, deviceSummary } from "./devices/hub.ts";
import { audit } from "./audit.ts";
import { db, id, now } from "./db.ts";
import { listRoutines, runRoutine, type RoutineStep } from "./automation.ts";
import { getSettings, type Settings } from "./settings.ts";
import { addModuleItem, listModuleItems } from "./modules.ts";
import { weatherReport } from "./weather.ts";
import { readPage, webSearch } from "./web.ts";
import { screenAllowed } from "./screen.ts";
import { changeSetting, settingsSnapshot, toolCatalog } from "./settings-registry.ts";

export type Risk = "safe" | "sensitive" | "destructive";

export interface ToolDef {
  name: string;
  description: string;
  risk: Risk;
  /** "desktop" tools need the paired Windows companion. */
  device?: "desktop";
  /** Which owner-granted access switch this tool needs. */
  access?: keyof Settings["access"];
  /** 
   * Consequential actions need an explicit yes from the owner before they run.
   */
  confirm?: boolean;
  params: Record<string, { type: "string" | "number" | "boolean"; description: string; required?: boolean }>;
}

export const TOOLS: ToolDef[] = [
  {
    name: "open_app",
    description:
      "Launch an approved application on the owner's Windows laptop. Approved names: calculator, file explorer, vs code, notepad, paint, edge, chrome. Nothing else can be launched.",
    risk: "sensitive",
    device: "desktop",
    access: "apps",
    params: { target: { type: "string", description: "Approved app: calculator, file explorer, vs code, notepad, paint, edge or chrome.", required: true } },
  },
  {
    name: "switch_app",
    description: "Bring an already running application to the front.",
    risk: "sensitive",
    device: "desktop",
    access: "apps",
    params: { target: { type: "string", description: "Application or window name.", required: true } },
  },
  {
    name: "close_app",
    description: "Close a running application. Destructive: needs owner confirmation.",
    risk: "destructive",
    device: "desktop",
    access: "apps",
    params: { target: { type: "string", description: "Application or window name.", required: true } },
  },
  {
    name: "open_path",
    description:
      "Open a file or folder that the owner chose, inside Desktop, Documents, Downloads or Pictures. Program and script files are refused. Needs owner confirmation.",
    risk: "sensitive",
    confirm: true,
    device: "desktop",
    access: "files",
    params: { path: { type: "string", description: "Absolute path on the laptop inside Desktop, Documents, Downloads or Pictures.", required: true } },
  },
  {
    name: "open_url",
    description: "Open a website in the default browser.",
    risk: "sensitive",
    device: "desktop",
    access: "apps",
    params: { url: { type: "string", description: "Full http or https URL.", required: true } },
  },
  {
    name: "search_files",
    description: "Search files on the laptop by name inside permitted folders.",
    risk: "safe",
    device: "desktop",
    access: "files",
    params: {
      query: { type: "string", description: "File name or part of it.", required: true },
      limit: { type: "number", description: "Maximum results, default 10." },
    },
  },
  {
    name: "media_control",
    description: "Control media playback on the laptop.",
    risk: "sensitive",
    device: "desktop",
    access: "media",
    params: { action: { type: "string", description: "One of: play_pause, next, previous, stop.", required: true } },
  },
  {
    name: "set_volume",
    description: "Set the laptop master volume between 0 and 100.",
    risk: "sensitive",
    device: "desktop",
    access: "volume",
    params: { level: { type: "number", description: "Volume 0-100.", required: true } },
  },
  {
    name: "mute_system",
    description: "Mute or unmute the laptop.",
    risk: "sensitive",
    device: "desktop",
    access: "volume",
    params: { muted: { type: "boolean", description: "true to mute, false to unmute.", required: true } },
  },
  {
    name: "screenshot",
    description: "Take a screenshot on the laptop and save it. Needs Screen awareness turned on.",
    risk: "sensitive",
    device: "desktop",
    access: "screen",
    params: {},
  },
  {
    name: "show_notification",
    description: "Show a notification on the owner's Windows laptop (title and short message).",
    risk: "sensitive",
    device: "desktop",
    access: "apps",
    params: {
      title: { type: "string", description: "Short title, default AELI." },
      message: { type: "string", description: "The notification text, up to 200 characters.", required: true },
    },
  },
  {
    name: "system_info",
    description: "Read the laptop system information: OS, CPU, memory, battery, disk.",
    risk: "safe",
    device: "desktop",
    params: {},
  },
  {
    name: "save_memory",
    description: "Store one durable fact about the owner. Use for preferences, goals, projects, routines.",
    risk: "safe",
    params: {
      category: { type: "string", description: "preferences | goals | projects | conversations | learning | routines | devices" },
      content: { type: "string", description: "One short sentence, third person.", required: true },
    },
  },
  {
    name: "search_memory",
    description: "Find stored memories about the owner.",
    risk: "safe",
    params: { query: { type: "string", description: "Words to search for.", required: true } },
  },
  {
    name: "create_reminder",
    description: "Create a reminder.",
    risk: "safe",
    params: {
      text: { type: "string", description: "What to remember.", required: true },
      due: { type: "string", description: "ISO date or time, optional." },
    },
  },
  {
    name: "list_reminders",
    description: "List open reminders.",
    risk: "safe",
    params: {},
  },
  {
    name: "list_devices",
    description: "List connected devices and their real online status.",
    risk: "safe",
    params: {},
  },
  {
    name: "change_setting",
    description:
      "Change one AELI setting when the owner asks to change how AELI behaves, for example the language, speaking speed, voice volume, captions, wake word, response style, memory, screen awareness or voice provider. Valid setting ids and values: " +
      toolCatalog() +
      ". Access switches use access.weather, access.web, access.apps, access.media, access.volume, access.files, access.screen, access.keyboard and access.messages with true or false. Never invent a setting id. If a request is ambiguous, ask one short question before changing anything.",
    risk: "safe",
    params: {
      setting: { type: "string", description: "Setting id from the list, for example languageMode or voiceRate.", required: true },
      value: { type: "string", description: "New value: true or false, a number, or one of the allowed words.", required: true },
    },
  },
  {
    name: "list_settings",
    description: "Read the current value of AELI settings and the list of valid setting ids. Use it before answering a question about settings.",
    risk: "safe",
    params: {},
  },
  {
    name: "add_module_item",
    description: "Add an item to one of the owner's modules: academics, fitness, cybersecurity, projects or productivity.",
    risk: "safe",
    params: {
      module: { type: "string", description: "academics | fitness | cybersecurity | projects | productivity", required: true },
      title: { type: "string", description: "Short title.", required: true },
      kind: { type: "string", description: "task | note | exam | assignment | workout | milestone" },
      detail: { type: "string", description: "Longer detail, optional." },
      due: { type: "string", description: "ISO date, optional." },
    },
  },
  {
    name: "list_module_items",
    description: "List items in the owner's modules, optionally for one module.",
    risk: "safe",
    params: { module: { type: "string", description: "Module key, optional." } },
  },
  {
    name: "list_routines",
    description: "List the owner's approved automation routines.",
    risk: "safe",
    params: {},
  },
  {
    name: "run_routine",
    description: "Run one approved automation routine by name.",
    risk: "sensitive",
    params: { name: { type: "string", description: "Routine name.", required: true } },
  },
  {
    name: "weather",
    description:
      "Current weather and the forecast for a place. Answers 'what is the weather'. Use the owner's saved city when no place is given.",
    risk: "safe",
    access: "weather",
    params: {
      place: { type: "string", description: "City name, optional. Leave empty for the owner's city." },
      when: { type: "string", description: "'today' or 'tomorrow', optional." },
    },
  },
  {
    name: "web_search",
    description:
      "Search the public web. Use this for news, facts, prices, people, sport and anything you do not already know. Then use read_page for detail.",
    risk: "safe",
    access: "web",
    params: {
      query: { type: "string", description: "The search words.", required: true },
      limit: { type: "number", description: "How many results, 1 to 8. Default 5." },
    },
  },
  {
    name: "read_page",
    description: "Read the readable text of one web page, for example a search result the owner asked about.",
    risk: "safe",
    access: "web",
    params: { url: { type: "string", description: "Complete http or https link.", required: true } },
  },
  {
    name: "send_whatsapp",
    description:
      "Send one WhatsApp message from the owner's laptop. Needs WhatsApp Desktop and the phone number with country code. The message is opened and confirmed with Enter.",
    risk: "sensitive",
    device: "desktop",
    access: "messages",
    params: {
      phone: { type: "string", description: "Phone number with country code, digits only or with + and spaces.", required: true },
      message: { type: "string", description: "The exact message text.", required: true },
    },
  },
  {
    name: "type_text",
    description: "Type text into the window that is currently in front on the laptop. Use only when the owner asks.",
    risk: "sensitive",
    device: "desktop",
    access: "keyboard",
    params: { text: { type: "string", description: "Text to type, up to 800 characters.", required: true } },
  },
  {
    name: "press_keys",
    description: "Press one key or key combination in the front window, for example {ENTER} or ^s for Control+S.",
    risk: "sensitive",
    device: "desktop",
    access: "keyboard",
    params: { keys: { type: "string", description: "SendKeys text, for example {ENTER}, {TAB}, ^s, %{F4}.", required: true } },
  },
];

/** Strict allowlist for launching applications. The model can only pick one of these. */
const ALLOWED_APPS: Record<string, string> = {
  calculator: "calculator",
  calc: "calculator",
  fileexplorer: "file_explorer",
  explorer: "file_explorer",
  files: "file_explorer",
  vscode: "vscode",
  code: "vscode",
  visualstudiocode: "vscode",
  notepad: "notepad",
  paint: "paint",
  mspaint: "paint",
  edge: "edge",
  microsoftedge: "edge",
  chrome: "chrome",
  googlechrome: "chrome",
};

export function allowedApp(target: string): string | null {
  const key = target.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ALLOWED_APPS[key] ?? null;
}

/** Program, script and shortcut files cannot be opened through open_path. */
const BLOCKED_EXT = /\.(exe|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|lnk|reg|hta|cpl|jar|appref-ms|url|scf|inf|gadget|dll)$/i;

/** Only files under the owner's own Desktop, Documents, Downloads or Pictures. */
export function safeUserPath(raw: string): { ok: boolean; path: string; reason?: string } {
  const p = raw.trim().replace(/^"|"$/g, "");
  if (!p) return { ok: false, path: p, reason: "No path was given." };
  if (p.includes("..") || !/^[A-Za-z]:[\\/]/.test(p)) {
    return { ok: false, path: p, reason: "Use a full path inside Desktop, Documents, Downloads or Pictures." };
  }
  if (BLOCKED_EXT.test(p)) {
    return { ok: false, path: p, reason: "Program, script and shortcut files cannot be opened this way." };
  }
  const home = (process.env.USERPROFILE ?? "").replace(/\\/g, "/").toLowerCase().replace(/\/$/, "");
  const norm = p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  if (!home) return { ok: false, path: p, reason: "The user folder is not known on this computer." };
  const roots = ["desktop", "documents", "downloads", "pictures", "onedrive/desktop", "onedrive/documents", "onedrive/pictures"];
  if (!roots.some((root) => norm.startsWith(`${home}/${root}/`) || norm === `${home}/${root}`)) {
    return { ok: false, path: p, reason: "That path is outside Desktop, Documents, Downloads and Pictures." };
  }
  return { ok: true, path: p };
}

function pendingSummary(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "close_app":
      return `Close ${asString(args.target, "an application")}`;
    case "open_path":
      return `Open ${asString(args.path, "a file")}`;
    case "send_whatsapp":
      return `Send a WhatsApp message to ${asString(args.phone, "a number")}`;
    case "type_text":
      return `Type text into the front window: "${asString(args.text).slice(0, 60)}"`;
    case "press_keys":
      return `Press ${asString(args.keys)} in the front window`;
    default:
      return `Run ${name} on ${asString(args.target ?? args.path ?? args.url ?? "the laptop")}`;
  }
}

const ACCESS_LABEL: Record<keyof Settings["access"], string> = {
  weather: "weather",
  web: "web search",
  apps: "applications",
  media: "media",
  volume: "sound control",
  files: "your files",
  screen: "the screen",
  keyboard: "keyboard typing",
  messages: "WhatsApp sending",
};

export function toolsForLlm(deviceAvailable: boolean) {
  return TOOLS.filter((t) => !t.device || deviceAvailable).map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(t.params).map(([key, p]) => [key, { type: p.type, description: p.description }]),
        ),
        required: Object.entries(t.params)
          .filter(([, p]) => p.required)
          .map(([key]) => key),
        additionalProperties: false,
      },
    },
  }));
}

export interface ToolOutcome {
  ok: boolean;
  summary: string;
  data?: unknown;
  /** Set when the action needs the owner's explicit yes before it runs. */
  needsConfirmation?: boolean;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function desktopOrFail() {
  const deviceId = onlineDesktop();
  if (!deviceId) {
    return { deviceId: null as string | null, error: "The Windows companion is not connected. Nothing was executed." };
  }
  return { deviceId, error: null as string | null };
}

async function desktopTool(deviceId: string, action: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const result = await callDevice(deviceId, action, args);
  audit("device", `device.${action}`, { args, result: result.summary, data: result.data }, result.ok ? "ok" : "error");
  return { ok: result.ok, summary: result.summary, data: result.data };
}

/** Run a tool. `confirmed` must be true for destructive actions. */
export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  opts: { confirmed?: boolean } = {},
): Promise<ToolOutcome> {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) return { ok: false, summary: `Unknown tool: ${name}.` };

  if (def.access) {
    const access = getSettings().access;
    if (access[def.access] === false) {
      return {
        ok: false,
        summary: `Access for ${ACCESS_LABEL[def.access]} is off. The owner can turn it on in the Access panel. Nothing was executed.`,
      };
    }
  }

  if (def.risk === "destructive" && !opts.confirmed) {
    return { ok: false, summary: `This needs your confirmation first.`, needsConfirmation: true };
  }
  if (def.confirm === true && !opts.confirmed) {
    return { ok: false, summary: `This needs your confirmation first.`, needsConfirmation: true };
  }

  switch (name) {
    case "open_app":
    case "switch_app":
    case "close_app":
    case "open_path":
    case "open_url":
    case "search_files":
    case "media_control":
    case "set_volume":
    case "mute_system":
    case "screenshot":
    case "system_info": {
      // Validate the request before it reaches the companion.
      if (name === "open_url" && !/^https?:\/\//i.test(asString(args.url))) {
        return { ok: false, summary: "Only http and https links can be opened." };
      }
      if (name === "open_app") {
        const requested = asString(args.target);
        const canonical = allowedApp(requested);
        if (!canonical) {
          return {
            ok: false,
            summary: `"${requested}" is not on the approved app list. AELI can open Calculator, File Explorer, VS Code, Notepad, Paint, Edge or Chrome.`,
          };
        }
        args = { target: canonical };
      }
      if (name === "open_path") {
        const checked = safeUserPath(asString(args.path));
        if (!checked.ok) return { ok: false, summary: checked.reason ?? "That path is not allowed." };
        args = { path: checked.path };
      }
      if (name === "screenshot" && !screenAllowed()) {
        return { ok: false, summary: "Screen awareness is off. Turn it on in Settings, section Desktop and Screen Awareness." };
      }
      const { deviceId, error } = desktopOrFail();
      if (error || !deviceId) return { ok: false, summary: error ?? "No device." };
      if (name === "open_url") return desktopTool(deviceId, name, { url: asString(args.url) });
      if (name === "set_volume") {
        const level = Math.max(0, Math.min(100, Math.round(asNumber(args.level))));
        return desktopTool(deviceId, name, { level });
      }
      return desktopTool(deviceId, name, args);
    }

    case "save_memory": {
      try {
        const memory = addMemory(asString(args.category, "preferences"), asString(args.content), "conversation");
        return { ok: true, summary: `Stored in memory: ${memory.content}`, data: memory };
      } catch (err) {
        return { ok: false, summary: (err as Error).message };
      }
    }

    case "search_memory": {
      const results = searchMemories(asString(args.query));
      return {
        ok: true,
        summary: results.length ? `Found ${results.length} memories.` : "No matching memories.",
        data: results.map((m) => ({ id: m.id, category: m.category, content: m.content })),
      };
    }

    case "create_reminder": {
      const text = asString(args.text).trim();
      if (!text) return { ok: false, summary: "The reminder text is empty." };
      const dueRaw = asString(args.due);
      const due = dueRaw ? Date.parse(dueRaw) : NaN;
      const reminderId = id("rem");
      db.query("INSERT INTO reminders (id, text, due_at, done, created_at) VALUES (?, ?, ?, 0, ?)").run(
        reminderId,
        text,
        Number.isFinite(due) ? due : null,
        now(),
      );
      return {
        ok: true,
        summary: Number.isFinite(due) ? `Reminder set for ${new Date(due).toLocaleString()}.` : "Reminder saved without a time.",
        data: { id: reminderId, text, due: Number.isFinite(due) ? due : null },
      };
    }

    case "list_reminders": {
      const rows = db.query("SELECT id, text, due_at FROM reminders WHERE done = 0 ORDER BY due_at IS NULL, due_at").all();
      return { ok: true, summary: `${rows.length} open reminders.`, data: rows };
    }

    case "list_devices":
      return { ok: true, summary: "Device list read.", data: deviceSummary() };

    case "list_settings": {
      const rows = settingsSnapshot().map((s) => ({
        id: s.id,
        label: s.label,
        value: s.value,
        display: s.display,
        type: s.type,
        values: s.values,
        scope: s.scope,
      }));
      return { ok: true, summary: `${rows.length} settings read.`, data: rows };
    }

    case "change_setting": {
      const outcome = await changeSetting(
        { setting: asString(args.setting), value: args.value },
        { confirmed: opts.confirmed === true, actor: "aeli" },
      );
      return {
        ok: outcome.ok,
        summary: outcome.summary,
        data: outcome.setting ? { setting: outcome.setting } : undefined,
        needsConfirmation: outcome.needsConfirmation,
      };
    }

    case "add_module_item": {
      try {
        const item = addModuleItem({
          module: asString(args.module, "productivity"),
          title: asString(args.title),
          kind: asString(args.kind) || undefined,
          detail: asString(args.detail) || undefined,
          due: asString(args.due) || undefined,
        });
        return { ok: true, summary: `Added "${item.title}" to ${item.module}.`, data: item };
      } catch (err) {
        return { ok: false, summary: (err as Error).message };
      }
    }

    case "list_module_items": {
      const items = listModuleItems(asString(args.module) || undefined);
      return { ok: true, summary: `${items.length} items.`, data: items.slice(0, 40) };
    }

    case "weather":
      return weatherReport(args.place, args.when);

    case "web_search":
      return webSearch(args.query, args.limit);

    case "read_page":
      return readPage(args.url);

    case "send_whatsapp": {
      const { deviceId, error } = desktopOrFail();
      if (error || !deviceId) return { ok: false, summary: error ?? "No device." };
      const phone = asString(args.phone).replace(/[^0-9+]/g, "");
      const message = asString(args.message).slice(0, 1200);
      if (phone.replace(/\D/g, "").length < 8) return { ok: false, summary: "I need the phone number with its country code." };
      if (!message.trim()) return { ok: false, summary: "The message text is empty." };
      return desktopTool(deviceId, "send_whatsapp", { phone, message });
    }

    case "type_text": {
      const { deviceId, error } = desktopOrFail();
      if (error || !deviceId) return { ok: false, summary: error ?? "No device." };
      const text = asString(args.text).slice(0, 800);
      if (!text) return { ok: false, summary: "There is no text to type." };
      return desktopTool(deviceId, "type_text", { text });
    }

    case "press_keys": {
      const { deviceId, error } = desktopOrFail();
      if (error || !deviceId) return { ok: false, summary: error ?? "No device." };
      const keys = asString(args.keys).slice(0, 60);
      if (!keys) return { ok: false, summary: "There is no key to press." };
      return desktopTool(deviceId, "press_keys", { keys });
    }

    case "show_notification": {
      const { deviceId, error } = desktopOrFail();
      if (error || !deviceId) return { ok: false, summary: error ?? "No device." };
      const message = asString(args.message).replace(/\s+/g, " ").trim().slice(0, 200);
      if (!message) return { ok: false, summary: "The notification text is empty." };
      const title = asString(args.title).replace(/\s+/g, " ").trim().slice(0, 60) || "AELI";
      return desktopTool(deviceId, "notify", { title, message });
    }

    case "list_routines":
      return { ok: true, summary: "Routine list read.", data: listRoutines() };

    case "run_routine": {
      const routine = listRoutines().find((r) => r.name.toLowerCase() === asString(args.name).toLowerCase());
      if (!routine) return { ok: false, summary: `No routine named "${asString(args.name)}".` };
      const result = await runRoutine(routine.id);
      return { ok: result.ok, summary: result.summary, data: result.steps };
    }

    default:
      return { ok: false, summary: `Tool ${name} is not implemented.` };
  }
}

/** The small deterministic command set used when no LLM is configured. */
export async function localCommand(text: string): Promise<ToolOutcome | null> {
  const t = text.trim().toLowerCase();

  const say = /^(stop speaking|be quiet|silence)$/.test(t);
  if (say) return { ok: true, summary: "Stopped.", data: { action: "stop_speaking" } };

  // Every device command goes through executeTool, so the owner's Access
  // switches apply here too.
  if (/^(mute|mute the system|mute system)$/.test(t)) return executeTool("mute_system", { muted: true });
  if (/^(unmute|unmute the system)$/.test(t)) return executeTool("mute_system", { muted: false });
  const vol = t.match(/^(?:set )?volume (?:to )?(\d{1,3})/);
  if (vol) return executeTool("set_volume", { level: Math.min(100, Number(vol[1])) });
  const open = t.match(/^(?:open|launch|start)\s+(?:my\s+)?(.+)$/);
  if (open) {
    const target = text.trim().slice(text.trim().toLowerCase().indexOf(open[1]));
    if (/^https?:\/\//.test(target) || /\.(com|org|net|io|dev|in)(\/|$)/.test(target)) {
      const url = /^https?:\/\//.test(target) ? target : `https://${target}`;
      return executeTool("open_url", { url });
    }
    return executeTool("open_app", { target });
  }
  const find = t.match(/^(?:find|search for|look for)\s+(.+)$/);
  if (find) return executeTool("search_files", { query: find[1] });
  if (/^\S*(weather|forecast|temperature)/.test(t) || /^what is the weather/.test(t)) {
    return weatherReport(undefined, /tomorrow/.test(t) ? "tomorrow" : "today");
  }
  const web = t.match(/^(?:search the web|search online|google|look up)\s+(?:for\s+)?(.+)$/);
  if (web) {
    const result = await webSearch(web[1], 5);
    const hits = (result.data as { results?: Array<{ title: string; url: string }> } | undefined)?.results ?? [];
    return { ...result, summary: hits.length ? `${result.summary} Top result: ${hits[0].title}.` : result.summary };
  }
  if (/^take a screenshot$|^screenshot$/.test(t)) return executeTool("screenshot", {});
  const remember = text.match(/^(?:remember|please remember|note)\s+(?:that\s+)?(.+)$/i);
  if (remember) return executeTool("save_memory", { category: "preferences", content: remember[1] });

  return null;
}

export function deviceStatusText(): string {
  const desktop = onlineDesktop();
  if (!desktop) return "The Windows companion is not connected.";
  const devices = deviceSummary();
  const d = devices.find((x) => x.id === desktop);
  return `${d?.name ?? "Windows laptop"} is connected.`;
}

export function memoryEnabled(): boolean {
  return getSettings().memoryEnabled;
}

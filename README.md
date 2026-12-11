# AELI — Artificial Extraordinary Learning Intelligence

A personal AI system with its own memory, a voice, and a real connection to your Windows laptop.
AELI listens, thinks, remembers, and runs approved actions on paired devices.

![AELI core](docs/screenshots/core.png)

This build is **Phase 1 and Phase 2**: a working core with voice, memory and reasoning, plus a
Windows companion that really controls the laptop. The Android companion is not built yet — see
[`docs/android.md`](docs/android.md) for the honest status and the plan.

---

## What works right now

| Area | Status | Notes |
| --- | --- | --- |
| Voice-only interface | Works | Orb stage with a fading speech line at the bottom centre. Panels open from the left rail |
| Animated AELI orb | Works | One canvas; states: idle, listening, processing, analysing, speaking, executing, attention |
| Speech to text | Works in Edge and Chrome | Browser Web Speech API. Wake word is matched on this device |
| Wake and sleep | Works | Turn the mic on once. While asleep only the wake word acts, and other speech is ignored. After waking, every sentence is a request until you say "go to sleep", "stop listening" or "goodbye" |
| Voice activation | On by default | Can be turned off in Settings for an always-listening conversation mode |
| Voice output | Works | Local system voices, soft feminine voice chosen automatically, speed and pitch control. The name is spoken "Ay-lee" |
| Voice interruption | Works, needs a clear voice | Speak while AELI talks and she stops. A loud noise alone does not stop her. Turn it off in Settings |
| Echo prevention | Works | One microphone pipeline with echo cancellation and noise suppression when the browser has them. While she speaks, her own words are matched against the reply and dropped |
| Manual stop | Works | The Stop button, the Escape key, and "stop speaking" always stop the voice and the current request |
| Stop speaking | Works | Button, Escape, or say "stop speaking" |
| Weather | Works | Open-Meteo, no key. Uses the city in the Access panel, or an approximate place |
| Web search and pages | Works | DuckDuckGo results with a Wikipedia fallback, and readable page text. No key |
| Access panel | Works | An on or off switch for each kind of device access; a refused switch stops the action on the server |
| Creator | Saved | AELI knows that Yogesh built her. The name is in the system prompt and in her memory |
| Reasoning | Works if a model is connected | Pluggable, OpenAI-compatible provider. Without a key AELI says so and does not pretend |
| Multi-perspective answers | Works with a model | Detailed mode adds a real second analysis pass for complex questions |
| Memory | Works | SQLite on this machine, eight categories, view, edit, delete, disable, export |
| Conversations | Works | Stored locally, list, reopen, delete |
| Device pairing | Works | One-time six digit code, hashed device token |
| Windows companion | Works | Real PowerShell actions, tested on Windows 11 ARM64 |
| WhatsApp sending | Partial | Opens the chat with the message and presses Enter when the WhatsApp window is in front. Needs WhatsApp Desktop. Reading chats is not built |
| Routines | Works | Ordered steps, stops at the first real failure |
| Modules | Works | Academics, fitness, cybersecurity, projects, productivity |
| Audit log | Works | Every action, memory change and confirmation |
| Android companion | Not built | No Android SDK in the build environment. The web interface works on Android today |
| Notifications from the phone | Not built | Needs the native Android notification listener |

AELI never prints "done" for an action it did not complete. Every result you see comes from the
device that ran the action.

---

## Requirements

- [Bun](https://bun.sh) 1.2 or newer. This project uses Bun for the server, the build and the companion.
- Windows 11 for the companion. Tested on Windows 11 ARM64 (Snapdragon).
- Edge or Chrome for voice input. The interface works without voice in any modern browser.

There is no Node.js or Python requirement.

## Start

```bash
bun install
bun run dev
```

Open <http://127.0.0.1:5173>. On the first run you create the owner account. It stays in
`data/aeli.db` on this machine.

For a single production server that serves the built interface:

```bash
bun run build
bun run start        # http://127.0.0.1:8787
```

## Connect a reasoning model

Without a model, AELI can still run device commands and manage memory, but it cannot reason.
It tells you this instead of inventing an answer.

### Free, with no account

The default setting uses the Kilo AI Gateway. It needs no sign-up and no key.

```ini
AELI_LLM_PROVIDER=kilo
AELI_LLM_MODEL=kilo-auto/free
```

The free lane allows about 200 requests an hour. A normal answer uses one request, and an answer
That runs a laptop action uses two.

If the gateway says your free limit is used up, switch to the Pollinations lane:

```ini
AELI_LLM_PROVIDER=pollinations
AELI_LLM_MODEL=openai-fast
```

Pollinations needs no key too, but it is much slower: about one reply each 45 seconds.
For a faster and larger model, add a key from another provider below.

### With your own key

Edit `.env`:

```ini
AELI_LLM_PROVIDER=openai      # kilo | pollinations | openai | byteplus | groq | openrouter | ollama | custom
AELI_LLM_API_KEY=sk-...
AELI_LLM_MODEL=gpt-4o-mini
```

Presets fill in the base address for Kilo, Pollinations, OpenAI, BytePlus ModelArk, Groq, OpenRouter and a local Ollama server.
For any other OpenAI-compatible service use `custom` with `AELI_LLM_BASE_URL` and
`AELI_LLM_MODEL`. Restart the core after a change.

The key is read on the server only. It is never sent to the browser.

To test the connection before you use AELI, run:

```bash
bun run model:check
```

It prints the provider, the model list and one real answer from the model. If something is wrong it
prints the exact status and message from the provider.

## Pair the Windows companion

1. Open **Devices** in the interface and press **Create pairing code**.
2. On the laptop run:

```bash
bun run companion --server http://127.0.0.1:8787 --code 123456
```

3. The laptop appears as online. AELI can now act on it.

Useful flags: `--name "My laptop"`, `--debug` to print each action, `--probe` to print the
capabilities without pairing.

### Open the interface on your phone

1. Put the phone and the laptop on the same Wi-Fi.
2. Run `bun run lan`. It prints a phone address such as `http://192.168.1.24:5173`.
3. Open that address in Chrome on the phone and sign in with the same owner account.
4. Press the browser menu and choose **Add to home screen** to open it full screen.

Allow Bun through the Windows firewall when Windows asks. Use this only on a network you trust.
For the single production server, build first, then start the core on the local network:
`bun run build` and `HOST=0.0.0.0 bun run start` (then open `http://<laptop-ip>:8787`).

### What the companion can do

Launch applications, focus a running window, close an application, open files and folders, open
links, search files, control media, set volume, mute, take a screenshot, read system information,
type text into the front window, press keys, and send one WhatsApp message.

### What it cannot do

It cannot change system settings that need administrator rights, read other applications'
notifications or read a WhatsApp chat, or run arbitrary shell text. Its action list is fixed, and
the server rejects anything else.

## Security model

- Owner sessions use a bearer token, stored as a SHA-256 hash, with a 14 day expiry.
- Passwords use PBKDF2 with 210,000 iterations and a per-user salt.
- Each device gets its own random token, stored only as a hash. Revoking a device takes effect at once.
- Pairing codes are six digits, single use, and expire in ten minutes.
- Only signed-in owners can send commands. A device socket can only receive commands for itself.
- Closing an application needs an explicit yes from you. Every confirmation is written to the audit log.
- Sensitive memory is refused automatically: passwords, keys, tokens, card numbers.
- The microphone is only opened when you turn it on, and the interface shows it clearly.
- Audio never goes to the AELI core. The browser's speech service handles it.
- Use HTTPS or a trusted tunnel before you open the core beyond your own machine.

## Architecture

```
server/                 Bun core: HTTP, SSE chat, WebSocket hub
  ai/provider.ts        Pluggable OpenAI-compatible model client
  ai/persona.ts         AELI identity, reasoning rules, prompt assembly
  ai/chat.ts            Conversation turn, tool loop, confirmations
  tools.ts              Tool list, risk levels, real execution
  memory.ts             Memory store and secret filter
  devices/hub.ts        Device registry and request/response over WebSocket
  automation.ts         Routine engine
web/                    React interface (Vite)
companion/              Windows companion, Bun + PowerShell actions
  ps/                   The actual Windows actions
docs/android.md         Android status and plan
```

Flow for a device action:

```
interface → /api/chat → reasoning engine picks a tool → tool router
   → WebSocket to paired companion → PowerShell action → real result
   → same result back to AELI and to the interface
```

The model never touches the operating system directly. It can only choose from the tool list,
and each tool has a risk level and a permission rule.

## Data and privacy

Everything is in `data/`:

- `aeli.db` — accounts, sessions, devices, messages, memories, routines, items, audit log
- `companion.json` — this laptop's device token
- `screenshots/` — screenshots you asked for

Export your data from **Settings → Export my data**. Delete everything from the same panel, or stop
the core and delete the `data` folder.

## Troubleshooting

- **"No reasoning model is connected"** — add the model settings to `.env` and restart.
- **"The Windows companion is not connected"** — start the companion, check that both processes use
  the same address, and look at **Devices** for online status.
- **Microphone blocked** — allow the microphone for the site in the browser settings. The button
  turns red when access is blocked.
- **No voice in the list** — the operating system has no English speech voice installed.
- **Port 5173 busy** — change the port in `web/vite.config.ts`.

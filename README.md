# AELI — Artificial Extraordinary Learning Intelligence

A personal AI system with its own memory, a voice, and a real connection to your Windows laptop.
AELI listens, thinks, remembers, and runs approved actions on paired devices.

This build is **Phase 1 and Phase 2**: a working core with voice, memory and reasoning, plus a
Windows companion that really controls the laptop. The Android companion is not built yet — see
[`docs/android.md`](docs/android.md) for the honest status and the plan.

The source is at **version 1.2.0**. This version adds four language modes (English, Hindi,
Hinglish and Automatic), the **Language & Voice** settings panel, voice-controlled settings and
the ElevenLabs voice layer. The zip files on the release page are still version 1.1.0 and do not
include these changes yet.

---

## Download and run AELI

The ready build is a zip file. There is no installer, no Bun, and no administrator rights.

| Your computer | Direct download |
| --- | --- |
| Windows on ARM (Snapdragon, Surface, Copilot+ PC) | [AELI-Windows-ARM64.zip](https://github.com/YooExE/AELI/releases/latest/download/AELI-Windows-ARM64.zip) |
| Windows 64-bit (Intel or AMD) | [AELI-Windows-x64.zip](https://github.com/YooExE/AELI/releases/latest/download/AELI-Windows-x64.zip) |

1. Unzip the folder. Keep all the files together.
2. Open `Start AELI.cmd`. Windows may show a SmartScreen warning: choose **More info → Run anyway**.
3. The browser opens at <http://127.0.0.1:8787>. Create the owner account.
4. To get answers in under 3 seconds, add a free Groq key to `.env` in that folder.
   See [Connect a reasoning model](#connect-a-reasoning-model). Without a key, AELI uses the
   free lane that needs no account.

All releases are listed at <https://github.com/YooExE/AELI/releases>.

---

## Easy install (Windows, no Bun, no WSL)

Unzip `AELI-Windows-x64.zip` (or `AELI-Windows-ARM64.zip`). Then:

1. Open `Start AELI.cmd`.
2. Wait for the browser to open at <http://127.0.0.1:8787>.
3. Create the owner account. This stays in `data/aeli.db` in the same folder.

That is all. `AELI.exe` already contains its own runtime. You do not need Bun, Node, Python,
WSL, or administrator rights. Keep the AELI window open; close it to stop AELI.

To control the laptop, open **Devices → Create pairing code**, then run
`Start Laptop Companion.cmd` and type the six-digit code. The companion remembers the pairing,
so later you can just run it again.

The release is written to `release/` by:

```bash
bun run package:win            # 64-bit x64
bun run package:win -- --arm64 # Windows on ARM
```

A 64-bit x64 build also runs on Windows 11 ARM64 through the built-in emulation.

Windows may show a SmartScreen warning because the file is not signed. Choose
**More info → Run anyway**. The source is in this folder, so you can check it.

To uninstall, close AELI and delete the folder.

---

## What works right now

| Area | Status | Notes |
| --- | --- | --- |
| Voice-first interface | Works | One halo, five activity dots and one caption at the bottom. A two-line menu opens the panels; there is no sidebar |
| Animated AELI halo | Works | Ice-white fluid rings and three rings of micro-dots; states: idle, listening, thinking, analysing, speaking, executing. Click the halo to start or stop the microphone |
| Speech to text | Works in Edge and Chrome | Browser Web Speech API. Wake word is matched on this device. The recogniser follows the conversation language: `hi-IN` in Hindi mode, `en-IN` otherwise (also accepts the name in Devanagari) |
| Wake and sleep | Works | Turn the mic on once. While asleep only the wake word acts, and other speech is ignored. After waking, every sentence is a request until you say "go to sleep", "stop listening" or "goodbye" |
| Voice activation | On by default | Can be turned off in Settings for an always-listening conversation mode |
| Voice output | Works | Local system voices, soft feminine voice chosen automatically, speed and pitch control, volume control. The name is spoken "Ay-lee". ElevenLabs is the preferred provider when a key is set (see below) |
| Language modes | Core works; tested by API only | Settings → Language &amp; Voice: English, Hindi, Hinglish or Automatic (match the speaker). Hindi replies use Devanagari, Hinglish uses Latin script. The recogniser switches to Hindi (`hi-IN`) in Hindi mode. Voice commands: “switch to Hindi”, “English mein baat karo”, “reply in Hinglish”, “use English by default”. The browser microphone and Hindi speech recognition were not tested after this change |
| Voice-controlled settings | Works | A structured registry of every setting (id, label, type, allowed values, scope, validation). Spoken commands such as “speak slower”, “turn captions off”, “make your voice quieter”, “turn off the wake word” and “screen awareness off” change the same settings store as the Settings panel, even with no model connected. With a model, the `change_setting` tool handles other requests and refuses unknown settings. Turning on screen awareness, startup with Windows or an access switch needs your confirmation; turning them off does not |
| ElevenLabs voice | Built; not tested with a real key | The server holds `ELEVENLABS_API_KEY` and serves audio at `POST /api/tts`; voices come from the owner's real ElevenLabs account (`GET /api/tts/voices`), never hardcoded. No key set today, so AELI uses the computer voices. Audio is not streamed yet. If ElevenLabs fails, AELI falls back to the computer voices |
| Voice captions | Works in Edge; off by default | Settings → Listening → Voice captions. Shows the spoken answer as small lines at the bottom, one line at a time, and fades them after she stops. The full text always stays in the conversation history. The same switch also shows captions in the pop-out window. Tested in Edge 159: the pop-out showed the same caption line as the main window at the same time. Audible speech was not tested |
| Pop Out AELI | Works in Edge; Chrome not tested | **Pop Out AELI** button (top bar or Settings) uses the Document Picture-in-Picture API. The small floating window shows the same orb, microphone, Stop, screen control and optional captions. It renders the same React state through a portal, so it shares the conversation, voice engine and microphone. Tested in Edge 159: open, Back to AELI, Close pop-out, shared captions, shared screen bar and capture from the pop-out. Edge ignores the requested size and opens the window large; use **Compact size** in the pop-out footer to resize it to 380×600. Other browsers get a clear message |
| Screen awareness | Works in Edge; off by default | Settings → **Desktop & Screen Awareness**. AELI takes one screenshot only when you press **Screen**, use the companion, or say “AELI, look at my screen”. Modes: full screen, application window, selected region. A visible bar shows the capture with Stop, Refresh and Clear. No continuous recording. Tested in Edge 159: all three modes, region drag, Cancel, Use this region, Refresh and Clear. The normal browser share picker was not clicked through in the test: Edge was set to auto-select the AELI window. The Windows shortcut captures the whole screen |
| Screen understanding | OCR works in Edge; vision tested by API | Windows built-in OCR reads the text; OCR was tested in Edge with the vision model off. A vision model describes the picture. On this project's Groq key, `qwen/qwen3.8-27b` read a test image correctly. Vision through the browser share flow was not tested. Screen text and description stay in memory for follow-up questions for 5 minutes by default, then expire. The image is not stored |
| Approved Windows actions | Built; companion UI not yet tested on a desktop | Launch only Calculator, File Explorer, VS Code, Notepad, Paint, Edge or Chrome. Open owner-chosen files inside Desktop, Documents, Downloads or Pictures. Show notifications. Opening a file, closing an app and sending a message need your confirmation. No shell and no administrator rights |
| Floating Windows companion | Built; window and hotkeys self-test only | Optional always-on-top, draggable, resizable window with tray icon (show, hide, restore, minimize, listen, capture, exit) and global shortcuts: Ctrl+Shift+Space (show/hide), Ctrl+Shift+A (listen), Ctrl+Shift+S (capture screen). Off until you enable it in Settings |
| Voice interruption | Works | While AELI talks, her own words are ignored, so she cannot answer herself. A short order such as "stop", "wait" or "be quiet" stops her, and so do clear new words that are not part of her answer. The Stop button, a tap on the halo and the Escape key also stop her. Turn it off in Settings |
| Echo prevention | Works | One microphone pipeline with echo cancellation and noise suppression when the browser has them. While she speaks, her own words are matched against the reply and dropped |
| Manual stop | Works | The halo, the Escape key, and "stop speaking" stop the voice and the request. Stop also tells the core to stop, so a device action cannot run after you stop |
| Weather | Works | Open-Meteo, no key. Uses the city in the Access panel, or an approximate place |
| Web search and pages | Works | DuckDuckGo results with a Wikipedia fallback, and readable page text. No key |
| Access panel | Works | An on or off switch for each kind of device access. Every matching tool checks its switch on the server, so a refused switch really stops the action |
| Creator | Saved | AELI knows that Yogesh built her. The name is in the system prompt and in her memory |
| Reasoning | Works if a model is connected | Pluggable, OpenAI-compatible provider. Without a key AELI says so and does not pretend |
| Multi-perspective answers | Works with a model | Detailed mode adds a real second analysis pass for complex questions |
| Memory | Works | SQLite on this machine, eight categories, view, edit, delete, disable, export |
| Conversations | Works | Stored locally, list, reopen, delete |
| Device pairing | Works | One-time six digit code, hashed device token |
| Windows companion | Works | Real PowerShell actions, tested on Windows 11 ARM64. Now also sends the floating window settings, hotkey events and one-shot screen captures over the same secure device WebSocket |
| WhatsApp sending | Partial | Opens the chat with the message and presses Enter when the WhatsApp window is in front. Needs WhatsApp Desktop. Reading chats is not built |
| Routines | Works | Ordered steps, stops at the first real failure |
| Modules | Works | Academics, fitness, cybersecurity, projects, productivity |
| Audit log | Works | Every action, memory change and confirmation |
| Android companion | Not built | No Android SDK in the build environment. The web interface works on Android today |
| Notifications from the phone | Not built | Needs the native Android notification listener |

AELI never prints "done" for an action it did not complete. Every result you see comes from the
device that ran the action.

---

## Phase 1 checks (1 January 2027)

Tested in Microsoft Edge 159 on Windows 11 ARM64 with a temporary data folder and no model connected:

- **Settings → Language & Voice**: the section is shown with the conversation language menu (four choices), the ElevenLabs banner (not set up without a key), the local English and Hindi voice menus (this laptop reports 50 English and 3 Hindi system voices), the voice volume slider and the reset button.
- **Language modes in the panel**: Hindi, Hinglish, Automatic and English each save at once and show the saved value after a page reload.
- **Recogniser language**: with the microphone on, the active recognition session uses `hi-IN` in Hindi mode and `en-IN` in Hinglish, Automatic and English mode.
- **“Show my voice settings”**: “show my voice settings”, “show me all my voice settings”, “meri voice settings dikhao” and “voice settings” open the Settings panel and scroll the Language & Voice section into view. “Open settings” still opens Settings at the top.
- **Spoken settings commands**: “switch to Hindi”, “English mein baat karo”, “hindi mein baat karo”, “switch to English”, “use Hinglish”, “reply in hinglish”, “switch to auto”, “speak slower”, “turn captions on/off”, “make your voice quieter”, “screen awareness off”, and “turn off/on the wake word” change the server settings and the recogniser language.
- **Reset**: the reset button returns language, speed, captions, volume, provider and voices to their defaults. **Test voice** and **Stop speaking** were clicked with no error, but the test window was muted, so the sound was not heard.
- With no model connected: settings registry refusals, reset to defaults, `GET /api/tts`, `POST /api/tts` and `GET /api/tts/voices` (the two TTS calls return HTTP 503 with a clear message), and with a local mock model the confirmation for turning on screen awareness.

The browser pass used a stand-in speech recogniser that fed written phrases into the real voice-command path. It did not use a microphone.

Not tested:

- A real microphone, Hindi speech recognition accuracy, interruption and audible speech.
- Real ElevenLabs audio and voice selection, because there is no key.

## Real browser test

Tested on 29 December 2026 in Microsoft Edge 159 on Windows 11 ARM64, with a temporary data folder:

- The main interface, the **Pop Out AELI** window, and the **Compact size** link (real mouse click: 380×600 outer).
- Shared state between the main window and the pop-out: caption lines, screen bar, mode and countdown, Refresh and Clear.
- **Settings → Desktop & Screen Awareness**: Screen awareness on and off, capture mode, vision provider, context expiry, shortcuts, floating-window switch and voice captions.
- **Screen** in full screen, application window and selected region mode. In region mode: the snapshot, a real mouse drag, **Use this region**, **Cancel**, and the cropped result.
- **Screen** in the pop-out, and **Clear** and **Close pop-out**.
- OCR ran on this machine. The vision model was set to **Off**, and replies used a local mock model, so no screen text left the machine during the browser test.

Not tested in that pass:

- Chrome.
- The normal browser share picker, and the one-tap **Share screen** fallback message.
- The microphone, the speaker and audible speech. The **Mic**, **Stop** and orb controls in the pop-out were not pressed, to avoid opening the real microphone.
- The vision model through the browser.
- The companion floating window and tray on screen; only the self-test ran.
- The packaged release folder.

---

## Development (Bun)

Bun is needed only to change the code, not to run a release.

- [Bun](https://bun.sh) 1.2 or newer.
- Windows 11 for the companion.
- Edge or Chrome for voice input. The interface works without voice in any modern browser.

```bash
bun install
bun run dev     # interface on http://127.0.0.1:5173
```

For a single production server that serves the built interface:

```bash
bun run build
bun run start   # http://127.0.0.1:8787
```

To make the no-Bun Windows folder:

```bash
bun run package:win
```

## Screen awareness and vision

Screen awareness is **off by default**. Turn it on in **Settings → Desktop & Screen Awareness**. AELI then looks at the
screen only when you ask: the **Screen** button in the main window or pop-out, the companion window or its shortcut, or
“AELI, look at my screen”. Each look is one screenshot. The video track stops at once. The image is read and dropped;
only the OCR text and the description are kept, in memory, until the context expires (5 minutes by default).

- **OCR:** Windows built-in OCR (`Windows.Media.Ocr`). No key and no extra install. Windows only.
- **Vision:** an OpenAI-compatible vision model. With `AELI_LLM_PROVIDER=groq`, the default is Groq
  `qwen/qwen3.8-27b` with the same key. Checked on this project's key: the model read a test image correctly.
  For another provider, set:

```ini
AELI_VISION_PROVIDER=custom        # auto | groq | openai | openrouter | custom | off
AELI_VISION_BASE_URL=https://your-provider/v1
AELI_VISION_MODEL=your-vision-model
AELI_VISION_API_KEY=...
```

Without a vision model, screen awareness still returns OCR text and says that no visual analysis was done. The key stays
on the server and is never sent to the browser.

The settings section also holds: pop-out, the companion floating window, always-on-top, the three shortcuts, capture
mode, vision provider, context expiry, **Clear screen context**, voice captions and the startup consent switch.

In Edge 159 the browser capture path was tested in all three modes, and the pop-out screen control worked. The
companion capture script (`companion/ps/capture.ps1`) and the Windows OCR script (`companion/ps/ocr.ps1`) were tested
directly; the floating window's own buttons and hotkeys were only self-tested.

## Language and voice

Settings → **Language &amp; Voice** holds the conversation language, the voice choices, volume and the provider status. For ElevenLabs, add your key to `.env` and restart:

```ini
ELEVENLABS_API_KEY=...
ELEVENLABS_MODEL=eleven_multilingual_v2   # optional, this is the default
```

The key stays on the server. The browser asks `POST /api/tts` for each answer and plays the returned MP3. Voice IDs are read from your own ElevenLabs account; the English and Hindi voice menus list those real voices, and an empty choice makes AELI pick a voice that fits the language. Without a key, AELI uses the computer voices, including a Hindi system voice when Windows has one.

You can change language and voice settings by voice: “switch to Hindi”, “English mein baat karo”, “speak slower”, “make your voice quieter”, “turn captions off”, “show my voice settings”. The settings a person changes by hand and the settings changed by voice are the same store.

## Connect a reasoning model

Without a model, AELI can still run device commands and manage memory, but it cannot reason.
She says this instead of inventing an answer.

### Fastest: a free Groq key, under 3 seconds

Measured on this laptop with `openai/gpt-oss-120b`:

| Step | Measured |
| --- | --- |
| Plain answer | 0.7 s |
| A turn that runs the weather tool | 2.9 s |

```ini
AELI_LLM_PROVIDER=groq
AELI_LLM_API_KEY=gsk_...
AELI_LLM_MODEL=openai/gpt-oss-120b
AELI_LLM_REASONING=
```

Get the free key at <https://console.groq.com/keys>. Leave `AELI_LLM_REASONING` empty: this model
rejects "none" and accepts only low, medium or high, so AELI must not send it.

### The free lane with no key: about 1 second to 40 seconds

`.env` ships with the fastest free setup measured on this laptop:

```ini
AELI_LLM_PROVIDER=kilo
AELI_LLM_MODEL=kilo-auto/free
AELI_LLM_REASONING=none
```

`AELI_LLM_REASONING=none` turns off the model's thinking tokens. Before this, one answer took 40 s
or more, and sometimes the thinking used up the whole answer. With it off: a plain answer in about
1 second, and a turn that runs one device tool in about 7 seconds.

### Local model, no key (private)

AELI can run Qwen3.5 on this computer through [Ollama](https://ollama.com), the same local model
family that [OpenJarvis](https://github.com/open-jarvis/OpenJarvis) uses. Answers start at once,
need no internet, and cost nothing.

Windows, one command (installs Ollama, downloads the model that fits this computer, sets `.env`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-local-model.ps1
```

In the Windows release folder, double-click `Setup Local Model.cmd` instead. Then edit `.env`:

```ini
AELI_LLM_PROVIDER=openjarvis
AELI_LLM_MODEL=              # empty: AELI picks the model for this computer
AELI_LLM_FALLBACK=kilo
```

The model is chosen with the OpenJarvis rule, from this computer's memory:

| Usable memory | Model | Download |
| --- | --- | --- |
| up to 8 GB | `qwen3.5:2b` | about 1.1 GB |
| up to 16 GB | `qwen3.5:4b` | about 2.2 GB |
| up to 32 GB | `qwen3.5:9b` | about 5.0 GB |
| more than 32 GB | `qwen3.5:27b` | about 15 GB |

Usable memory means `(RAM - 4 GB) x 0.8`. A 16 GB laptop gets `qwen3.5:4b`.
`AELI_LLM_FALLBACK` keeps AELI answering when Ollama is not running. It uses the cloud lane below,
so AELI still works on a computer where the model is not installed.

### Real speed, measured on this laptop

Snapdragon X CPU, 16 GB, on battery. Ollama 0.40.22 uses the CPU only here, and only 4 of the 8 cores.

| Setup | Plain answer | Turn with one device tool |
| --- | --- | --- |
| `kilo` / `kilo-auto/free`, `AELI_LLM_REASONING=none` | 1.1 s | 6.9 s |
| `kilo` / `kilo-auto/free`, thinking on | 16 s to 53 s | 40.7 s |
| `openjarvis` / `qwen3.5:4b` local | 26 s to 96 s | 82 s to 163 s |

So the free cloud lane with thinking off is the best one here: it is fast, it needs no key, and it
calls the tools correctly. The local model is private and free, but this CPU is slow at reading a
long prompt, so it is only worth it on a computer whose GPU Ollama can use.

### Free cloud fallback, with no account

The `kilo` lane needs no sign-up and no key. Use it as the fallback, or on its own:

```ini
AELI_LLM_PROVIDER=kilo
AELI_LLM_MODEL=kilo-auto/free
```

The free lane allows about 200 requests an hour. A normal answer uses one request, and an answer
that runs a laptop action uses two. It is slower than a local model.

If the gateway says your free limit is used up, switch to the Pollinations lane:

```ini
AELI_LLM_PROVIDER=pollinations
AELI_LLM_MODEL=openai-fast
```

Pollinations needs no key too, but it is much slower: about one reply each 45 seconds.
For a faster and larger model, add a key from another provider below.

### With your own key

```ini
AELI_LLM_PROVIDER=openai      # openjarvis | kilo | pollinations | openai | byteplus | groq | openrouter | ollama | custom
AELI_LLM_API_KEY=sk-...
AELI_LLM_MODEL=gpt-4o-mini
```

Presets fill in the base address for the local Ollama server, Kilo, Pollinations, OpenAI,
BytePlus ModelArk, Groq and OpenRouter. For any other OpenAI-compatible service use `custom` with
`AELI_LLM_BASE_URL` and `AELI_LLM_MODEL`. Restart AELI after a change.

The key is read on the server only. It is never sent to the browser.

To test the connection before you use AELI, run `bun run model:check`. It prints the provider, the
model list and one real answer from the model. If something is wrong it prints the exact status
and message from the provider.

## Pair the Windows companion

1. Open the menu → **Devices** and press **Create pairing code**.
2. Start the companion:

```bash
bun run companion --server http://127.0.0.1:8787 --code 123456   # development
```

In a release, run `Start Laptop Companion.cmd` and type the code.

3. The laptop appears as online. AELI can now act on it.

Useful flags: `--name "My laptop"`, `--debug` to print each action, `--probe` to print the
capabilities without pairing.

### Open the interface on your phone

1. Put the phone and the laptop on the same Wi-Fi.
2. Run `bun run lan` (development). It prints a phone address such as `http://192.168.1.24:5173`.
3. Open that address in Chrome on the phone and sign in with the same owner account.

The phone browser needs a secure page (HTTPS or `localhost`) before it will allow the
microphone. Over a plain `http://192.168.x.x` address, voice input is blocked by the browser.
Use a trusted HTTPS tunnel for voice on the phone, or use the phone as a typed interface.

Allow Bun or AELI through the Windows firewall when Windows asks. Use this only on a network
you trust.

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
  runtime.ts            Folder and .env resolution for dev and packaged builds
  ai/provider.ts        Pluggable OpenAI-compatible model client
  ai/persona.ts         AELI identity, reasoning rules, prompt assembly
  ai/chat.ts            Conversation turn, tool loop, confirmations, stop
  tools.ts              Tool list, risk levels, access checks, real execution
  memory.ts             Memory store and secret filter
  devices/hub.ts        Device registry and request/response over WebSocket
  automation.ts         Routine engine
web/                    React interface (Vite)
companion/              Windows companion, Bun + PowerShell actions
  ps/                   The actual Windows actions
docs/android.md         Android status and plan
scripts/package-windows.ts  Self-contained Windows release
```

Flow for a device action:

```
interface → /api/chat → reasoning engine picks a tool → tool router
   → WebSocket to paired companion → PowerShell action → real result
   → same result back to AELI and to the interface
```

The model never touches the operating system directly. It can only choose from the tool list,
and each tool has a risk level, an access switch and a permission rule.

## Data and privacy

Everything is in `data/`:

- `aeli.db` — accounts, sessions, devices, messages, memories, routines, items, audit log
- `companion.json` — this laptop's device token
- `screenshots/` — screenshots you asked for

Export your data from **Settings → Export my data**. Delete everything from the same panel, or stop
AELI and delete the `data` folder.

## Troubleshooting

- **"No reasoning model is connected"** — add the model settings to `.env` and restart.
- **"The Windows companion is not connected"** — start the companion, check that both use the same
  address, and look at **Devices** for online status.
- **Microphone blocked** — allow the microphone for the site in the browser settings. The status
  at the top turns red when access is blocked.
- **No voice in the list** — the operating system has no English speech voice installed. Hindi
  computer voices need a Hindi speech package in Windows.
- **No ElevenLabs voice** — check that `ELEVENLABS_API_KEY` is in `.env` and restart AELI. Without
  the key, AELI uses the computer voices and **Settings → Language & Voice** shows why.
- **Port 8787 busy** — change `AELI_PORT` in `.env`.
- **AELI.exe closes at once** — open `Start AELI.cmd` to see the message in the window. Keep the
  `web` folder next to `AELI.exe`.
- **SmartScreen warning** — choose **More info → Run anyway**. The file is unsigned.

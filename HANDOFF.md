# AELI test handoff

This bundle is the AELI project for another model or tester to run and check.
It has the full source, the built interface, docs and the Windows companion.

## What AELI is

A voice-first personal AI. It wakes on "hey aeli", listens until a sleep phrase,
keeps memory in SQLite, answers with a reasoning model, and runs approved actions
on a paired Windows laptop.

The core and the companion are TypeScript on Bun. The interface is React in
`web/`. A packaged release contains its own runtime, so a tester does not need
Bun for the release.

## What is in the bundle

- All source code, `package.json`, `bun.lock`, `tsconfig.json`
- The built interface in `web/dist/`
- `README.md` and `docs/`
- A safe `.env` that tries the local Qwen3.5 model first and falls back to the keyless Kilo lane

## What is not in the bundle

- `node_modules/` — run `bun install`
- `data/` — the live database, device token and user data
- `.env` from the original machine — replaced with a safe default
- `.cloud-attachments/` and `.freebuff/` — tool metadata

Start clean. The first run creates a new owner account and a new database.

## Fast local model (OpenJarvis reference)

AELI follows the [OpenJarvis](https://github.com/open-jarvis/OpenJarvis) setup: Qwen3.5 on this
computer through Ollama, with the model chosen from the memory of the machine.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-local-model.ps1
```

In the release folder, run `Setup Local Model.cmd` instead. It installs Ollama, downloads the
Qwen3.5 model for this computer, makes a copy with a 16384-token context, and writes `.env`.

`.env` then holds `AELI_LLM_PROVIDER=openjarvis`, the model name, and `AELI_LLM_FALLBACK=kilo`.
When Ollama is not running, AELI really uses the Kilo cloud lane. The server log prints
"Local model not reachable ... Using kilo."

Measured on this machine (Snapdragon X CPU, on battery, no GPU support in Ollama):

| Test | Result |
| --- | --- |
| Ollama 0.40.22 ARM64, `qwen3.5:4b`, 3.7 GB in memory, CPU only, 4 of 8 cores | - |
| Reading a 2,280-token prompt | 158 s (14 tokens a second) |
| The same prompt again, word for word | 0.4 s |
| The same prompt with one different word | the full 70 s again |
| Writing the answer | 9 to 10 tokens a second |
| Full AELI turn with a weather tool | 156 s to the first word, 72 s after the prompt fix |
| Full AELI turn on the free cloud lane | 40.7 s |

So the local model works and is honest, but on this laptop it is slower than the cloud lane.
Ollama cannot use the Adreno GPU here, and it uses only 4 of the 8 cores.

The best setup on this machine is the free `kilo` lane with thinking off. It is the shipped
default:

```ini
AELI_LLM_PROVIDER=kilo
AELI_LLM_MODEL=kilo-auto/free
AELI_LLM_REASONING=none
```

| Setup | Plain answer | Turn with one tool |
| --- | --- | --- |
| `kilo`, `AELI_LLM_REASONING=none` | 1.1 s | 6.9 s, real weather from the tool |
| `kilo`, thinking on | 16 s to 53 s | 40.7 s |
| `openjarvis` / `qwen3.5:4b` | 26 s to 96 s | 82 s to 163 s |

The fast free model `nvidia/nemotron-3.5-lightning:free` answered in about 1 s but did not always
call the tool, and once invented the weather. AELI does not use it.

See `docs/OPENJARVIS.md` for the full feature list of OpenJarvis and what AELI took from it.

## Requirements

- Windows 11 for the companion. The web interface also runs on other systems.
- Microsoft Edge or Chrome for voice input and voice output.
- An internet connection for speech recognition, weather, search and the model.
- For the packaged release: nothing else.
- For development: Bun 1.2 or newer.

## Run the packaged app

Open `Start AELI.cmd`. The browser opens at <http://127.0.0.1:8787>.
Create the owner account on first run. No Bun and no administrator rights.

## Run from source

```bash
bun install
bun run dev
```

Open <http://127.0.0.1:5173>. For one production server:

```bash
bun run build
bun run start
```

## Build a release

```bash
bun run package:win            # release/AELI-Windows-x64.zip
bun run package:win -- --arm64 # Windows on ARM
```

## Check that the code is sound

```bash
bun run typecheck
bun run build
```

Both must pass before a voice test.

## Voice test (use Edge or Chrome)

The headless browser in some tools reports zero speech voices. Use a normal
Edge or Chrome window with speakers and a microphone.

1. Open the app and click the halo.
2. Say "hey aeli". The halo must change to listening, and the status must say Awake.
3. Ask: "What is the weather in Pune?" A real answer must use live data.
4. While AELI speaks, say "wait, what about tomorrow?" She must stop and answer
   the new sentence. A loud noise alone must not stop her.
5. Press Escape during an answer. The voice and the request must stop.
6. Say "go to sleep". Later speech must be ignored until the wake word again.
7. In Settings, turn voice interruption off. Speaking over AELI must no longer
   stop her. Turn it back on.

## Other checks

- **Menu**: the two-line button opens all eight panels plus New conversation.
  There is no left sidebar.
- **Stop is real**: start a long answer, press Escape, then check the Log panel.
  The turn must show as stopped, and no tool may run after it.
- **Memory**: say "My favourite colour is blue." Reload the app. AELI must still
  know it. Check the Memory panel.
- **Web search**: ask for recent news on a topic. The answer must cite real
  results, not invented ones.
- **Access panel**: turn a permission off, then ask for that action. The server
  must refuse it. This now covers applications, files, media, sound, screen,
  keyboard and messages.
- **Companion**: open Devices, create a pairing code, then run
  `Start Laptop Companion.cmd` (release) or
  `bun run companion --server http://127.0.0.1:8787 --code 123456` (source).
  Ask AELI for system information. The result must come from the laptop.
- **WhatsApp**: needs WhatsApp Desktop and a number with a country code. This is
  partial: it opens the chat, types the message and presses Enter. Reading chats
  is not built.
- **Keyboard typing**: off by default. Turn it on in the Access panel first.

## Honest limits

- Delivery is assisted full duplex, not true full duplex.
- Echo cancellation depends on the browser. With speakers and no headset, AELI
  can sometimes hear her own voice. Use headphones when testing interruption.
- The Kilo free lane allows about 200 requests an hour. If it is used up, switch
  `AELI_LLM_PROVIDER` to `pollinations` in `.env` and restart.
- Speech recognition and speech output use the browser. They may need a network
  connection and installed system voices.
- The Android companion, phone notifications, reading WhatsApp and speaker
  recognition are not built.
- Voice input on a phone needs an HTTPS page; a plain LAN address blocks it.
- Some Windows actions are untested: WhatsApp send and keyboard typing.
- The release executable is unsigned, so Windows SmartScreen warns.

## Important files

| File | Purpose |
| --- | --- |
| `server/index.ts` | HTTP API, SSE chat, WebSocket hub, static files |
| `server/runtime.ts` | Folder and `.env` resolution for dev and packaged builds |
| `server/ai/chat.ts` | One chat turn, tool loop, confirmations, server-side stop |
| `server/ai/persona.ts` | AELI identity and rules |
| `server/tools.ts` | Tool list, risk levels, access checks, execution |
| `server/memory.ts` | Memory store and secret filter |
| `web/src/lib/voice.ts` | Wake word, sleep phrases, speech loop |
| `web/src/lib/audio.ts` | Mic capture, audio states, barge-in gate |
| `web/src/App.tsx` | Chat and voice wiring, Stop, interruption |
| `web/src/components/VoiceStage.tsx` | Voice-first interface |
| `companion/win.ts` | Windows action dispatch |
| `companion/ps/*.ps1` | The real Windows actions |
| `scripts/package-windows.ts` | Self-contained Windows release |

## Report a failure

Write down the exact speech, the visible state, the browser console error and
the server log. Do not report an action as working unless the device returned a
real result.

# AELI test handoff

This bundle is the AELI project for another model or tester to run and check.
It has the full source, the built interface, docs and the Windows companion.

## What AELI is

A voice-first personal AI. It wakes on "hey aeli", listens until a sleep phrase,
keeps memory in SQLite, answers with a reasoning model, and runs approved actions
on a paired Windows laptop.

The stack is TypeScript on Bun. The core is `server/`, the interface is React in
`web/`, and the Windows actions are in `companion/`.

## What is in the bundle

- All source code, `package.json`, `bun.lock`, `tsconfig.json`
- The built interface in `web/dist/`
- `README.md` and `docs/`
- A safe `.env` with the keyless Kilo provider
- `docs/screenshots/core.png`

## What is not in the bundle

- `node_modules/` — run `bun install`
- `data/` — the live database, device token and user data
- `.env` from the original machine — replaced with a safe default
- `.cloud-attachments/` and `.freebuff/` — tool metadata

Start clean. The first run creates a new owner account and a new database.

## Requirements

- Bun 1.2 or newer
- Windows 11 for the companion
- Microsoft Edge or Chrome for voice input and voice output
- An internet connection for speech recognition, weather, search and the model

## Run it

```bash
bun install
bun run dev
```

Open <http://127.0.0.1:5173>. Create the owner account on first run.

For one production server:

```bash
bun run build
bun run start
```

Open <http://127.0.0.1:8787>.

## Check that the code is sound

```bash
bun run typecheck
bun run build
```

Both must pass before a voice test.

## Voice test (use Edge or Chrome)

The headless browser in some tools reports zero speech voices. Use a normal
Edge or Chrome window with speakers and a microphone.

1. Open the app and press the microphone button.
2. Say "hey aeli". The orb must change to listening.
3. Ask: "What is the weather in Pune?" A real answer must use live data.
4. While AELI speaks, say "wait, what about tomorrow?" She must stop and answer
   the new sentence. A loud noise alone must not stop her.
5. Press Stop during an answer. The voice and the request must stop.
6. Say "go to sleep". Later speech must be ignored until the wake word again.
7. In Settings, turn voice interruption off. Speaking over AELI must no longer
   stop her. Turn it back on.
8. Check that Settings shows echo cancellation and noise suppression as active.

## Other checks

- **Memory**: say "My favourite colour is blue." Reload the app. AELI must still
  know it. Check the Memory panel.
- **Web search**: ask for recent news on a topic. The answer must cite real
  results, not invented ones.
- **Access panel**: turn a permission off, then ask for that action. The server
  must refuse it.
- **Companion**: open Devices, create a pairing code, then run:
  `bun run companion --server http://127.0.0.1:8787 --code 123456`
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
- Some Windows actions are untested: WhatsApp send and keyboard typing.
- This project has no git history. The files are the source of truth.

## Important files

| File | Purpose |
| --- | --- |
| `server/index.ts` | HTTP API, SSE chat, WebSocket hub, static files |
| `server/ai/chat.ts` | One chat turn, tool loop, confirmations |
| `server/ai/persona.ts` | AELI identity and rules |
| `server/tools.ts` | Tool list, risk levels, execution |
| `server/memory.ts` | Memory store and secret filter |
| `web/src/lib/voice.ts` | Wake word, sleep phrases, speech loop |
| `web/src/lib/audio.ts` | Mic capture, audio states, barge-in gate |
| `web/src/App.tsx` | Chat and voice wiring, Stop, interruption |
| `web/src/components/VoiceStage.tsx` | Voice-only interface |
| `companion/win.ts` | Windows action dispatch |
| `companion/ps/*.ps1` | The real Windows actions |

## Report a failure

Write down the exact speech, the visible state, the browser console error and
the server log. Do not report an action as working unless the device returned a
real result.

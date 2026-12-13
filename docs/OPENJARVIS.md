# OpenJarvis, and what AELI took from it

Reference: <https://github.com/open-jarvis/OpenJarvis> (Apache-2.0, Stanford Hazy Research and the
Scaling Intelligence Lab).

OpenJarvis is not one model. It is a local-first framework with a model catalog, a choice of
inference engines and a rule for picking a model that fits the computer. The default models are
Qwen3.5, run through Ollama, llama.cpp, vLLM, SGLang or MLX.

AELI had a slow cloud model. AELI now does what OpenJarvis does: it runs Qwen3.5 on this computer.

## What AELI took

| OpenJarvis idea | In AELI now |
| --- | --- |
| Local model by default, cloud only when needed | `AELI_LLM_PROVIDER=openjarvis` runs Qwen3.5 on Ollama at `127.0.0.1:11434` |
| Pick the model from the hardware | `recommendedLocalModel()` uses `(RAM - 4 GB) x 0.8` and the same Qwen3.5 tiers |
| Any engine behind one interface | The same OpenAI-compatible client talks to Ollama, llama.cpp, vLLM or a cloud API; `AELI_LLM_BASE_URL` switches engine |
| Cloud as a fallback | `AELI_LLM_FALLBACK=kilo` answers when the local engine is not running |
| Save the second model pass when it costs time | The analysis pass is skipped on a local model, unless the style is "detailed" |
| One command setup | `scripts/setup-local-model.ps1` installs Ollama, downloads the right model, fixes the context window and writes `.env` |

The model tiers, from the OpenJarvis installation guide:

| Usable memory | Model | Download |
| --- | --- | --- |
| up to 8 GB | `qwen3.5:2b` | about 1.1 GB |
| up to 16 GB | `qwen3.5:4b` | about 2.2 GB |
| up to 32 GB | `qwen3.5:9b` | about 5.0 GB |
| more than 32 GB | `qwen3.5:27b` | about 15 GB |

AELI sets the context to 16384 tokens. Ollama's OpenAI-compatible endpoint cannot set the context
for one request, so the setup script makes a named copy of the model with that context.

## Measured speed on this laptop

Installed here: Ollama 0.40.22 (ARM64) and `qwen3.5:4b` (3.7 GB in memory, CPU only).

| Test | Result |
| --- | --- |
| Prompt of 2,280 tokens, one connection | 158 s (14 tokens a second) |
| The same prompt again, word for word | 0.4 s |
| The same prompt with one different word | full 70 s again |
| Answer writing | 9 to 10 tokens a second |
| AELI turn with a weather tool | 156 s to the first word before the prompt fix, 72 s after |
| AELI turn on the free cloud lane | 40.7 s |

Ollama uses 4 of the 8 cores. On battery the CPU also runs at a lower speed. The local model is
private and free, but on this machine it is slower than the cloud lane. A GPU engine, or a
machine whose GPU Ollama supports, is needed to make the local model the fast choice.

## What AELI uses by default after these tests

AELI stayed on the free `kilo` lane, because it is the best one on this laptop:

```ini
AELI_LLM_PROVIDER=kilo
AELI_LLM_MODEL=kilo-auto/free
AELI_LLM_REASONING=none
```

Measured: a plain answer in 1.1 s, and a turn that runs the weather tool in 6.9 s. The same lane
with thinking on took 16 to 53 s. The local Qwen3.5 model stays installed and ready: set
`AELI_LLM_PROVIDER=openjarvis`, `AELI_LLM_MODEL=` and `AELI_LLM_FALLBACK=kilo` to use it.

Checked by hand: the free `nvidia/nemotron-3.5-lightning:free` model answered in about 1 s, but it
did not always call the tool and once invented the weather. AELI does not use it.

## All features of OpenJarvis

Grouped as the project groups them. Honest note: this list is taken from the repository and its
documentation; each item is a capability of OpenJarvis, not of AELI.

### 1. Five building blocks
1. **Intelligence** - a catalog of local models across providers, with a hardware-based pick.
2. **Engine** - the inference runtime: Ollama, vLLM, SGLang, llama.cpp, MLX, Lemonade, Apple
   Foundation Models (in-process), and cloud APIs (OpenAI, Anthropic, Google).
3. **Agents** - multi-step reasoning with tools. Eight built-in agents.
4. **Tools and memory** - web search, calculator, file input and output, code interpreter,
   retrieval, persistent local state, MCP servers.
5. **Interfaces** - CLI, browser app, desktop app (Tauri), OpenAI-compatible API server, Python SDK.

### 2. Built-in agents
| Agent | Type | What it does |
| --- | --- | --- |
| `simple` | on demand | One turn, no tools |
| `orchestrator` | on demand | Multi-turn tools, picks tools itself |
| `native_react` | on demand | Thought-Action-Observation loop |
| `native_openhands` | on demand | CodeAct: writes and runs Python |
| `operative` | continuous | Long-running agent with state |
| `monitor_operative` | continuous | Monitoring with memory, compression, retrieval |
| `deep_research` | on demand | Multi-hop research with citations, web and local documents |
| `morning_digest` | scheduled | Spoken daily brief from email, calendar, health, news |

### 3. Built-in tools
- Reasoning: `think` (scratchpad).
- Math: `calculator` (safe expression evaluation).
- Code: `code_interpreter` (sandboxed Python), `code_interpreter_docker`, `repl` (keeps state).
- Search and data: `web_search` (You.com, Tavily, Serply, Firecrawl, DuckDuckGo fallback),
  `get_weather`, `fx_macro_data`, `http_request` (with SSRF protection).
- Files: `file_read`.
- Memory: `retrieval`, `memory_store`, `memory_retrieve`, `memory_search`, `memory_index`.
- Inference: `llm` (a sub-query to another model).
- Channels: `channel_send`, `channel_list`, `channel_status`.
- Scheduler: `schedule_task`, `list_scheduled_tasks`, `pause_scheduled_task`,
  `resume_scheduled_task`, `cancel_scheduled_task`.
- Integration: `mcp_adapter` for external MCP tool servers.

### 4. Memory
- SQLite with full-text search by default (no extra install).
- Optional FAISS vectors, ColBERTv2 late interaction, and BM25.
- Index a file or a whole folder, then retrieve by meaning.

### 5. Channels and messaging
SendBlue (iMessage and SMS), Telegram, Discord, Slack, Zulip, Twitch, Nostr, WhatsApp Business
API, WhatsApp through Baileys (QR code), Signal, email (SMTP and IMAP), Google Chat, Microsoft
Teams, Matrix, Mattermost, Feishu and Lark, LINE, IRC, BlueBubbles (iMessage), generic webhooks,
and browser webchat. Plus an event bus for message events.

### 6. Skills
- Skills are tools that teach an agent how to use other tools better.
- Install and sync from Hermes Agent (about 150 skills) and OpenClaw (about 13,700 skills), or
  from any GitHub repository.
- Follows the `agentskills.io` open standard.
- Optimize skills from your own trace history (for example with DSPy), then benchmark the effect.

### 7. Presets
`morning-digest-mac`, `morning-digest-linux`, `morning-digest-minimal`, `deep-research`,
`code-assistant`, `scheduled-monitor`, `chat-simple`.

### 8. Scheduling and automation
- One-off and recurring tasks.
- Continuous agents that keep their own state.
- Pause, resume and cancel a scheduled task.
- Native Windows scheduled-task service; Docker deployment.

### 9. Interfaces and developer tools
- CLI: `jarvis`, `ask`, `chat`, `serve`, `init`, `doctor`, `model list`, `digest`, `connect`,
  `skill install`, `skill sync`, `optimize`, `bench`, `gui`.
- OpenAI-compatible API server (FastAPI and uvicorn): `/v1/chat/completions`, model list, health,
  `/v1/channels`, `/v1/channels/send`.
- Python SDK: `Jarvis` and `SystemBuilder` (engine, model, agent, tools, telemetry, traces).
- Desktop app for macOS, Windows (x64 and ARM64) and Linux.
- One-command installers for macOS, Linux, WSL2 and Windows.

### 10. Research and measurement
- Evaluations that treat energy, FLOPs, latency and dollar cost as first-class results next to
  accuracy, with a public leaderboard.
- A learning loop that improves models from local trace data.
- Telemetry and traces per request.

### 11. Protocols
- MCP (Model Context Protocol) for tools.
- Google A2A for agent-to-agent communication.
- OpenAI-compatible API in and out.

### 12. Hardware rules
- Detects CPU, RAM and GPU.
- Picks an engine: Apple GPU to MLX, datacenter NVIDIA or AMD to vLLM, other NVIDIA to Ollama,
  other AMD to Lemonade, no GPU to llama.cpp.
- Picks a Qwen3.5 model from usable memory (see the table above).
- Titles the desktop app and opens in about three minutes on broadband.

## What AELI still does not have

AELI is one personal assistant with device control, not a research framework. It does not have:
agents other than its own single tool loop; messaging channels; skills; scheduled tasks; MCP; A2A;
local document indexing; a Python SDK; or the energy and cost evaluations. AELI does have what
matters for this build: a fast local model, tools with access switches, memory on this machine, a
real Windows companion, and an honest report of every action.

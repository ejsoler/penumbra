<p align="center">
  <img src="build/icon.png" width="128" alt="Penumbra icon" />
</p>

<h1 align="center">Penumbra</h1>

<p align="center">
  A local AI toolkit for your desktop. Chat with models, build agents that work together, write code, make images, and transcribe audio and meetings, with models that run on your own computer. The chat and agent models run on <a href="https://ollama.com">Ollama</a>; images and transcription use their own engines.
</p>

<p align="center">
  Penumbra works as an Ollama GUI, similar to <a href="https://lmstudio.ai">LM Studio</a>, but it has evolved into so much more.
</p>

<p align="center">
  <a href="https://ko-fi.com/O8O227N74P"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/chat-widget.webp" alt="A chat where the model answers with a live temperature converter" />
</p>

---

## Download

Get the installer for your computer from the [latest release](https://github.com/ejsoler/penumbra/releases/latest):

| Platform | File |
| --- | --- |
| macOS, Apple Silicon | `Penumbra-<version>-mac-arm64.dmg` |
| macOS, Intel | `Penumbra-<version>-mac-x64.dmg` |
| Windows | `Penumbra-Setup-<version>.exe` (picks x64 or ARM64 automatically) |
| Linux | `Penumbra-<version>-linux-x86_64.AppImage`, or the `.deb` for Debian/Ubuntu (ARM64 builds included) |

Chat, agents, and code need [Ollama](https://ollama.com/download) installed and running (`ollama serve`). Penumbra downloads the engines for images and transcription when you set them up.

The builds aren't code-signed yet, so your OS will warn you the first time:

- **macOS:** right-click the app → **Open** → **Open**. On recent macOS versions: System Settings → Privacy & Security → **Open Anyway**.
- **Windows:** on the SmartScreen prompt, click **More info** → **Run anyway**.
- **Linux (AppImage):** `chmod +x Penumbra-*.AppImage` and run it.

---

## Features

**Chat**
- Streaming responses with Markdown, tables, and syntax-highlighted code blocks
- Collapsible "thought process" for reasoning models (Qwen3, DeepSeek-R1, gpt-oss, …)
- Tokens/sec, token count, and time-to-first-token for every reply
- Edit & resend, regenerate, branch a chat from any message, delete messages
- Image attachments for vision models (drag & drop or paste)
- Per-chat system prompt; chats are saved locally
- **Projects**: group chats in a project with shared instructions, a local folder for file tools, and source files or notes the model knows in every chat. Drag chats into a project, or right-click to move them. The **Projects** tab shows each project's chats and settings, and Home has a card for them
- Long chats keep going: older messages are sent in short form and summarized when the context fills up, with **Compact now** and a warning before it's full
- A reply cut off by **Max Tokens** can be continued from where it stopped

**Memory** *(new)*
- Chats keep short notes so they don't lose things when they get long: **this chat's** facts, decisions, and tasks, what a **project** shares between its chats, and lasting things about **you** (your name, language, how you like answers) for every chat
- Every few messages the same model reads the new ones and updates the notes with a quick extra step, and tells you what changed (with **Undo**). You can edit, pin, or delete any note, and turn memory off for a chat
- The model can search its notes (`memory_search`), save one (`memory_save`; notes about you ask first), and find the exact words of earlier messages, even summarized ones (`recall`)
- Notes of chats and projects with a folder are also written to a `MEMORY.md` there, for other tools and models. Never what's remembered about you, and never over a `MEMORY.md` Penumbra didn't write. Options → **Memory** sets how often, and whether to write the file

**Interactive answers** *(new in 0.2.0)*
- The model can reply with small live apps right in the chat: calculators, charts, step-through diagrams, 3D views, quizzes
- It decides on its own when an app helps more than text, and answers in plain text otherwise
- Turn it on or off for each chat with the **Interactive** switch at the top (on by default)
- Chart.js, D3, and Three.js are built in, so widgets work offline
- Widgets can use the internet for maps and live public data (weather, earthquakes, exchange rates, Wikipedia). Approved sites work right away; any other site asks you first. Each chat has its own access (approved sites or **Whole internet**) and its own sites; new chats start with the default from the Options tab, and every chat also uses your sites from there
- Open a widget full screen, save it as a standalone `.html` file, or view and copy its code
- Widgets can suggest follow-up questions; they go into your message box, and you decide whether to send them
- If a widget breaks, **Ask model to fix** sends the error back to the model for a corrected version
- Works best with 7B+ models. Interactive chats use at least a 16K context

**Agents, skills & orchestration** *(new in 0.2.0)*
- Create agents with a short wizard: a purpose, a name, and a persona (personality and communication style). Every agent keeps the model's full knowledge; the persona shapes how it talks and works
- Give each agent an avatar (an image or an emoji). The Agents tab shows them as trading cards; drag and zoom a picture to choose what shows on the card
- Each agent has its own model, skills, and tools, and can be picked in any chat
- **Agents can ask other agents** for help (the **Other agents** tool, on an agent or in a chat's tools): all of them, or only the ones you choose. Each helper works with its own model, skills, and tools, and the chat shows what it was asked, what it did, and what it answered. They can't go around in circles, and a question that would go from a local model to a cloud one asks you first
- Skills use Claude's `SKILL.md` format: create them in the app or import folders and `.zip` files. The model loads a skill only when a task needs it
- **Code**: a coding agent for a project folder, with your local model. It reads and searches the code, edits files by exact replacement, runs tests and commands, keeps a to-do list, and can hand broad searches to a read-only helper. Every change is a diff in the Changes panel and can be undone per turn or for the whole session. Choose how much asks first (every edit and command, only risky ones, or full access with a warning), or turn on **Plan first** to approve a plan before anything changes. `PENUMBRA.md`, `AGENTS.md`, or `CLAUDE.md` in the folder are read as project rules
- Tools: web search and pages, read and write files in a folder you choose, and terminal commands (each one asks you first, or only the risky ones, or never with full access, if you choose). Every reply shows the tools it used
- Attach text files to a message
- The **Orchestrator** plans a goal into tasks, creates the agents it needs, lets you review and edit the plan, then runs each task on its agent and writes the final answer. Follow runs on a board with one column per agent. **Edit plan** on a finished run changes its goal, tasks, or agents (or adds new ones) and runs it again, keeping the results of tasks you didn't touch, and the earlier results and answers of the ones that run again
- The **Scheduler** runs prompts, agents, orchestrator goals, or terminal commands at set times or on repeat, with a chat per task for the results. While tasks are on, Penumbra keeps running in the menu bar when you close the window

**Connections (MCP)** *(new)*
- Connect Penumbra to other apps and programs through [MCP](https://modelcontextprotocol.io) (Model Context Protocol), either a program it starts on your computer (stdio, like `npx -y @modelcontextprotocol/server-filesystem`) or a web address (HTTP). Their tools then work in your chats and agents
- Turn on **Connected apps** in a chat's tools, or on an agent. Every use asks you first, once or **Always allow** for that tool, and what a tool returns is treated as data, not instructions
- Slow tools are fine (a configurable wait that restarts on progress, and stopping the reply cancels the call), long results too (the chat's **Tool Result Limit** is automatic, or yours), and pictures a tool returns show up in the chat and go to models that can see
- **The other way round:** let other apps (Claude Desktop, Cursor, scripts) use Penumbra. Turn on **Penumbra as a server** in Connections, choose what they may do (ask your models and agents, even letting them read a folder, so heavy work stays on your computer; read and search chats, manage projects, make images and run the orchestrator; all off at first, each with its own “ask me first”), and copy the block it gives you (a settings block for apps that take a web address, a one-line command for Claude Code, or the stdio bridge for apps that only start programs). It listens only on this computer, needs a secret token, and works over HTTP or through a small stdio bridge for apps that only start programs
- The **Connections** tab shows each server's status and tools, and keeps your keys in this profile (they're included in backups if you choose that setting)

**Images** *(new in 0.3.0)*
- An **Images** tab to make pictures on your computer, outside Ollama: search Hugging Face for image models (Z-Image and FLUX.1 today), download one, and generate with [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)
- Ask for a picture in any chat, or give an agent the **Images** tool; images appear in the reply and are saved in Pictures/Penumbra (or the chat's folder)
- Click any image to open it full-window: zoom, pan, step through a set, and copy its prompt
- Make agent and profile avatars with your image model

**Transcripts**
- A **Transcribe** tab turns audio and video files, or a link (YouTube and most video and podcast sites), into text on your computer
- **Record a meeting:** your microphone and the computer's sound together, with any call app and no bot in the call. The words show up as they're said, as **Me** and **Them** (or each person apart), and stopping writes a more careful final transcript. Echo from your speakers is left out, and a crash doesn't lose the recording
- Two main speech models: **Parakeet Ultra** (25 European languages, the most accurate for meetings, calls, and noise, and about ten times faster) and **Whisper Turbo** (99 languages). The language is detected, and one recording can mix several
- **Names and words to listen for,** so people, companies, and jargon are spelled right
- **Find models** searches Hugging Face for more Whisper and NeMo speech models, including ones tuned for a single language, and checks each one works before you download it. **My models** shows what's on your computer, updates the link reader, and deletes what you don't need
- **Song lyrics, or a noisy recording:** takes the music and noise out first and transcribes the voices that are left, line by line
- **Speakers:** tells who speaks when, counting them for you or with the number you give. Name them, and fix any line by hand
- Listen along (click a line to hear it), and export as text, Markdown, subtitles (`.srt`, `.vtt`), or synced lyrics (`.lrc`)
- Summarize, translate, or ask about a transcript in a chat with your local model, with enough context for all of it

**Profiles** *(new in 0.3.0)*
- Separate profiles, each with its own chats, agents, skills, settings, scheduled tasks, and images; downloaded models are shared
- Copy agents and skills to another profile, with the skills and agents they use
- Lock a profile with a password, move chats between profiles, and pick the one that opens at startup

**Backup** *(new in 0.4.0)*
- A **Backup** tab saves chats, agents, skills, images, scheduled tasks, and settings in one `.zip`: everything, or the items you pick
- Back up a single chat (with its agent, skills, and images) from the button at the top of the chat
- Full or incremental backups (only what changed since the last one), and scheduled backups with a **Backup** task in the Scheduler
- Restore adds what you choose from a backup to the current profile without replacing anything: items already there are skipped, changed ones come back as copies, and restored scheduled tasks start paused

**Screenshots**

| | |
|---|---|
| ![The Home dashboard](docs/screenshots/home.webp) | ![The tab bar, expanded to show names](docs/screenshots/tab-bar.webp) |
| The Home dashboard | The tab bar, expanded to show names |
| ![A project: its chats, instructions, folder, and sources](docs/screenshots/projects.webp) | ![Memory notes, updated by the model every few messages](docs/screenshots/memory.webp) |
| A project: its chats, instructions, folder, and sources | Memory notes, updated by the model every few messages |
| ![Code: the agent fixed a bug and the Changes panel shows the diff](docs/screenshots/code.webp) | ![Code: a plan you approve, then a to-do list the agent ticks off](docs/screenshots/code-plan.webp) |
| Code: the agent fixed a bug, with the change as a diff you can undo | Code: a plan you approve first, then a to-do list |
| ![Transcribe: files, links, songs, languages, and speakers](docs/screenshots/transcribe.webp) | ![A transcript with three speakers in two languages](docs/screenshots/transcript.webp) |
| Transcribe files, video links, and songs | A transcript with three speakers, in two languages |
| ![Recording a call, with the words showing up live](docs/screenshots/transcribe-meeting.webp) | ![Find speech models on Hugging Face](docs/screenshots/transcribe-models.webp) |
| Record a call: Me and Them, written down as it's said | Find speech models: suggestions, and a Hugging Face search |
| ![An app Penumbra uses through MCP](docs/screenshots/connections.webp) | ![Penumbra as a server, with Claude Code connected](docs/screenshots/mcp-server.webp) |
| An app Penumbra uses through MCP | Penumbra as a server, with Claude Code connected |
| ![The chat Claude Code made when it delegated a job to Penumbra](docs/screenshots/claude-code-chat.webp) | ![An interactive answer](docs/screenshots/chat-widget.webp) |
| The chat Claude Code made when it delegated a job to Penumbra | An interactive answer |
| ![Agents as trading cards](docs/screenshots/agents.webp) | ![Purpose, persona, and avatar](docs/screenshots/agent-editor.webp) |
| Agents as trading cards | Purpose, persona, and avatar |
| ![A chat with an agent that loads a skill](docs/screenshots/agent-chat.webp) | ![An orchestrator run](docs/screenshots/orchestrator.webp) |
| A chat with an agent that loads a skill | An orchestrator run |
| ![A scheduled task and its run log](docs/screenshots/scheduler.webp) | ![A full or incremental backup](docs/screenshots/backup.webp) |
| A scheduled task and its run log | A full or incremental backup |
| ![Finding and making images](docs/screenshots/images.webp) | ![The image viewer](docs/screenshots/lightbox.webp) |
| Finding and making images | The image viewer |
| ![A long chat, summarized to fit](docs/screenshots/long-chat.webp) | ![A locked profile](docs/screenshots/profile-lock.webp) |
| A long chat, summarized to fit | A locked profile |

**Models**
- Model picker (<kbd>⌘L</kbd>) that loads the model into memory, with capability badges (vision, tools, reasoning)
- *My Models*: see what's loaded and how much VRAM it uses, load/eject/delete, and inspect architecture, template, and modelfile
- Sampling controls: temperature, top-k, top-p, min-p, repeat penalty, context length, max tokens, seed, keep-alive

**Downloads**
- Pull anything from the [Ollama library](https://ollama.com/library)
- Search **Hugging Face** for GGUF models and pick a quantization. It's pulled as `hf.co/<repo>:<quant>`
- Pause, resume, and retry downloads, with speed and time remaining; unfinished downloads survive restarts

**Everywhere**
- A tab bar that shows just icons, or expands to show the names of the tabs
- A **Home** dashboard, where Penumbra opens: start a chat from one box, and see recent chats, projects, agents, connections, upcoming tasks, orchestrator runs, loaded models and downloads, recent images, your last backup, and updates at a glance
- A guided tutorial of every tab the first time you open Penumbra (and in each new profile), until you choose not to see it again; Options → Tutorial shows it any time
- Your own name and avatar on your messages (set from the button at the bottom of the sidebar)
- A quiet update check: a small icon in the sidebar when a new version is out. It opens the Updates tab with what's new, and downloads the installer for your computer
- A guided demo of every feature (Options → Guided demo), in its own window with sample data
- Right-click menus for chats, messages, code blocks, models, and downloads
- Keyboard shortcuts: <kbd>⌘N</kbd> new chat, <kbd>⌘L</kbd> model picker, <kbd>Enter</kbd> send, <kbd>Shift</kbd>+<kbd>Enter</kbd> newline

## Requirements

- [Ollama](https://ollama.com/download) installed and running (`ollama serve`)
- [Node.js](https://nodejs.org) 22 or newer
- macOS, Windows, or Linux

## Build from source

```bash
git clone https://github.com/ejsoler/penumbra.git
cd penumbra
npm install
npm run app
```

### Install as a Mac app

```bash
npm run install-app
```

This builds `Penumbra.app`, signs it for local use, and copies it to `/Applications`. Run it again after you pull updates.

### All scripts

| Command | What it does |
| --- | --- |
| `npm run app` | Desktop app with hot reload (Electron + Vite) |
| `npm run dev` | Browser-only version at http://localhost:5173 |
| `npm run build` | Type-check and build the web assets to `dist/` |
| `npm start` | Build, then run in Electron without hot reload |
| `npm run dist` | Package installers for the current OS into `release/` |
| `npm run dist:mac` / `dist:win` / `dist:linux` | Package for a specific OS |
| `npm run install-app` | macOS: package and copy `Penumbra.app` to `/Applications` |
| `npm run icons` | Regenerate icons from `build/icon.svg` |

## Configuration

By default the app talks to Ollama at `http://127.0.0.1:11434`. You can change this in **Options → Server URL**, for example to use Ollama on another machine. That server must allow the app's origin:

```bash
OLLAMA_HOST=0.0.0.0 OLLAMA_ORIGINS=* ollama serve
```

## Project structure

```
electron/         Electron main process, preload bridge, skills, tools (files, terminal, web), update check, menu bar, image generation, transcription, profiles, backups
src/
  updates.ts      Update check state (the sidebar icon, Updates tab, and Options panel)
  backup.ts       What goes into a backup, and merging one back in
  scheduler.ts    Scheduled tasks: timing, running them, menu bar status
  transcripts.ts  Transcription jobs, transcripts, and their export formats
  images.ts       Image models, downloads, and generation state
  profile.ts      Your name and avatar, synced with the profile list
  api.ts          Ollama REST client (streaming chat, pull, show, ps…)
  hf.ts           Hugging Face Hub search + GGUF quant listing
  downloads.ts    Download queue with pause/resume
  store.ts        Persistent state and Ollama polling
  session.ts      Shared chat state (conversations, running reply, pending approvals)
  agents/         Agent loop, tools, skills, agents store, orchestrator planning
  components/     Model picker, Markdown renderer, widget frame, plan card, context menu, icons
  widgets/        Widget sandbox document, system prompt, bundled chart/3D libraries
  views/          Home, Chat, Orchestrator, Scheduler, Images, Transcribe, Agents & Skills, Backup, Updates, My Models, Discover, Hugging Face, Options
build/            App icon source, icon generator, install script
```

## Privacy

Everything runs locally. The app itself talks only to your Ollama server, plus the Hugging Face API when you browse the Hugging Face tab, and GitHub's release list to check for updates (turn that off in the Options tab). Widgets and agents reach the internet only for what they're doing (a map, a weather forecast, a web search or page), under the rules below. Chats and settings are stored in the app's local storage on your machine.

If you use a cloud model from Ollama (names ending in `-cloud`), Ollama sends that chat to its servers. The orchestrator never picks a cloud model for new agents on its own.

Interactive widgets are code written by the model, so Penumbra treats them as untrusted. Each one runs in a sandboxed frame with no network access and no access to your chats, files, or Ollama. It can only resize itself, report errors, and suggest a follow-up question that you choose whether to send.

Widgets can download from a list of approved sites (map tiles, script CDNs, and keyless public data). Any other site needs your OK for that widget, unless you add it to your sites (for all chats, in Options, or for one chat, in its settings panel) or set that chat to **Whole internet**. In every mode, widgets can only make https GET requests: they can't upload or post data, send cookies, or reach your computer, local network, or Ollama. Each widget's network log shows every request it made.

Scheduled tasks run unattended, so they only skip the usual questions for what you allow in each task (opening websites, running commands); everything else waits for you. A command task runs its command without asking each time, since you wrote it.

Image models and the image engine are downloaded only when you choose a model in the Images tab, from Hugging Face and stable-diffusion.cpp's GitHub releases, and checked against the hashes they publish.

Transcription runs on your computer: the sound is never uploaded. Recording a meeting needs the system's permission for the microphone and for the computer's sound (on macOS, System Settings → Privacy & Security → Microphone, and Screen & System Audio Recording); macOS may ask again after an update. Tell people when you record them: in many places the law requires it. The first time, Penumbra downloads what it needs: the speech engine ([sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), from npm), a Node runtime (nodejs.org), and ffmpeg (GitHub), each at a fixed version checked against a hash built into the app; the models, from Hugging Face and GitHub (checked against their published hashes); and, for links, the newest [yt-dlp](https://github.com/yt-dlp/yt-dlp) (GitHub), checked against its published hash. A link's sound is fetched from that site like a browser would, so its terms apply: only transcribe what you have the right to use. Transcripts and a small copy of their sound stay in Penumbra's data folder until you delete them, and aren't part of backups yet.

Profiles keep their data apart, and a profile's password is an app lock: Penumbra won't open the profile without it, but the files on disk aren't encrypted, so use FileVault or BitLocker if others can access your computer. Passwords are stored only as a salted hash.

Backups are plain `.zip` files and aren't encrypted, so keep them somewhere safe. They don't include models or profile passwords.

Agents follow the same internet rules. Their file tools only work inside the folder you choose for a chat, replaced files go to the Trash, and every terminal command waits for your approval, unless you choose to be asked only about risky ones. Approved commands run with your user account's permissions, so read them before you allow them. Skills are stored in Penumbra's data folder (open it from the Skills tab).

## Support

If Penumbra is useful to you, you can support its development on Ko-fi:

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/O8O227N74P)

## License

[MIT](LICENSE)

Interactive answers bundle [Chart.js](https://www.chartjs.org) (MIT), [D3](https://d3js.org) (ISC), and [Three.js](https://threejs.org) (MIT).

*Penumbra is an independent project. It is not affiliated with or endorsed by Ollama or LM Studio.*

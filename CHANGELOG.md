# Changelog

## Unreleased

### Added
- **Transcribe tab.** Turns audio and video files, or a link (YouTube and most video and podcast sites), into text, on your computer. Whisper Turbo handles 99 languages and Parakeet Ultra is about ten times faster for 25 European ones; the language is detected, and a recording can mix several. **Song lyrics, or a noisy recording** takes the music and noise out first and transcribes the voices that are left. Each sung line is heard three ways (the voice alone, with some of the original, and the original), and the version they agree on is kept. **Speakers** tells who speaks when, counting them or using the number you give. Files wait in a queue, the text shows up as it's written, and stopping keeps what's done. Transcripts open to read while you listen: click a line to hear it, double-click to fix its words or its speaker, and name the speakers. Export as text, Markdown, `.srt`, `.vtt`, or `.lrc`, or **Summarize**, translate, or ask about one in a chat, which gets a context length that fits the whole transcript. The speech engine, its tools, and the model you pick download the first time (about 0.8 GB with Parakeet Ultra), at fixed versions checked against hashes kept in the app (yt-dlp is always the newest, checked against its published hash). Transcripts aren't part of backups yet.
- **Record a meeting.** In the Transcribe tab, records your microphone and the computer's sound as two channels, so it works with any call app and no bot joins. What's said shows up live as **Me** and **Them**; choose Speakers to tell the others apart. When you stop, Penumbra listens to the whole recording again and writes the final transcript. What your speakers play back into the microphone is removed, both by the system and by comparing the two channels. The sound is on disk as it's recorded, so a crash or quitting loses nothing: the transcript is finished the next time the app starts. Pause and resume, change tabs while it records, and unplug headphones without losing it.
- **More accurate speech.** Parakeet Ultra is the new usual model. On real meeting, call, and noisy recordings it got 7 to 16% of the words wrong, where Whisper Turbo got 14 to 21% wrong, and it's about ten times faster. **Names and words to listen for** gets people, companies, and jargon right. Noise is deliberately not filtered out first: in the same tests, that made the results worse. Whisper no longer cuts off people who talk fast.
- **Speech models.** Transcribe has the same three tabs as Images: **Transcribe**, **My models**, and **Find models**. Find models suggests Whisper Turbo, Large V3, and Small, and Parakeet Ultra, V3, and V2, and searches Hugging Face for other Whisper and NeMo models converted for sherpa-onnx, such as ones tuned for one language. Opening one reads what kind of model it is, its languages, and its sizes, and says so if Penumbra can't run it. Downloads show their progress, can be cancelled, and pick up where they were after a dropped connection. My models lists the ones on this computer, and the extras for songs, speakers, and links, to download ahead of time, update, or delete.
- **Agents can ask other agents.** Turn on the new **Other agents** tool on an agent (or in a chat's tools) and it can hand part of the work to your other agents: all of them, or only the ones you choose. Each helper works with its own model, persona, skills, and tools, and can ask others in turn, up to three levels and ten questions per reply, never one that is already waiting for an answer. The chat shows each question live: the task, the helper's own steps, and its answer. Approvals say which agent is asking, and a question from a local model to an agent with a cloud model asks you first. It also works inside the orchestrator's and the Scheduler's runs.
- **Copy agents and skills to another profile.** **Copy to profile…** on an agent, a skill, or the Agents page. Choosing an agent also chooses the skills and agents it was given, and the copies are pointed at each other. Identical ones already there are skipped; for others with the same name, keep both or replace. A locked profile asks for its password. Backing up a chat now also includes the agents its agent may ask.
- The tutorial and the guided demo cover both.
- The tutorial has three steps for the Transcribe tab, and the guided demo a Transcripts section with a ready-made one.

### Changed
- Penumbra now describes itself as a local AI toolkit, since it does more than chat with Ollama models.

### Fixed
- **Skills when you write in another language.** A skill described in English was turned down when the request was in Spanish or another language, because the two share no words. Now they load, and skills you pick for an agent ("Only these") no longer need to match word for word.
- Stopping a reply while a tool was running left that step spinning.

## 0.9.0 (2026-12-08)

### Added
- **Code tab.** A coding agent for a project folder, with your local model (a model with the tools badge works best). Each session has a folder, a model, a context length, and its own history; a reply keeps going if you switch tabs. The agent reads files with line numbers, searches with `grep` and `glob`, edits with exact replacements (`edit_file`), writes new files, runs commands, keeps a to-do list (shown in a To-do tab), and can hand a broad search to a read-only sub-agent so long results stay out of the conversation. `PENUMBRA.md`, `AGENTS.md`, and `CLAUDE.md` in the folder are read as project rules. Three approval modes: ask for every edit and command; edit freely and ask only for risky commands (files that hold secrets, like `.env`, still ask); or full access with a warning. **Plan first** limits the agent to reading until you approve its plan. Before each change the file is saved, so the **Changes** panel can show every changed file as a diff, and **Undo changes from here** or **Undo all** puts the files back (commands that ran can't be undone). Cloud models are never picked by default.
- **Terminal: only ask for risky commands.** In a chat's settings, under Tools, a new option for the Terminal lets commands that look harmless (listing, reading, searching, building, testing inside the chat's folder) run without asking. Anything that deletes or overwrites, installs, publishes, changes permissions, uses the network, runs code given inline, or reaches outside the folder (absolute paths, `..`, `~`, redirects) still asks, and the window says it looks risky. It is a convenience check, not a sandbox, and a script you or the model wrote still runs with your account's permissions. Off by default. A third choice, **Full access (never ask)**, runs every command without asking; it shows a warning when you pick it and stays visible in the settings.

## 0.8.0 (2026-11-24)

### Added
- **Projects tab.** All your projects in one place: pick one to see its chats (open one, take it out of the project, add an existing chat, or start a new one) and edit its settings (name, instructions, folder, sources) or delete it.
- **Projects on Home.** A card with your projects, their chats, and when they were last used.
- **Connections (MCP).** Penumbra can now connect to other apps and programs that speak MCP (Model Context Protocol) and use their tools. Add a server in the new **Connections** tab: a program on this computer (stdio, for example `npx -y @modelcontextprotocol/server-filesystem /path`) or a web address (Streamable HTTP, with headers for a key). Penumbra lists the server's tools; turn on **Connected apps** in a chat's tools, or on an agent, and the model can call them. Every call asks first, with **Always allow** per tool, and shows what will be sent. Servers can connect when Penumbra starts, and the examples (Files, Memory, Fetch) get you going. Slow tools are fine: each server has a **longest wait** (5 minutes by default), a server that reports progress gets the full time again each time it does, and stopping the reply cancels the call. Pictures a tool returns (a viewport screenshot, a chart) are shown in the chat, and a model that can see images gets them too. How much of a tool's result comes into the chat is no longer fixed at 16,000 characters: **Tool Result Limit** in the chat's settings (Generation) is automatic by default, about a third of the context length (18,000 characters at 16K, more with a bigger context), or a number you set, kept to 70% of the context so a result can't push the chat out. Only tools are supported for now. The connections are part of backups (a setting, since they may hold API keys). Connections also appear on Home.
- **Memory.** Chats no longer depend only on a summary to remember: they keep short notes (facts, decisions, preferences, open tasks, results) in three lists: **this chat**, the chat's **project** (shared by its chats), and **you** (lasting things about the user, for every chat). The notes are part of every reply's prompt, sized to the context. Every few of your messages (4 by default, in Options → Memory) the same model reads the new messages and the notes and adds, changes, or removes notes in a quick extra step after the reply, and a line says what changed, with **Undo**. Compacting a chat updates them too. The chat's settings have a **Memory** section (edit, pin so the model leaves a note alone, delete, **Update now**, turn memory off for the chat), and a project's settings list its notes. The model gets three tools: `memory_search`, `memory_save` (notes about you ask first), and `recall`, which finds the exact earlier messages of the chat, even ones that were summarized. Notes of chats and projects whose folder is set are written to `MEMORY.md` there (never what's remembered about you, and never over a `MEMORY.md` Penumbra didn't write; it can be turned off). Keys, passwords, tokens, and long numbers are never kept. Memory is part of backups, and incremental ones notice changed notes.
- **Penumbra as an MCP server.** The other direction of Connections: other apps can connect to Penumbra and use it. **Connections → Penumbra as a server** turns on a local server (HTTP on 127.0.0.1, port 8765 by default, with a secret token; browsers and other computers can't reach it). Four kinds of tools, each off until you allow it and each with its own **Ask me**, which shows a window with the app's name, what it wants to do and the details, and **Always allow** per tool:
  - **Ask models and agents:** `list_models`, `list_agents`, `ask` (sends a message to a model or agent; the conversation is saved as a chat titled “MCP · …”, can continue a chat (which remembers what it read) or start inside a project, follows the project's instructions, sources, and memory, and for a new chat can be given a `folder` and the read-only tools `files` and `web`, so heavy reading happens in Penumbra and only the answer goes back to the calling app).
  - **Read and search chats:** `list_chats`, `read_chat`, `search_chats`, `list_projects`, `read_project`, `read_memory`. Read only.
  - **Manage projects:** `create_project`, `update_project`, `add_project_source`, `move_chat`.
  - **Images and the orchestrator:** `generate_image` (returns the picture) and `run_orchestrator` (plans, runs the agents, and returns the final answer).
  The window shows ready-to-copy settings for apps that take a web address, a one-line command for Claude Code, and for apps that only start programs (Claude Desktop and similar) a small stdio bridge that Penumbra puts in its folder. Long calls keep the connection alive (with progress notifications for clients that ask for them), an app that gives up stops the work, and calls that arrive together (an app asking several things at once) wait their turn instead of failing. Penumbra has to be open. Chats made by an app have memory turned off, and a message an app sends into one of your chats is marked as theirs, so memory never learns from it and never writes a MEMORY.md in a folder the app only meant to read. The server settings, which hold the token, are not part of backups.
- **The tab bar can show names.** A button at the top of the bar expands it to show each tab's name next to its icon (and the Update and profile buttons, and Ollama's status), and collapses it again. Penumbra remembers the choice.
- The tutorial and the guided demo cover the new tabs, memory, the server, and the tab bar.

### Fixed
- A reply whose reasoning comes with only the closing `</think>` tag (some Qwen templates open the tag in the prompt) shows the reasoning in its own block, not as stray text in the answer.
- When Ollama can't read the model's plan (a garbled tool call), the orchestrator asks the model once more before giving up. A new agent in a plan can run without instructions: its purpose is used.
- Models are told not to use the image tool for maps, charts, widgets, or placeholders.
- One permission covers everything the model asks to remember about you in a reply.
- The guided demo finds its chats by id (they are renamed after their first message), and its agents have personas. The README's screenshots are new.

## 0.7.0 (2026-11-23)

### Added
- **Projects.** The folder button at the top of the chat list makes a project, like ChatGPT's project folders: a group of chats that share
  - **instructions** every chat follows,
  - a **local folder**, used by the file and terminal tools unless a chat has its own, and
  - **sources**: text files or notes the model knows in every chat. They go into the prompt while they fit (up to about a third of the context); a longer one is cut to an excerpt and the model reads the rest with a new `project_source` tool.
  Move chats into a project by dragging them onto it or from their right-click menu (**Move to project**, **Remove from project**); the **+** on a project's row starts a chat in it, and a chip at the top of the chat opens the project's settings. Deleting a project keeps its chats. Projects are part of backups (the Backup tab, incremental backups, and the single-chat backup).
- The tutorial and the guided demo cover projects.

## 0.6.0 (2026-11-09)

### Added
- **Edit plan.** A finished (or cancelled) orchestrator run has an **Edit plan** button: change its goal and any task's instructions or agent, remove tasks, add tasks, and add new agents (name, purpose, model, tools, instructions). Nothing changes until you press **Save** or **Save and run**. Tasks you leave alone keep their results; changed ones, and the tasks that use them, run again, and the final answer is written again. Nothing from before is deleted: a task's old result stays under **Earlier results** on its card, and the old final answers under **Earlier answers**. An agent the orchestrator created is updated with your edits. **Run again** runs just the tasks that didn't finish.
- The tutorial and the guided demo mention it.

## 0.5.2 (2026-11-03)

### Fixed
- **Replies after a chat was summarized.** Some models (Qwen's, for one) failed with "System message must be at the beginning" once a chat had a summary, and others ignored the summary. The summary now goes inside the single system message.
- **Compact now** works again after an error: before, once it said it couldn't summarize, it did nothing on later tries.
- **README.** The Download section, with the installers, is now first.

## 0.5.1 (2026-11-03)

### Changed
- **Screenshots.** All the README screenshots are new, with today's interface, and there are new ones of Home, a summarized long chat, and an incremental backup.
- **Compact now** summarizes everything but the last few messages, so it makes room even in a chat that isn't long yet (before, it could say there was nothing to summarize).
- **Guided demo.** It starts on Home, and a new "Long chats" section compacts a chat and shows a reply cut off at Max Tokens and then continued. The Backup and Scheduler steps mention incremental and scheduled backups. The tutorial mentions the context meter and Compact now.

## 0.5.0 (2026-11-03)

### Added
- **Incremental and scheduled backups.** The Backup tab can make a **Full** backup or an **Incremental** one, with only what's new or changed since it was last backed up (Penumbra remembers a fingerprint of everything it saves). The Scheduler has a new **Backup** task that saves a full or incremental backup in a folder you choose, named with the date and time, without asking; an incremental run with nothing new saves no file, and the run log says what was saved. When restoring, **Use the backup's version** replaces items that are already here, so a full backup and then its incremental ones can be restored in order (it's chosen automatically for incremental backups).
- **Home.** Penumbra now opens on a Home dashboard: ask something to start a chat right away, and see every tab at a glance (recent chats, agents to chat with, upcoming scheduled tasks, orchestrator runs, loaded models and downloads, recent images, your last backup, and whether an update is out), each with a link to jump in. The tutorial starts with it.
- **Long chats keep going.** Chats no longer lose their beginning when they outgrow the model's context:
  - Older messages are sent in a shorter form: widget code, attached files, and images in earlier messages are replaced by short notes (the chat on screen doesn't change; the last few messages always go whole).
  - When a chat still wouldn't fit, the model first summarizes the older part ("Summarizing earlier messages to make room…"), and from then on gets the summary instead of those messages. A line in the chat marks where the summary ends; click it to read the summary, or stop using it.
  - **Compact now** (in the settings panel, and in a notice above the message box when the context is over 80% full) summarizes on demand.
  - The context meter warns when it's nearly full and offers **Raise to…**, a bigger context up to the model's own maximum.
- **Continue a cut-off reply.** When a reply stops at the **Max Tokens** limit, it says so and offers **Continue**, which picks it up exactly where it stopped.

## 0.4.0 (2026-11-02)

### Added
- **Adjust an agent's image.** **Adjust image** under an agent's card (or **Adjust…** in its avatar menu) opens a preview of the card: drag the picture to choose what shows, and zoom with the slider or the scroll wheel. The round avatar uses the same framing. New image avatars are saved at 512px, so they stay sharp when zoomed.
- **Backup tab.** Save chats (with their attachments and widgets), agents, skills, images, scheduled tasks (with their run logs), and settings in one .zip file: everything, or the items you pick from each list. **Only those in the chosen chats** picks just the images your chosen chats show. **Restore** opens a backup, shows what's in it, and adds what you choose to the current profile: items already here are skipped, changed ones are added as copies, chats keep their agents and images, and restored scheduled tasks start paused. Settings are only replaced if you choose them. Models and profile passwords aren't included.
- **Back up one chat.** A button at the top of each chat (and **Back up this chat…** in a chat's right-click menu) saves that chat in a backup file with what it needs: its agent, the agent's skills, and the images it shows. Restore it from the Backup tab.
- **Internet access per chat.** Each chat's settings panel has its own Internet access: **Approved sites, ask for others** or **Whole internet** (with a warning first), and sites only that chat may use. New chats start with the default from **Options**, and every chat checks the sites in Options first, then its own. A widget asking for a site offers **Always in this chat** next to **Always in all chats**.

### Changed
- **Tutorial and guided demo.** The tutorial shows backing up a chat, adjusting an agent's picture, and Updates. The guided demo shows a chat's own internet access, adjusting the Writer's picture, the Images and Backup tabs, and backing up one chat; it now also keeps its own images folder, so it never sees yours.

## 0.3.1 (2026-11-02)

### Changed
- **Updates tab.** The arrow icon in the sidebar now opens an Updates tab instead of a small card. It shows the full release notes with their screenshots, the download with its progress, and Skip this version, without cutting off the buttons. **Options → Updates** links to it.

## 0.3.0 (2026-10-31)

### Added
- **Images tab (local image generation).** Make images on your computer, outside Ollama:
  - Search Hugging Face for GGUF image models, see each repo's files and sizes, and download one. Penumbra reads each file's type first: Z-Image and FLUX.1 are supported; others show as not supported yet.
  - Images are made by [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp), downloaded from its GitHub releases the first time (Apple Silicon Macs, and x64 Windows and Linux). Each model family's shared files (VAE and text encoders) are downloaded once.
  - Downloads resume if interrupted and are checked against the hashes Hugging Face and GitHub publish.
  - Models marked "not for all audiences" are hidden unless you choose to show them, labeled 18+, and ask before downloading.
  - Choose size, steps, and seed; recent images are kept with their settings.
  - **Generate…** in the avatar menu (agents and your profile) makes an avatar with your image model.
  - **Images in chats and agents:** a new **Images** tool. Ask for a picture in any chat and the model creates it with your image model; it appears in the reply, with its size, seed, and a button to show the file. It's on for chats once an image model is installed, and agents get it with the **Images** checkbox. Orchestrator tasks can use it too.
  - **Where images are saved:** in **Pictures/Penumbra** by default, with readable names (date, time, and the start of the prompt). **Change…** in the Images tab picks another folder, and **Reset** goes back. In a chat with a folder, images are saved in that folder. Chats keep only a short reference to each image, and only images Penumbra made can be shown. Deleting one from the gallery moves it to the Trash.
- **Image lightbox.** Click any image (in a reply, one you attached, or in the Images tab) to see it full-window. Zoom with the wheel or a pinch toward the pointer, drag to move around, double-click to zoom in or fit, and use the arrow keys to step through a set. The prompt shows underneath, scrolls when it's long, and has a button to copy it. **Show in folder** opens the file, and Esc closes.
- **Profiles.** Keep separate chats, agents, skills, settings, scheduled tasks, and image history for different people or uses (Work, Personal…). Create and switch profiles from the button at the bottom of the sidebar; downloaded models are shared. Your existing data becomes the first profile.
  - **Passwords:** a profile can have a password. Penumbra shows a lock screen until it's entered, and nothing in the profile starts before that. **Lock now** locks it right away. Passwords are stored only as a salted scrypt hash, and wrong guesses slow down after five. It's an app lock: it doesn't encrypt the files on disk (FileVault or BitLocker does).
  - Deleting a profile (its password is needed) removes its chats, settings, and skills; images it saved in folders stay.
  - **Move a chat to another profile:** right-click it → **Move to profile…**. A profile with a password asks for it. The chat's agents come along if the other profile doesn't have them, and its generated images still show there.
  - **Default profile:** ★ in the profile list picks the profile Penumbra opens at startup. The default profile can't be deleted until another one is the default.
- **Tutorial.** A guided tour of every tab opens when Penumbra starts: chat (chats, agent picker, model, interactive answers, message box, settings), the orchestrator, the scheduler, agents and skills, images, My Models and Discover, your profile, and Options. Each step switches to its tab, highlights the feature, and explains it. It shows at every start until you click **Don't show again**; that choice is per profile, so each new profile sees it once. **Options → Tutorial** opens it again and turns the startup display back on.
- **Your own approved sites:** add your own sites to the approved list in **Options → Internet access** (one list for all chats; each chat's settings panel shows a summary and a link to it) (`api.example.com`, `*.example.com` for every subdomain, or paste a link), and remove them there. Widgets and agents' web tools use them without asking. Local addresses and IPs can't be added.

### Changed
- The **Developer** tab is now **Options** (with a gear icon): server, tutorial, internet access, guided demo, updates, and API examples.
- Internet access is set once for all chats in **Options → Internet access**; each chat's settings panel shows a summary with a link there.

## 0.2.0 (2026-10-30)

### Added
- **Interactive answers.** The model can reply with small live apps (calculators, charts, diagrams, 3D views, quizzes) that run inside the chat. It decides on its own when an app helps more than text.
- **Interactive** switch at the top of each chat to turn it on or off. It is on by default, and a short notice explains it the first time.
- Chart.js 4, D3 7, and Three.js are built in, so widgets work offline.
- Widget toolbar: full screen, save as a standalone `.html` file, view code, copy code, reload.
- Follow-up questions: a widget can offer questions that go into your message box. Nothing is sent until you send it.
- **Ask model to fix:** when a widget shows an error, one click sends the error to the model and asks for a corrected widget.
- A "best with 7B+" hint when a small model is selected with interactive answers on.
- **Internet for widgets:** maps (Leaflet with OpenStreetMap or Esri tiles), live public data (weather, earthquakes, exchange rates, Wikipedia, countries), and libraries from CDNs.
  - A built-in list of approved sites works right away. Any other site shows an Allow / Always allow / Run offline card on that widget first.
  - Optional **Whole internet** mode in the settings panel, with a warning before it turns on.
  - Every widget has a network log listing each request it made, including blocked ones.
  - If a widget tries a site it wasn't granted, a bar offers to allow it.
  - Errors a widget catches and logs with `console.error` also show the **Ask model to fix** button.
  - Built-in `penumbra.geocode()` helper, so maps place landmarks from OpenStreetMap instead of the model's memory, which is often hundreds of meters off.
- **Agents.** A new **Agents & Skills** tab to create agents: a name, a model, instructions, and the skills and tools each one may use. Start from a template (Researcher, Writer, Coder, Analyst) or a blank agent, and pick an agent in any chat.
- **Personas.** **New agent** opens a short wizard: a **Purpose**, an **Agent name**, and a **Persona** (a sentence or two on personality, communication style, and approach, with a few ideas to start from). Every agent keeps the model's full knowledge and abilities; the persona shapes how it talks, reasons, and works, for the whole conversation. Templates come with personas, the orchestrator gives new agents one, and **Instructions** are now optional extra rules.
- **Agent avatars.** Give an agent an image (upload or drop one; it's cropped to a square and kept small) or an emoji, in the wizard or on its page. Agents without one show colored initials. Avatars appear in the agent list, the chat's agent picker, and next to the agent's replies.
- **Agent trading cards.** The Agents tab shows each agent as a trading card in its own color: name and model size, the avatar as card art, its purpose, its tools as abilities, and its persona as flavor text. Cards tilt and shine under the pointer. **Edit** and **Chat** sit under each card; **All agents** (or **← All agents**) brings you back.
- **Your profile.** The new button at the bottom of the sidebar sets your name and avatar (an image or an emoji). They appear on your messages instead of "You". Both stay on your computer and aren't sent to the models.
- **Skills** in the same format Claude uses: a folder with a `SKILL.md` and optional reference files. Create and edit them in the app, import folders or `.zip` files, and turn each one on or off. The model only sees each skill's name and description, and loads the full skill when a task matches it.
- **Tools** for agents and chats, using Ollama's tool calling:
  - **Web:** search (DuckDuckGo, no key) and read pages.
  - **Read files** and **Write files** in a folder you choose for the chat. A replaced file goes to the Trash first.
  - **Terminal:** run commands in that folder. Every command asks you first.
  - Each reply shows the tools it used, in place, with what they returned.
- **Attach text files** to a message (notes, CSVs, code); the model gets their contents.
- **Orchestrator.** Pick it in a chat, or open the new **Orchestrator** tab, and give it a goal:
  - It proposes a plan: which existing agents to use, which new agents to create (with model, tools, and instructions), and the tasks, with dependencies.
  - You review and edit the plan, then run it. Tasks run one at a time on their agents, each getting the results it depends on, and the orchestrator writes the final answer.
  - The Orchestrator tab lists every run and shows a board with one column per agent and live task cards.
  - Agents it creates are saved to the Agents tab.
- **Scheduler.** A new **Scheduler** tab for timed tasks:
  - A task can be a prompt for a model or agent, an orchestrator goal (planned and run without review, since nobody is there to approve it), or a terminal command in a folder.
  - Run it once at a set time, daily or on chosen weekdays at a set time, or every N minutes or hours. **Run now** runs it right away.
  - Each task has its own chat (⏰ in the chat list) that collects every run's result. Runs don't build on each other: each one starts from the task's prompt.
  - **Without asking:** choose what a task may do on its own (open websites, run terminal commands). Anything else waits for your OK, with a notification.
  - While any task is on, closing the window keeps Penumbra in the menu bar (system tray on Windows and Linux) so tasks run on time. Quit from the menu bar icon. You can turn this off.
  - A **run log** on each task: every run with its start time, what triggered it (on schedule, Run now, or missed while Penumbra was quit), how long it took, the result or error, the tools it used, and any wait for your OK. It keeps the last 50 runs per task, and you can clear it.
  - A notification when a task finishes or needs you. Tasks run one at a time and wait while you're using the chat. A run missed while Penumbra was quit runs once when it opens.
- **Guided demo.** **Developer → Guided demo → Start demo** opens the tour from `docs/DEMO.md` in its own window, with demo chats, agents, skills, and files, so yours aren't touched. A panel shows each step, and nothing happens until you click Next. Closing the window deletes the demo's files.
- **Update check.** Penumbra asks GitHub for the latest release shortly after it opens and twice a day. A newer version shows as a small arrow icon at the bottom of the sidebar, with no pop-ups. Clicking it shows what's new and downloads the installer for your computer to the Downloads folder, checking it against the release's checksum. You can also skip that version. The **Developer** tab has **Check now** and a switch to turn the check off.

### Changed
- Chats with interactive answers or tools use a context of at least 16K tokens, since widget replies and tool results are long.
- Replies keep streaming when you switch to another tab.
- Single line breaks in replies are kept, so addresses, lists, and memos read as written.
- The internet setting in the chat panel is now **Internet access** and covers both widgets and agents' web tools.

### Security
- Widgets run in a sandboxed iframe with an opaque origin and a strict Content Security Policy that allows only the sites granted to that widget. They have no access to the app, its storage, or Ollama.
- The app blocks navigation and permission requests from any embedded frame.
- In every mode, widget requests are limited to https GET: no uploads or posts, no cookies, no WebSockets, no addresses over 2,048 characters, and nothing on this computer, the local network, or the Ollama server (checked again after DNS lookup).
- Widgets identify themselves to websites only as Penumbra, never with anything from your chat.
- A widget whose height keeps growing (a layout loop) is frozen instead of growing forever.
- Agent web tools follow the same rules: sites outside the approved list ask first (once, always, or for the rest of a run), and nothing on this computer, the local network, or the Ollama server can be reached, even through redirects.
- File tools can't leave the chat's folder (symlinks included), and the folder can't be the whole disk or your home folder.
- Terminal commands always need your approval, one by one. They run with your user account's permissions, so read each one before you allow it.
- The orchestrator never assigns a cloud model to a new agent on its own when it plans with a local model.

## 0.1.0 (2026-10-20)

First release.

- Chat with streaming Markdown, code highlighting, reasoning ("thought process"), image attachments, edit & resend, regenerate, branch, and per-chat system prompts.
- Model picker, My Models (load, eject, delete, inspect), and sampling controls.
- Downloads from the Ollama library and Hugging Face (GGUF), with pause, resume, and retry.
- Right-click menus and keyboard shortcuts.
- Installers for macOS (DMG), Windows (NSIS), and Linux (AppImage, deb).

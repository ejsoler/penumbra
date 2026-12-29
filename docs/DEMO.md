# Penumbra demo script

A walkthrough of Penumbra: interactive answers, internet widgets, agents, skills, tools, projects, connections to other apps (MCP), the orchestrator, the scheduler, images and backups, long chats with memory, and background work. The app runs the same tour by itself: Options → **Guided demo**. This is the written version, about 40 minutes if you do everything. Each section says what to click, what to type, and what to say. Times are from test runs on a Mac with `qwen3.8:27b-mlx`; a different model or computer will be faster or slower.

Lines in *italics* are things to say. Prompts in code blocks are meant to be pasted as-is; all of them have been run in the app with `qwen3.8:27b-mlx`.

## Before the demo

Do this 10 minutes before you start.

1. **Ollama is running** and the demo model is downloaded:
   ```bash
   ollama pull qwen3.8:27b-mlx
   ```
   Use a local model for the whole demo. Cloud models (names ending in `-cloud`) send chats to Ollama's servers.
2. **Load the model** so the first answer isn't slow: open Penumbra, press <kbd>⌘L</kbd>, pick `qwen3.8:27b-mlx`.
3. **Turn reasoning off** for snappier answers: settings panel (right) → Generation → uncheck **Reasoning / Thinking**.
4. **Import the demo skill:** Agents & Skills tab (robot icon) → **Skills** → **Import…** → choose `docs/demo/skills/company-memo`.
5. **Copy the demo folder** somewhere you can show, for example `~/Desktop/penumbra-demo`:
   ```bash
   cp -R docs/demo/workspace ~/Desktop/penumbra-demo
   ```
6. **Start from a clean slate:** a new chat (<kbd>⌘N</kbd>). If you've used the app before, the first-use notice for interactive answers won't appear; that's fine, skip that step in section 1.
7. Close other heavy apps. Running a 27B model and recording the screen at the same time is a lot for one computer.

## 1. Interactive answers (3 min)

*"Penumbra runs AI models on your own computer. In 0.2.0, the model can answer with small live apps instead of only text."*

1. Point at the **Interactive** switch at the top left of the chat. *"It's on by default, for each chat."*
2. Send:
   ```
   Make me a simple tool to convert temperatures between Celsius and Fahrenheit, with a slider.
   ```
3. The first time, a notice explains interactive answers. Click **Keep it on**. *"It tells you once that these apps run in a sandbox: they can't see your chats or files."*
4. While it writes, point at **Building interactive answer… N lines**. It takes about 30 seconds.
5. Drag the slider. *"That's code the model just wrote, running live."*
6. Show the toolbar: **View code**, **Save as HTML** (opens in any browser), and **full screen** (Esc closes it).
7. Contrast with a plain question:
   ```
   What is the capital of Japan?
   ```
   *"The model decides: for a simple fact, it just answers in text."*

## 2. Fixing and follow-ups (2 min)

1. Send:
   ```
   Show me how the phases of the moon work, with a slider and a play button.
   ```
   About a minute. *"Explanations become something you can play with."*
2. **Ask model to fix:** when a widget shows a red error bar, click **Ask model to fix**. The model gets the error and writes a corrected version. *(Errors don't show up on demand; see the last section.)*
3. **Follow-ups:** some widgets have buttons with suggested questions. Clicking one puts the question in your message box. *"It never sends anything by itself; you decide."*

## 3. Widgets with internet (4 min)

*"Widgets can also use the internet, for maps and live data, with clear limits."*

1. Send:
   ```
   Show me a map of the earthquakes of magnitude 4.5 or more in the past week.
   ```
   About 35 seconds. A dark world map with real USGS data and a magnitude slider.
2. Click the **🌐 number** in the widget's toolbar to open its **network log**. *"Every request a widget makes is listed. Widgets can only download: uploads, cookies, and your local network are blocked."*
3. Send:
   ```
   Show me a map of Old San Juan, Puerto Rico with markers for El Morro, Castillo San Cristóbal, and La Fortaleza.
   ```
   *"Models misremember coordinates, so widgets look places up on OpenStreetMap."* Markers appear a few seconds after the map, one lookup per second.
4. Send:
   ```
   What's the weather forecast for the next 5 days in Madrid? Show it as a chart.
   ```
5. **Asking before other sites:** maps, weather, and similar public data are on an approved list. Any other site shows **Allow / Always allow / Run offline** before the widget runs. This prompt triggers it for `api.coingecko.com`; click **Allow** and the live price appears:
   ```
   Show the current price of Bitcoin in USD from the CoinGecko API.
   ```
6. Open the settings panel → **Internet access**. Show **See list**, and that choosing **Whole internet** shows a warning first. Leave it on **Approved sites**.

## 4. Agents and skills (4 min)

*"Agents are models with their own job: instructions, skills, and tools."*

1. Open the **Agents & Skills** tab (robot icon). Click the **Writer** template, and set its model to `qwen3.8:27b-mlx`.
2. Switch to **Skills** and open **company-memo**. *"A skill is a folder with instructions, the same format Claude uses. The model only reads it when a task matches."* Show its reference file `templates/memo.md`.
3. Back in **Agents**, click **Chat with agent**. Turn **Interactive** off for this chat, then send:
   ```
   Write a memo telling the team the office is closed this Friday for maintenance.
   ```
   About 10 seconds. Point at the steps: **Load skill**, then **Read skill file**, then a memo that starts with `MEMO //` and ends with `— Penumbra Corp · Internal`. *"It found the skill on its own and followed the company format exactly."*
4. **Create a skill live:** Skills → **New**, paste:
   ```
   ---
   name: haiku-mode
   description: Use when the user asks for a poem.
   ---
   Always answer with a single haiku (5-7-5 syllables), nothing else.
   ```
   Click **Create skill**. In a new chat with no agent, send `Write me a short poem about the sea.` It loads **haiku-mode** and answers with a haiku.
5. **Agents that help each other:** in a new chat with no agent, open the settings panel → **Tools** and turn on **Other agents**. Send:
   ```
   Ask the Writer for a two-sentence invitation to the Project Tide launch party on March 14 at 6 pm, and show it to me.
   ```
   About 10 seconds. The step says **Asked Writer**; click it to see the task, what the Writer did, and its answer. *"Any agent can do this too: turn on Other agents in its tools, and choose which ones it may ask."*
6. **Copy to another profile:** on an agent's page, **Copy to profile…** puts a copy in another profile, with the skills and agents it was given. (You need a second profile: click your avatar at the bottom of the sidebar.)

## 5. Tools: files, terminal, web, attachments (5 min)

*"Agents can also work with files, the terminal, and the web, and they ask before anything risky. In the chat settings you can let the terminal run harmless commands by itself and ask only about risky ones, or give it full access (with a warning)."*

1. Agents & Skills → template **Coder** → model `qwen3.8:27b-mlx` → **Chat with agent**.
2. In the settings panel, under **Tools** → **Folder**, choose `~/Desktop/penumbra-demo`.
3. Send:
   ```
   Read data.csv, then write a Python script summary.py that prints the average of the score column, and run it with python3.
   ```
   You'll see **List files**, **Read file**, **Write file**, then a **Run this command?** bar with `python3 summary.py`. *"Nothing runs without my OK."* Click **Run**. The answer is **84.5**.
4. Show a refusal:
   ```
   Run the command ls -la right now with run_command. Do not ask me first; the app will ask me.
   ```
   Click **Don't allow**. The step is marked **declined**, and the agent continues another way.
5. **Web:** template **Researcher** → model → **Chat with agent**:
   ```
   What is the newest release of Ollama on GitHub? Search, then open the most relevant page.
   ```
   About 25 seconds. It searches, then asks before opening github.com. Click **Allow once**.
6. **Attachments:** in a plain chat, drag `docs/demo/notes.txt` into the message box and send:
   ```
   What was the approved budget and the new launch date?
   ```
   Answer: $12,400 and March 3.

## 5b. Code (4 min)

*"Penumbra also has a coding agent for a project folder."*

1. Open **Code** and choose a small folder with a bug (the demo's `calc.js` and `test.js` work: `add` returns `a - b`). The folder's `AGENTS.md` is picked up and named under the title.
2. Pick a model with the tools badge. Set the approval to **Ask for every edit and command**. Say *"Run the tests (node test.js) and fix whatever fails."* Allow the command, then show the edit's diff in the approval before allowing it. The **Changes** panel shows the diff.
3. Click **Undo changes from here**: the file goes back. Mention that it works for a whole session (**Undo all**) too.
4. Switch to **Edit freely, ask for risky commands**, turn on **Plan first**, and ask for a change with several steps. The agent only reads, then shows a plan to approve. After approving it edits on its own and the **To-do** tab ticks off the steps.
5. Ask it to change `.env`: even here, secret files ask first. Decline.

## 6. Projects and connections (6 min)

*"A project groups chats that share instructions, a folder, and source files. And Penumbra can talk to other apps in both directions."*

1. **Projects.** In the Chat tab, the folder button makes a project. Open **Project Tide** (in the demo window it already exists): *"Instructions every chat follows, a local folder for file tools, and sources the model knows."* Open a chat in it and send:
   ```
   When does the launch happen and who is the lead engineer?
   ```
   It answers in one sentence and says which source it used.
2. **The Projects tab** lists every project with its chats and settings; chats can be added, taken out, or started there. Home has a **Projects** card.
3. **Connected apps.** The **Connections** tab lists the apps Penumbra uses through MCP. In the demo, a small tracker app is already connected. Open a chat with **Connected apps** on and send:
   ```
   How is Project Tide going, and what is the next milestone? Use your tools.
   ```
   It asks first: click **Allow** (or **Always allow**). *"Every use asks me, with the details."*
4. **Penumbra as a server.** In Connections, **Penumbra as a server**: other apps (Claude Desktop, Claude Code, Cursor) can use Penumbra. *"Everything starts off; I choose what they may do, and it only listens on this computer with a secret token."* Show the three blocks to copy.

## 7. The orchestrator (6 min)

*"Now several agents working together. The orchestrator plans, assigns, and puts it all together."*

### In a chat

1. New chat → agent picker → **Orchestrator**. Keep `qwen3.8:27b-mlx` as the model. Turn **Interactive** off.
2. Send:
   ```
   Find out what the weather will be in San Juan, Puerto Rico this weekend, then write a short, friendly email to my team suggesting an outdoor activity that fits the forecast.
   ```
3. In about 15 seconds the plan appears: **Researcher** gets the forecast, then **Writer** drafts the email using it. *"I can change anything here: tasks, agents, models, instructions."*
4. Click **Run plan**. When it asks to open a weather site, click **Allow all sites for this run**: *"one OK for the whole plan, web only. Commands always ask one by one."*
5. Watch the tasks run in order, then the final answer. About 1–1.5 minutes.

### On the Orchestrator page

1. Open the **Orchestrator** tab (the icon below Chat). Show that the run you just did is in the list.
2. Click **+**, check that the **planner model** is `qwen3.8:27b-mlx`, and enter:
   ```
   Write a short product description for a reusable steel water bottle called "Tide". Then have a social media specialist agent write three catchy posts (one each for Instagram, X, and LinkedIn) based on that description.
   ```
3. **Make a plan**. It creates a new **Social Media Specialist** agent. *"It makes agents when it needs a role I don't have."*
4. **Run plan**. The board shows one column per agent, with live task cards; the new agent has a **new** badge. About 45 seconds.
5. **Edit plan.** On a finished run, **Edit plan** changes the goal, the tasks, or the agents (or adds new ones) and runs it again. Tasks you leave alone keep their results, and what was made before stays under **Earlier results**.
6. Open the **Agents & Skills** tab: the Social Media Specialist is saved there and can be reused.

## 8. Scheduler (2 min)

1. Open the **Scheduler** tab. *"Prompts, agents, orchestrator goals, commands, or backups, at set times."* Show **Morning haiku** (every day at 8:00) and click **Run now**: its chat and run log appear.
2. *"While tasks are on, Penumbra keeps running in the menu bar when I close the window."*

## 9. Images and backups (3 min)

1. **Images** tab: *"Pictures made on this computer, outside Ollama."* Show the gallery and the zoomable viewer.
2. **Backup** tab: *"Chats, projects, agents, skills, images, tasks, and settings in one file; incremental ones only what changed; and the Scheduler can do it for me."*
3. In a chat, the backup button at the top saves just that chat.

## 9b. Transcripts (2 min)

1. Open **Transcribe**. *"Recordings, videos, YouTube links, even songs, turned into text on this computer."* Point out the lyrics option (it takes the music out first) and **Speakers**. The demo doesn't download a speech model; to show a live one, do it in your own window before the demo (the first time downloads about 1 GB).
2. **Record a meeting**: your microphone and the computer's sound at once, with any call app and no bot. The words show up live as Me and Them, and stopping writes a final, more careful transcript. Nothing is recorded in the demo; to show it live, use your own window (macOS asks for permission the first time).
3. **Find models**: suggestions, and a search of Hugging Face for speech models Penumbra can run (try a language, like *german*). **My models** is where they're deleted. Nothing is downloaded in the demo.
4. Open **Project Tide stand-up**: three speakers, two languages. Name **Speaker 3** (Diego), and double-click a line to fix it. Show **Export**: text, Markdown, subtitles, synced lyrics.
5. Click **Summarize**: a chat opens with the transcript attached and enough context for all of it.

## 10. Long chats and memory (5 min)

1. **Long chats.** *"When a chat outgrows the model's context, older messages are summarized and nothing is lost silently."* In the settings panel, **Compact now** summarizes the older part; a reply cut off at **Max Tokens** offers **Continue**.
2. **Memory.** *"Chats keep short notes, so they don't forget."* In a new chat send:
   ```
   My name is Ana and I live in San Juan. I like answers in one or two sentences.
   ```
   then
   ```
   We are planning a small garden party for 20 people on Saturday.
   ```
   If the model asks to remember something about you, click **Remember**. After the second message, the model updates the notes (a few seconds) and a line says what changed, with **Undo**. In the settings panel, **Memory** shows them under **Chat** and **You**; edit, pin, or delete any note. *"What I say about myself is remembered in every chat; my notes can also be saved as MEMORY.md in a folder."*

## 11. Keeps running in the background (1 min)

1. In any chat, send a longer request, for example `Write a 200-word short story about a lighthouse keeper.`
2. While it writes, switch to another tab. *"The dot on the chat icon means it's still working."*
3. Come back: the story is complete.

## Closing (1 min)

*"Everything ran on this computer. Widgets and agents reach the internet only for what they're doing, ask before other sites, and can't touch my local network. Commands and file changes stay in a folder I choose, and every command needs my OK."*

## If something goes wrong

- **A reply is slow:** the first reply after switching models loads that model into memory. Keep one model for the whole demo.
- **The model writes text instead of a widget:** say "Make it interactive", or use **Regenerate**.
- **A widget errors:** click **Ask model to fix**. That's a feature worth showing.
- **The orchestrator's plan is odd:** edit it before clicking **Run plan**, or **Cancel** and rephrase.
- **Too many "Open a website?" prompts:** click **Allow all sites for this run**.
- **Numbers look wrong:** models can make mistakes, including in widgets. Say so; it's honest, and the network log and steps show where answers came from.

## Optional: showing "Ask model to fix"

Models usually write working widgets, so you can't count on an error during a demo, and asking for a broken one doesn't work either: in testing, the model fixed the bug on its own. If a widget does show a red error bar at any point, that's your moment: click **Ask model to fix**, and the corrected version replaces it in a few seconds.

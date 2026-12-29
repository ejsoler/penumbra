// The guided demo (docs/DEMO.md), started from the Options tab. It opens a separate window with its own
// storage, skills and images folders, and demo files, so your chats, agents, skills, and images are never touched. A panel
// in that window shows the next step; nothing happens until "Next" is clicked.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { setSkillsFolder } = require('./skills.cjs');
const { setImagesFolder } = require('./images.cjs');

const DEMO_FILES = path.join(__dirname, '..', 'docs', 'demo');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fs.cpSync doesn't read from the app's asar archive; this does. */
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else fs.writeFileSync(b, fs.readFileSync(a));
  }
}

/** A fresh demo folder each time: skills, and the workspace the Coder works in. */
function prepareFiles() {
  const base = path.join(app.getPath('userData'), 'demo');
  fs.rmSync(base, { recursive: true, force: true });
  const skills = path.join(base, 'skills');
  copyDir(path.join(DEMO_FILES, 'skills'), skills);
  fs.mkdirSync(path.join(skills, 'haiku-mode'), { recursive: true });
  fs.writeFileSync(path.join(skills, 'haiku-mode', 'SKILL.md'), '---\nname: haiku-mode\ndescription: Use when the user asks for a poem.\n---\nAlways answer with a single haiku (5-7-5 syllables), nothing else.\n');
  const folder = path.join(base, 'penumbra-demo');
  copyDir(path.join(DEMO_FILES, 'workspace'), folder);
  const images = path.join(base, 'images');
  fs.mkdirSync(images, { recursive: true });
  fs.writeFileSync(path.join(images, 'history.json'), '[]');
  const codeFolder = path.join(base, 'penumbra-code');
  copyDir(path.join(DEMO_FILES, 'code-project'), codeFolder);
  // Stored without the leading dot so packaging can't skip it.
  fs.renameSync(path.join(codeFolder, 'dot-env'), path.join(codeFolder, '.env'));
  // A finished transcript: speech models are too big to download in a demo. The Transcribe tab looks next to the images folder.
  const transcripts = path.join(base, 'transcripts');
  fs.mkdirSync(transcripts, { recursive: true });
  fs.writeFileSync(path.join(transcripts, 'demo-meeting.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(DEMO_FILES, 'transcript.json'), 'utf8')), createdAt: Date.now() }));
  return { skills, images, folder, codeFolder, notes: fs.readFileSync(path.join(DEMO_FILES, 'notes.txt'), 'utf8') };
}

function seed(model, folder) {
  const agent = (id, name, description, instructions, tools, persona) => ({ id, name, description, persona, model, instructions, skills: [], tools, createdAt: 1 });
  const agents = [
    agent('res', 'Researcher', 'Gathers facts and explains them clearly, with sources when it has them.', 'You are a careful researcher. Search the web for current or specific facts, read the most relevant pages, and answer with well-organized findings and the addresses you used. Say clearly when you are unsure, and never invent sources or numbers.', ['skills', 'web'], 'Curious and careful. Checks facts twice, says plainly what it isn’t sure about, and keeps answers well organized.'),
    agent('wri', 'Writer', 'Drafts and edits text: emails, posts, summaries, documents.', 'You are a skilled writer and editor. Match the requested tone and length. Prefer clear, plain language. Return the finished text without commentary unless asked.', ['skills'], 'Warm and concise. Writes in clear, friendly language and gets to the point without losing the personal touch.'),
    agent('cod', 'Coder', 'Writes, explains, and reviews code.', "You are an expert programmer. Look at the existing files before changing anything, write correct, idiomatic code that matches the project's style, and test it when you can. Explain briefly what you changed.", ['skills', 'files', 'write', 'terminal'], 'Calm and thorough. Explains the why behind a change, flags risks early, and keeps solutions simple.'),
  ];
  const chats = [
    { title: 'Demo · Interactive', interactive: true },
    { title: 'Demo · Internet', interactive: true },
    { title: 'Demo · Writer', agentId: 'wri' },
    { title: 'Demo · Poem' },
    { title: 'Demo · Team', tools: ['skills', 'agents'] },
    { title: 'Demo · Coder', agentId: 'cod', folder },
    { title: 'Demo · Researcher', agentId: 'res' },
    { title: 'Demo · Attachment' },
    { title: 'Demo · Orchestrator', agentId: 'orchestrator' },
    { title: 'Demo · Story' },
    { title: 'Demo · Long reply' },
    { title: 'Demo · Project', projectId: 'demo-project' },
    { title: 'Demo · Connected app', tools: ['skills', 'mcp'] },
    { title: 'Demo · Memory' },
  ].map((c, i) => ({ id: 'demo' + i, model, systemPrompt: '', messages: [], updatedAt: 100 - i, interactive: false, ...c }));
  const tomorrow8 = new Date();
  tomorrow8.setDate(tomorrow8.getDate() + 1);
  tomorrow8.setHours(8, 0, 0, 0);
  const tasks = [{
    id: 'demo-task', name: 'Morning haiku', enabled: true, kind: 'prompt', model, preApproved: [],
    prompt: 'Write one haiku about the morning. Only the haiku.', schedule: { type: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] },
    nextRun: tomorrow8.getTime(), createdAt: Date.now(),
  }];
  const projects = [{
    id: 'demo-project', name: 'Project Tide', createdAt: 1, folder,
    instructions: 'Answer in one short sentence, and say which source you used.',
    sources: [{ id: 'demo-source', name: 'Launch facts', addedAt: 1, text: 'Project Tide launches on March 14. The budget is 48,000 dollars. The lead engineer is Marisol Vega. The first customer is Harbor Foods.' }],
  }];
  const mcpServers = [{
    id: 'demo-mcp', name: 'Project Tide tracker', transport: 'stdio', command: process.execPath, args: [path.join(__dirname, 'demo-mcp.cjs')],
    env: { ELECTRON_RUN_AS_NODE: '1' }, url: '', headers: {}, enabled: true, allowed: [], createdAt: 1,
  }];
  return { agents, chats, tasks, projects, mcpServers };
}

let demo = null; // the open demo window

async function runDemo(win, model) {
  const wc = win.webContents;
  const alive = () => !win.isDestroyed();
  const js = (code) => (alive() ? wc.executeJavaScript(code) : Promise.reject(new Error('closed')));
  const { skills, images, folder, codeFolder, notes } = prepareFiles();
  setSkillsFolder(wc, skills);
  setImagesFolder(wc, images);
  const { agents, chats, tasks, projects, mcpServers } = seed(model, folder);
  const str = (v) => JSON.stringify(JSON.stringify(v));

  await new Promise((r) => wc.once('did-finish-load', r));
  await js(`localStorage.clear();
    localStorage.setItem('ollama-gui.view', '"chat"');
    localStorage.setItem('ollama-gui.showSettings', 'false');
    localStorage.setItem('ollama-gui.interactiveNoticeSeen', 'true');
    localStorage.setItem('ollama-gui.tutorial', 'hidden');
    localStorage.setItem('ollama-gui.params', JSON.stringify({ think: false }));
    localStorage.setItem('ollama-gui.workspaceModel', ${str(model)});
    localStorage.setItem('ollama-gui.updates', JSON.stringify({ auto: false, skipped: '' }));
    localStorage.setItem('ollama-gui.agents', ${str(agents)});
    (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 512, 512);
      g.addColorStop(0, '#f6d365'); g.addColorStop(1, '#e0688f');
      x.fillStyle = g; x.fillRect(0, 0, 512, 512);
      x.font = '230px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('✍️', 340, 330);
      const list = JSON.parse(localStorage.getItem('ollama-gui.agents'));
      list.find((a) => a.id === 'wri').avatar = c.toDataURL('image/webp', 0.86);
      localStorage.setItem('ollama-gui.agents', JSON.stringify(list));
    })();
    localStorage.setItem('ollama-gui.conversations', ${str(chats)});
    localStorage.setItem('ollama-gui.schedule', ${str(tasks)});
    localStorage.setItem('ollama-gui.projects', ${str(projects)});
    localStorage.setItem('ollama-gui.mcpServers', ${str(mcpServers)});
    localStorage.setItem('ollama-gui.codeSessions', ${str([{ id: 'demo-code', title: 'Calculator', root: codeFolder, model, mode: 'ask', plan: false, numCtx: 32768, messages: [], todos: [], turn: 1, createdAt: Date.now(), updatedAt: Date.now() }])});
    localStorage.setItem('ollama-gui.codeCurrent', 'demo-code');
    localStorage.setItem('ollama-gui.memorySettings', JSON.stringify({ auto: true, every: 2, file: true }));
    location.reload();`);
  await new Promise((r) => wc.once('did-finish-load', r));
  await sleep(1500);

  // ---- acting in the app ----
  const view = (title) => js(`document.querySelector('.rail-btn[title="${title}"]').click()`).then(() => sleep(500));
  // A chat is renamed after its first message, so the demo's chats are found by id, not by their first title.
  const chatIds = Object.fromEntries(chats.map((c) => [c.title, c.id]));
  const openChat = async (title) => {
    await view('Chat');
    await js(`(() => {
      const c = JSON.parse(localStorage.getItem('ollama-gui.conversations') || '[]').find((x) => x.id === ${JSON.stringify(chatIds[title] ?? '')});
      const name = c ? c.title : ${JSON.stringify(title)};
      const item = [...document.querySelectorAll('.view-host .conv-item')].find((e) => e.querySelector('.conv-title')?.textContent === name);
      if (!item) throw new Error('Chat not found: ' + name);
      item.click();
    })()`);
    await sleep(600);
  };
  const checkModel = async () => {
    const m = await js(`(document.querySelector('.view-host .agent-model') || document.querySelector('.view-host .picker-btn'))?.innerText || ''`);
    if (!m.includes(model)) throw new Error(`This chat isn't using ${model} (${m.trim()}), so nothing was sent.`);
  };
  const type = async (selector, text) => {
    const set = (t) => js(`(() => { const ta = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(t)}); ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    for (let i = 1; i < text.length; i += 3) {
      await set(text.slice(0, i));
      await sleep(12);
    }
    await set(text);
  };
  const waitDone = async () => {
    for (let t = 0; t < 900; t++) {
      await sleep(1000);
      if (t > 2 && !(await js(`!!document.querySelector('.view-host .send-btn.stop')`))) return;
    }
  };
  const send = async (text, { wait = true } = {}) => {
    await checkModel();
    await type('.view-host .composer textarea', text);
    await sleep(300);
    await js(`document.querySelector('.view-host .send-btn').click()`);
    if (wait) await waitDone();
  };
  // Only visible buttons: the chat stays mounted (hidden) on other tabs.
  const clickText = (text) => js(`(() => { const b = [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.innerText.trim().startsWith(${JSON.stringify(text)}) && !b.disabled).pop(); if (b) b.click(); return !!b; })()`);
  const waitFor = async (code, secs = 300) => {
    for (let t = 0; t < secs; t++) {
      if (await js(code)) return true;
      await sleep(1000);
    }
    return false;
  };
  /** A plan runs only if every agent in it uses the demo's model. */
  const runPlan = async () => {
    const bad = await js(`[...document.querySelectorAll('select')].filter(s => s.offsetParent && [...s.options].some(o => o.value === ${JSON.stringify(model)}) && s.value && s.value !== ${JSON.stringify(model)}).map(s => s.value)`);
    if (bad.length) throw new Error(`The plan uses another model (${bad.join(', ')}). Change it to ${model}, then click Retry.`);
    if (!(await clickText('Run plan'))) throw new Error("Couldn't find the Run plan button.");
  };
  const page = '.content-inner > :not(.view-host)';
  /** Sends a message in the Code tab and waits for the agent to stop (it may wait for the user's approvals). */
  const codeSend = async (text) => {
    await type('.code-composer textarea', text);
    await sleep(300);
    await js(`document.querySelector('.code-composer .send-btn').click()`);
    await sleep(2500);
    for (let t = 0; t < 900; t++) {
      if (!(await js(`!!document.querySelector('.code-composer .send-btn.stop')`))) return;
      await sleep(1000);
    }
  };
  const codeSelect = (value) => js(`(() => { const s = document.querySelector('.code-bar .code-select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  /** The Max Tokens field in the chat's settings panel. */
  const setMaxTokens = (n) => js(`(() => {
    const label = [...document.querySelectorAll('.settings label.field')].find((l) => l.innerText.startsWith('Max Tokens'));
    const input = label?.querySelector('input');
    if (!input) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(String(n))});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

  const STEPS = [
    { t: 'Welcome', say: `A tour of Penumbra, one step at a time. This window is separate: its chats, agents, and skills are demo copies, and closing it deletes them. Every reply uses ${model}. Click Next to start.` },
    { t: 'The tab bar', say: 'Every tab is an icon. The arrow at the top shows their names, and hides them again. Penumbra remembers the choice.', run: async () => { await js(`!document.querySelector('.rail.wide') && document.querySelector('.rail-toggle')?.click()`); await sleep(600); } },
    { s: 'Home', t: 'Home', say: 'Penumbra opens here. The box starts a new chat, and each card shows a tab at a glance: recent chats, projects, agents, connections, upcoming tasks, orchestrator runs, models and downloads, images, backups, and updates.', run: async () => { await js(`document.querySelector('.rail.wide') && document.querySelector('.rail-toggle')?.click()`); await view('Home'); } },
    { s: '1. Interactive answers', t: 'Temperature converter', say: 'Sends a prompt in a chat with Interactive on: the model answers with a small live app (about 30 seconds).', run: async () => { await openChat('Demo · Interactive'); await send('Make me a simple tool to convert temperatures between Celsius and Fahrenheit, with a slider.'); } },
    { t: 'Try it', say: 'Drag the slider. In the widget toolbar: View code, Save as HTML, and full screen (Esc closes it). Click Next when you’re ready.' },
    { t: 'A simple question', say: 'For a simple fact, the model just answers in text.', run: () => send('What is the capital of Japan?') },
    { s: '2. Explanations and fixes', t: 'Phases of the moon', say: 'An explanation you can play with (about a minute).', run: () => send('Show me how the phases of the moon work, with a slider and a play button.') },
    { t: 'Ask model to fix', say: 'If a widget ever shows a red error bar, click "Ask model to fix". Otherwise, go on.' },
    { s: '3. Widgets with internet', t: 'Earthquake map', say: 'Real USGS data (about 35 seconds).', run: async () => { await openChat('Demo · Internet'); await send('Show me a map of the earthquakes of magnitude 4.5 or more in the past week.'); } },
    { t: 'Network log', say: 'Click the 🌐 number in the widget toolbar: every request is listed. Widgets can only download, never upload.' },
    { t: 'Old San Juan', say: 'Markers appear a few seconds after the map: it looks the places up on OpenStreetMap.', run: () => send('Show me a map of Old San Juan, Puerto Rico with markers for El Morro, Castillo San Cristóbal, and La Fortaleza.') },
    { t: 'Weather in Madrid', run: () => send("What's the weather forecast for the next 5 days in Madrid? Show it as a chart.") },
    { t: 'A new site', say: 'CoinGecko isn’t on the approved list, so the widget asks first. Click "Always in this chat" and the price appears: the site is added to this chat’s own list.', run: () => send('Show the current price of Bitcoin in USD from the CoinGecko API.') },
    { t: 'Internet access for this chat', say: 'Each chat has its own Internet access, shown in the settings panel: approved sites or the whole internet (it warns first), and sites only this chat may use. CoinGecko is there now. New chats start with the default from Options.', run: async () => {
      if (!(await js(`!!document.querySelector('#chat-internet')`))) await js(`document.querySelector('.view-host .topbar-right').click()`);
      await sleep(400);
      await js(`document.querySelector('#chat-internet')?.scrollIntoView({ block: 'center', behavior: 'smooth' })`);
    } },
    { s: '4. Agents and skills', t: 'Agents', say: 'Writer, Coder, and Researcher are ready, all using the demo model.', run: async () => {
      await js(`document.querySelector('.view-host .topbar-right')?.closest('main') && document.querySelector('.settings') && document.querySelector('.view-host .topbar-right').click()`);
      await view('Agents & Skills');
    } },
    { t: 'Adjust a picture', say: 'Drag the Writer’s picture to choose what shows on the card, and zoom with the slider or the scroll wheel. The round avatar follows. Click Save (or Cancel).', run: async () => {
      await js(`[...document.querySelectorAll('.tcard-wrap')].find((w) => w.innerText.includes('Writer'))?.querySelector('.tcard-actions button[title^="Choose"]')?.click()`);
      await sleep(400);
    } },
    { t: 'Skills', say: 'Open company-memo and its file templates/memo.md. haiku-mode is installed too.', run: async () => {
      await js(`document.querySelector('.adjust-modal') && [...document.querySelectorAll('.adjust-modal button')].find((b) => b.textContent === 'Cancel').click()`);
      await clickText('Skills');
    } },
    { t: 'A memo with a skill', say: 'The Writer loads company-memo on its own: watch for the Load skill and Read skill file steps.', run: async () => { await openChat('Demo · Writer'); await send('Write a memo telling the team the office is closed this Friday for maintenance.'); } },
    { t: 'Poem → haiku', say: 'No agent: it loads haiku-mode and answers with a haiku.', run: async () => { await openChat('Demo · Poem'); await send('Write me a short poem about the sea.'); } },
    { t: 'Agents that help each other', say: 'This chat may ask your other agents. The model hands the invitation to the Writer, and the step shows what it was asked, what it did, and its answer (click it to open). Any agent can do this too, with the Other agents tool.', run: async () => { await openChat('Demo · Team'); await send('Ask the Writer for a two-sentence invitation to the Project Tide launch party on March 14 at 6 pm, and show it to me.'); } },
    { t: 'Copy to another profile', say: 'In your own profiles, “Copy to profile…” puts a copy of an agent or skill in another profile, with the skills and agents it was given. This demo has only one profile, so there is nowhere to copy to here.', run: () => view('Agents & Skills') },
    { s: '5. Tools', t: 'Coder with a folder', say: 'Reads data.csv, writes summary.py, and asks before running it. When the bar appears, click "Run". The answer is 84.5.', run: async () => { await openChat('Demo · Coder'); await send('Read data.csv, then write a Python script summary.py that prints the average of the score column, and run it with python3.'); } },
    { t: 'Saying no', say: 'When it asks to run ls -la, click "Don’t allow". The step is marked declined.', run: () => send('Run the command ls -la right now with run_command. Do not ask me first; the app will ask me.') },
    { t: 'Researcher on the web', say: 'It searches, then asks before opening github.com: click "Allow once".', run: async () => { await openChat('Demo · Researcher'); await send('What is the newest release of Ollama on GitHub? Search, then open the most relevant page.'); } },
    { t: 'Attaching a file', say: 'Attaches notes.txt and asks about it. The answer: $12,400 and March 3.', run: async () => {
      await openChat('Demo · Attachment');
      await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(notes)}], 'notes.txt', { type: 'text/plain' })); document.querySelector('.view-host .composer').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
      await sleep(800);
      await send('What was the approved budget and the new launch date?');
    } },
    { s: '5b. Code', t: 'The Code tab', say: 'A coding agent for a project folder. This session is the “Calculator” folder, which has a bug: add returns a - b. Its AGENTS.md is read as project rules. The approval is set to ask for every edit and command.', run: async () => { await view('Code'); } },
    { t: 'Fix a bug', say: 'It runs the tests first: click "Run". Then it proposes an edit with a diff: click "Allow". Then it runs the tests again: "Run" (about 1.5 minutes).', run: () => codeSend('Run the tests (node test.js) and fix whatever fails.') },
    { t: 'Changes and undo', say: 'The Changes panel shows what changed as a diff. “Undo changes from here” under the reply puts the file back, and Undo all does it for the whole session. You can click it now to see, then ask again later.', run: async () => { await js(`document.querySelector('.code-tabs button')?.click()`); await sleep(300); await js(`document.querySelector('.code-change-head')?.click()`); } },
    { t: 'Plan first', say: 'Switches to “Edit freely” and turns on Plan first. The agent only reads, shows a plan, and waits: click "Approve and start". Then it edits without asking and ticks off the To-do tab (about 3 minutes).', run: async () => {
      await codeSelect('safe');
      await js(`(() => { const c = document.querySelector('.code-toggle input'); if (!c.checked) c.click(); })()`);
      await sleep(300);
      await codeSend('Add a subtract(a, b) function to src/calc.js, export it, and add a test for it in test.js. Use a to-do list, then run the tests.');
    } },
    { t: 'A secret file', say: 'Even when editing freely, files that may hold secrets ask first. It wants to change .env: click "Don’t allow".', run: async () => { await js(`[...document.querySelectorAll('.code-tabs button')].find((b) => b.innerText.startsWith('To-do'))?.click()`); await codeSend('Append the line DEBUG=1 to the .env file using edit_file.'); } },
    { s: '6. Projects and connections', t: 'Project folders', say: 'A project groups chats with shared instructions, a local folder, and source files. Project Tide has instructions and one source, “Launch facts”. Drag chats onto a project, or right-click one to move it.', run: async () => {
      await openChat('Demo · Project');
      await js(`document.querySelector('.project-row button[title="Project settings"]').click()`);
      await sleep(600);
    } },
    { t: 'A chat in the project', say: 'It follows the project’s instructions (one sentence, naming the source) and knows the sources: March 14 and Marisol Vega.', run: async () => {
      await js(`[...document.querySelectorAll('.project-editor button')].find((b) => b.textContent.trim() === 'Done')?.click()`);
      await sleep(400);
      await send('When does the launch happen and who is the lead engineer?');
    } },
    { t: 'The Projects tab', say: 'All projects in one place: the chats in Project Tide, and its instructions, folder, and sources. You can start a chat, add or remove chats, and edit the settings here.', run: async () => { await view('Projects'); } },
    { t: 'Connected apps', say: 'The Connections tab lists the apps Penumbra talks to through MCP. “Project Tide tracker” is connected and offers two tools. Any MCP server works the same way: files, databases, other apps.', run: async () => { await view('Connections'); await waitFor(`!!document.querySelector('.mcp-tool')`, 20); } },
    { t: 'Penumbra as a server', say: 'The other direction: other apps can connect to Penumbra and use it. Everything starts off. You choose what apps may do (ask your models, read chats, manage projects, make images), copy the block for the app, and Penumbra asks before each use.', run: async () => { await js(`[...document.querySelectorAll('.conv-item')].find((e) => e.innerText.includes('Penumbra as a server'))?.click()`); await sleep(500); } },
    { t: 'A chat uses the app', say: 'With Connected apps on, the model calls the tracker. It asks first: click "Allow". The answer: 12 of 15 tasks, beta on March 3, owner Marisol Vega.', run: async () => { await openChat('Demo · Connected app'); await send('How is Project Tide going, and what is the next milestone? Use your tools.'); } },
    { s: '7. The orchestrator', t: 'A plan in a chat', say: 'The orchestrator proposes a plan: the Researcher finds the forecast and the Writer drafts the email. You can edit it before it runs.', run: async () => {
      await openChat('Demo · Orchestrator');
      await send('Find out what the weather will be in San Juan, Puerto Rico this weekend, then write a short, friendly email to my team suggesting an outdoor activity that fits the forecast.');
    } },
    { t: 'Run the plan', say: 'When it asks to open a weather site, click "Allow all sites for this run". Then the tasks run in order (1–1.5 minutes).', run: async () => { await runPlan(); await waitDone(); } },
    { t: 'The Orchestrator page', say: 'A new run from its own page. It should create a new agent: a Social Media Specialist.', run: async () => {
      await view('Orchestrator');
      await js(`document.querySelector('button[title="New run"]').click()`);
      await sleep(500);
      await type(`${page} textarea`, 'Write a short product description for a reusable steel water bottle called "Tide". Then have a social media specialist agent write three catchy posts (one each for Instagram, X, and LinkedIn) based on that description.');
      await sleep(300);
      await clickText('Make a plan');
      await waitFor(`[...document.querySelectorAll('button')].some(b => b.offsetParent && b.innerText.trim().startsWith('Run plan'))`);
    } },
    { t: 'Run it and watch the board', say: 'One column per agent, with live task cards. The new agent has a "new" badge (about 45 seconds).', run: async () => {
      await runPlan();
      await sleep(2000);
      await waitFor(`![...document.querySelectorAll('button')].some(b => b.offsetParent && b.innerText.trim() === 'Stop')`, 600);
    } },
    { t: 'Edit a finished run', say: 'Edit plan changes the goal or any task, adds a task, or adds a new agent (with its own model, tools, and instructions), then runs it again. Tasks you leave alone keep their results, and nothing from before is deleted.', run: async () => {
      await clickText('Edit plan');
      await sleep(500);
      await clickText('Add agent');
    } },
    { t: 'The new agent is saved', run: async () => { await clickText('Cancel'); await view('Agents & Skills'); } },
    { s: '8. Scheduler', t: 'Scheduled tasks', say: 'Tasks run prompts, agents, orchestrator goals, commands, or backups at set times. "Morning haiku" runs every day at 8:00.', run: async () => {
      await view('Scheduler');
      await js(`[...document.querySelectorAll('${page} .conv-item')].find(e => e.innerText.includes('Morning haiku'))?.click()`);
    } },
    { t: 'Run now', say: 'Runs the task right away. Its result goes to its own chat, and the run log at the bottom records it.', run: async () => {
      await clickText('Run now');
      await sleep(1500);
      await waitFor(`!document.querySelector('.run-entry.running') && !!document.querySelector('.run-entry')`, 300);
      await js(`document.querySelector('.run-row')?.click(); document.querySelector('.run-log')?.scrollIntoView({ block: 'center', behavior: 'smooth' })`);
    } },
    { s: '9. Images and backups', t: 'Images', say: 'Make pictures on this computer, outside Ollama: search Hugging Face for an image model and download it here (nothing is downloaded in the demo). Then any chat or agent can create images.', run: () => view('Images') },
    { s: '9b. Transcripts', t: 'Transcribe', say: 'Turns recordings, videos, and links (YouTube and most video sites) into text on this computer, in 99 languages. Song lyrics takes the music out first, and Speakers tells people apart. The speech model downloads the first time (nothing is downloaded in the demo).', run: async () => { await view('Transcribe'); await js(`document.querySelector('.sidebar button[title="New transcript"]')?.click()`); } },
    { t: 'Record a meeting', say: 'Start recording listens to your microphone and the computer’s sound at once, with any call app and no bot in the call. The words show up live as Me and Them, and stopping makes a final, more careful transcript. Nothing is recorded in the demo.', run: async () => { await js(`[...document.querySelectorAll('main .panel h4')].find((h) => h.textContent === 'Record a meeting')?.closest('.panel').animate([{ boxShadow: '0 0 0 0 #6c5ce7' }, { boxShadow: '0 0 0 8px rgba(108,92,231,0)' }], { duration: 900, iterations: 3 })`); } },
    { t: 'Speech models', say: 'Find models has suggestions and a Hugging Face search: Whisper and Parakeet models, some tuned for one language. Open one to see its languages and sizes before you download it. My models lists what’s on this computer, with the extras for songs, speakers, and links, and deletes what you don’t need.', run: async () => { await clickText('Find models'); } },
    { t: 'A finished transcript', say: 'A meeting with three speakers, in two languages. Click “Speaker 3” to name them (it’s Diego), and double-click a line to fix its words or who said it. Export saves text, Markdown, subtitles, or synced lyrics. Your own transcripts also play the sound, line by line.', run: async () => {
      await js(`[...document.querySelectorAll('.sidebar .conv-item')].find((e) => e.innerText.includes('Project Tide stand-up'))?.click()`);
      await sleep(500);
    } },
    { t: 'Ask about it', say: 'Summarize opens a chat with the transcript attached, with enough context for all of it (about 20 seconds). It should find the hire, the job post by Thursday, and the failing payment tests.', run: async () => {
      if (!(await clickText('Summarize'))) throw new Error("Couldn't find Summarize. Open the transcript first.");
      await sleep(1500);
      await waitDone();
    } },
    { s: '9. Images and backups', t: 'Backup', say: 'Save chats, agents, skills, images, scheduled tasks, and settings in one .zip: a Full backup, or an Incremental one with only what changed since the last. A Backup task in the Scheduler does it on a schedule. Restore adds a backup to this profile. Try Back up… if you like: it asks where to save.', run: () => view('Backup') },
    { t: 'Back up one chat', say: 'The button at the top right of a chat (next to the settings panel button) backs up just that chat, with its agent, skills, and images.', run: async () => {
      await openChat('Demo · Writer');
      await js(`document.querySelector('.view-host .topbar-backup')?.animate([{ boxShadow: '0 0 0 0 #6c5ce7' }, { boxShadow: '0 0 0 8px rgba(108,92,231,0)' }], { duration: 900, iterations: 3 })`);
    } },
    { s: '10. Long chats and memory', t: 'Compact a chat', say: 'When a chat outgrows the model’s context, older messages are summarized automatically. Compact now does it on demand: the line in the chat marks where the summary ends; click it to read the summary (about 30 seconds).', run: async () => {
      await openChat('Demo · Internet');
      if (!(await js(`!!document.querySelector('.ctx-actions')`))) await js(`document.querySelector('.view-host .topbar-right').click()`);
      await sleep(400);
      if (!(await clickText('Compact now'))) throw new Error("Couldn't find Compact now.");
      if (!(await waitFor(`!!document.querySelector('.summary-divider') || !!document.querySelector('.ctx-actions .red')`, 300))) throw new Error('Summarizing took too long.');
      const err = await js(`document.querySelector('.ctx-actions .red')?.innerText || ''`);
      if (err) throw new Error(err);
      await js(`document.querySelector('.summary-divider')?.scrollIntoView({ block: 'center', behavior: 'smooth' })`);
    } },
    { t: 'A reply cut off', say: 'Sets Max Tokens (in the settings panel) to 60, so this reply stops early and says so.', run: async () => {
      await openChat('Demo · Long reply');
      if (!(await js(`!!document.querySelector('.settings')`))) await js(`document.querySelector('.view-host .topbar-right').click()`);
      await sleep(300);
      await setMaxTokens(60);
      await send('Write a 200-word story about a lighthouse keeper.');
    } },
    { t: 'Continue', say: 'Puts Max Tokens back to unlimited and clicks Continue: the reply picks up exactly where it stopped.', run: async () => {
      await setMaxTokens(-1);
      await sleep(300);
      if (!(await clickText('Continue'))) throw new Error("This reply wasn't cut off, so there's nothing to continue.");
      await sleep(1500);
      await waitDone();
    } },
    { t: 'Memory: telling it about you', say: 'Chats keep short notes so they don’t forget. Tell it a few lasting things; after your second message the same model reads them and updates the notes (a few seconds). If it asks to remember something about you, click "Remember".', run: async () => {
      await openChat('Demo · Memory');
      await send('My name is Ana and I live in San Juan. I like answers in one or two sentences.');
    } },
    { t: 'Memory: the notes', say: 'The second message makes the model update the notes: what you said about yourself goes to “You” and is remembered in every chat; the rest stays in this chat. You can edit, pin, or delete notes.', run: async () => {
      await send('We are planning a small garden party for 20 people on Saturday.');
      await waitFor(`!!document.querySelector('.memory-chip') && document.querySelector('.memory-chip').innerText.includes('Memory updated')`, 120);
      if (!(await js(`!!document.querySelector('.memory-panel')`))) await js(`document.querySelector('.view-host .topbar-right').click()`);
      await sleep(500);
      await js(`document.querySelector('.memory-panel')?.scrollIntoView({ block: 'start' })`);
    } },
    { s: '11. Keeps running in the background', t: 'A longer story', say: 'Sends a story and switches tabs: the dot on the Chat icon means it’s still writing.', run: async () => { await openChat('Demo · Story'); await send('Write a 200-word short story about a lighthouse keeper.', { wait: false }); await sleep(2500); await view('My Models'); } },
    { t: 'Back to the chat', say: 'The story is complete.', run: async () => { await sleep(1000); await openChat('Demo · Story'); await waitDone(); } },
    { t: 'That’s the tour', say: 'Everything ran on this computer. More in your own window: profiles (the button at the bottom of the sidebar), Updates, and Options → Tutorial. Close this window to end the demo; its chats and files are deleted.' },
  ];

  // ---- the panel ----
  await js(`(() => {
    document.title = 'Penumbra · Demo';
    const p = document.createElement('div');
    p.id = 'demo-panel';
    p.innerHTML = '<div id="dp-sec"></div><div id="dp-title"></div><div id="dp-say"></div><div id="dp-err"></div><div id="dp-row"><span id="dp-count"></span><span><button id="dp-skip">Skip</button> <button id="dp-next">Next ▶</button></span></div>';
    const css = document.createElement('style');
    css.textContent = '#demo-panel{position:fixed;left:72px;bottom:12px;z-index:5000;width:280px;background:#211d33;border:1px solid #6c5ce7;border-radius:12px;padding:12px 14px;font:13px/1.4 -apple-system,system-ui,sans-serif;color:#e8e6f3;box-shadow:0 12px 36px rgba(0,0,0,.5)}#dp-sec{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#a597ff}#dp-title{font-weight:600;font-size:14px;margin:2px 0 4px}#dp-say{color:#bdb9cf}#dp-err{color:#ffb3b3;margin-top:6px}#dp-err:empty{display:none}#dp-row{display:flex;align-items:center;justify-content:space-between;margin-top:10px}#dp-count{color:#8c88a3;font-size:12px}#dp-next{background:#6c5ce7;border:none;color:#fff;border-radius:8px;padding:6px 12px;font-weight:600;cursor:pointer}#dp-next:disabled{opacity:.55;cursor:default}#dp-skip{background:none;border:1px solid #4a4466;color:#bdb9cf;border-radius:8px;padding:6px 10px;cursor:pointer}';
    document.head.append(css);
    document.body.append(p);
    window.__demo = { next: false, skip: false };
    p.querySelector('#dp-next').onclick = () => { window.__demo.next = true; };
    p.querySelector('#dp-skip').onclick = () => { window.__demo.skip = true; };
  })()`);
  // The panel shows the step about to run; Next runs it, then the following step appears.
  const show = (i, phase, err = '') => {
    const st = STEPS[i];
    const sec = STEPS.slice(0, i + 1).reverse().find((x) => x.s)?.s || 'Penumbra';
    const label = phase === 'running' ? 'Working…' : err ? 'Retry' : i === STEPS.length - 1 ? 'Done' : 'Next ▶';
    return js(`(() => { const $ = (id) => document.getElementById(id);
      $('dp-sec').textContent = ${JSON.stringify(sec)}; $('dp-title').textContent = ${JSON.stringify(st.t)};
      $('dp-say').textContent = ${JSON.stringify(st.say || '')}; $('dp-err').textContent = ${JSON.stringify(err)};
      $('dp-count').textContent = 'Step ${i + 1} of ${STEPS.length}';
      $('dp-skip').style.display = ${JSON.stringify(err ? '' : 'none')};
      $('dp-next').textContent = ${JSON.stringify(label)}; $('dp-next').disabled = ${phase === 'running' || i === STEPS.length - 1};
      window.__demo.next = false; window.__demo.skip = false; })()`);
  };
  const click = async () => {
    for (;;) {
      const d = await js('window.__demo');
      if (d?.next) return 'next';
      if (d?.skip) return 'skip';
      await sleep(250);
    }
  };

  // For testing one part of the demo: PENUMBRA_DEMO_FROM="The Code tab" starts at the step with that title.
  let i = Math.max(0, STEPS.findIndex((x) => x.t === process.env.PENUMBRA_DEMO_FROM));
  let err = '';
  for (;;) {
    await show(i, 'idle', err);
    if (i === STEPS.length - 1) break;
    const action = await click();
    if (action === 'next' && STEPS[i].run) {
      await show(i, 'running');
      try {
        await STEPS[i].run();
      } catch (e) {
        if (!alive()) return;
        err = e.message;
        continue;
      }
    }
    err = '';
    i++;
  }
}

function registerDemo({ createWindow, protectSession }) {
  ipcMain.handle('demo:start', (e, model) => {
    if (e.senderFrame !== e.sender.mainFrame || typeof model !== 'string' || !model.trim()) throw new Error('Not allowed');
    if (demo && !demo.isDestroyed()) {
      demo.show();
      demo.focus();
      return 'focused';
    }
    // A fresh, in-memory storage area: the demo starts clean every time and leaves nothing behind.
    const partition = `penumbra-demo-${Date.now()}`;
    const { session } = require('electron');
    protectSession(session.fromPartition(partition));
    const win = createWindow({ partition });
    demo = win;
    win.on('closed', () => {
      if (demo === win) demo = null;
      fs.rmSync(path.join(app.getPath('userData'), 'demo'), { recursive: true, force: true });
    });
    runDemo(win, model.trim()).catch((err) => {
      if (!win.isDestroyed()) console.warn('Demo stopped:', err);
    });
    return 'started';
  });
}

module.exports = { registerDemo };

// A short guided tour of the app: each step highlights a part of the screen and explains it. It opens at
// startup until the user clicks "Don't show again". The choice is saved per profile, so every new profile
// sees it once. Options → Tutorial opens it again.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { X } from './icons';

const KEY = 'ollama-gui.tutorial';

/** Shown at startup unless the user chose "Don't show again" (in this profile). */
export const tutorialAtStart = () => {
  try {
    return localStorage.getItem(KEY) !== 'hidden';
  } catch {
    return false;
  }
};
export const setTutorialAtStart = (on: boolean) => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'hidden');
  } catch {
    /* storage unavailable */
  }
  emit();
};

let open = tutorialAtStart();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const openTutorial = () => {
  open = true;
  emit();
};
const closeTutorial = () => {
  open = false;
  emit();
};
const useOpen = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, () => open);

interface Step {
  title: string;
  body: string;
  /** What to highlight; none means a card in the middle. */
  target?: string;
  /** The tab the target lives on. */
  view?: string;
}

const STEPS: Step[] = [
  { title: 'Welcome to Penumbra', body: 'Penumbra is a local AI toolkit for your desktop. This is a tour of every tab: chat with local models, interactive answers, projects, agents, connections to other apps, the orchestrator, scheduled tasks, code, images, transcription, backups, and your options. The chat and agent models run on Ollama; images and transcription use their own engines.' },
  { title: 'The tab bar', body: 'Every tab is an icon on the left. The arrow at the top expands the bar to show their names, and collapses it again. Penumbra remembers your choice.', target: '.rail-toggle' },

  // Home
  { title: 'Home', body: 'Penumbra opens here. Ask something to start a chat, and see each tab at a glance: recent chats, projects, agents, connections, scheduled tasks, orchestrator runs, loaded models and downloads, images, backups, and updates. Click a card’s link to go there.', target: '.home-grid', view: 'home' },

  // Chat
  { title: 'Your chats', body: 'Every chat is saved here. + starts a new one (⌘/Ctrl+N). Right-click a chat to rename, duplicate, export it as Markdown, move it to a project or another profile, or delete it.', target: '.view-host aside.sidebar', view: 'chat' },
  { title: 'Projects', body: 'The folder button makes a project: a group of chats with shared instructions, a local folder for file tools, and source files or notes the model knows in every chat. Drag chats onto a project, or right-click one to move it. A project’s settings open from its row.', target: '.view-host aside.sidebar .sidebar-head', view: 'chat' },
  { title: 'Projects tab', body: 'Every project in one place: its chats (open one, take it out, add existing chats, or start a new one) and its settings: instructions, folder, and sources. Home has a Projects card too.', target: '.content-inner > main', view: 'projects' },
  { title: 'Code', body: 'A coding agent for a project folder, like Codex or Claude Code but with your local model. It reads and searches the code, edits files with exact replacements, runs tests and commands, keeps a to-do list, and can hand broad searches to a helper. Choose how much asks first (every edit and command, only risky ones, or full access), turn on Plan first to approve a plan before anything changes, see every change as a diff in the Changes panel, and undo a turn or the whole session. Rules in PENUMBRA.md, AGENTS.md, or CLAUDE.md in the folder are read automatically.', target: '.code-view', view: 'code' },
  { title: 'Agent or orchestrator', body: 'Answer with the plain model, one of your agents, or the orchestrator, which splits a goal into tasks for several agents.', target: '.view-host .agent-picker', view: 'chat' },
  { title: 'Pick a model', body: 'Choose which Ollama model answers (⌘/Ctrl+L). It loads into memory when you pick it. Badges show what each model can do, like vision, tools, or reasoning.', target: '.picker-btn', view: 'chat' },
  { title: 'Interactive answers', body: 'With this on, the model can reply with small live apps: calculators, charts, maps, diagrams. Turn it off for plain text, per chat.', target: '.ia-switch', view: 'chat' },
  { title: 'Ask anything', body: 'Type here and press Enter. Attach images for vision models, or text files like notes and CSVs. Ask for a picture and the model can create one with your image model.', target: '.composer', view: 'chat' },
  { title: 'Memory', body: 'Chats keep short notes so they don’t forget when they get long: facts and decisions of this chat, what the project shares, and lasting things about you. Every few messages the same model updates them, quick and in the background; you can edit, pin, or delete any note. The model can search them, and earlier messages, with its tools. Options → Memory sets how often, and the MEMORY.md saved in a chat’s or project’s folder.', target: '.view-host .topbar-right', view: 'chat' },
  { title: 'Back up this chat', body: 'Saves this chat in a backup file, with its agent, that agent’s skills, and its images. The Backup tab restores it, here or on another computer.', target: '.view-host .topbar-backup', view: 'chat' },
  { title: 'Chat settings', body: 'This button opens the panel with the system prompt, the tools a chat may use (web, files, terminal, images, connected apps; with the terminal on you can choose to be asked for every command, only for risky ones, or never (full access, with a warning)), a folder for file tools, this chat’s internet access, how full the context is (Compact now summarizes older messages to make room), its memory notes, sampling settings, and how much of a tool’s result may come into the chat.', target: '.view-host .topbar-right', view: 'chat' },

  // Orchestrator
  { title: 'Orchestrator runs', body: 'Every orchestrator run is listed here. + starts a new one.', target: '.content-inner > aside.sidebar', view: 'orchestrator' },
  { title: 'Plan, review, run', body: 'Describe a goal and pick the planner model. The orchestrator proposes tasks and the agents for them (creating new ones if needed). You edit and approve the plan, then follow it on a board with a column per agent, and get the final answer. Edit plan on a finished run changes its goal, task instructions, or agents, adds new ones, and runs it again: tasks you leave alone keep their results, and what was made before stays under Earlier results.', target: '.content-inner > main', view: 'orchestrator' },

  // Transcribe
  { title: 'Transcribe', body: 'Turn audio and video files, or a link (YouTube and most video sites), into text on this computer. Parakeet Ultra is the most accurate for meetings, calls, and noise in 25 European languages; Whisper Turbo knows 99. Give it names and words to listen for, so it spells them right. For songs and noisy recordings, the lyrics option takes the music out first and keeps the voices. Speakers tells people apart. The model you pick downloads the first time; My models shows what’s here and frees space, and Find models has more, like versions tuned for one language, from Hugging Face.', target: '.content-inner > main', view: 'transcribe' },
  { title: 'Record a meeting', body: 'Start recording and Penumbra listens to your microphone and to the computer’s sound, so it works with any call app and no bot joins. You’re “Me” and the others are “Them”, or told apart with Speakers. The words show up as they’re said; when you stop, it listens to everything again and writes the final transcript. The sound stays on this computer. Tell everyone they’re being recorded.', target: '.content-inner > main', view: 'transcribe' },
  { title: 'Your transcripts', body: 'Each one opens to read while you listen: click a line to hear it, double-click to fix its words or who said it, and name the speakers. Export it as text, Markdown, subtitles (.srt, .vtt), or synced lyrics (.lrc), or have a model summarize, translate, or answer questions about it in a chat.', target: '.content-inner > aside.sidebar', view: 'transcribe' },

  // Scheduler
  { title: 'Scheduled tasks', body: 'New task runs a prompt, an agent, an orchestrator goal, a terminal command, or a backup once, daily or on chosen days, or every few minutes or hours. Each task keeps its own chat and a run log.', target: 'button[title="New task"]', view: 'scheduler' },
  { title: 'While tasks are on', body: 'Penumbra can stay in the menu bar when you close the window, so tasks run on time, and notify you when one finishes or needs your OK.', target: '.content-inner > main .panel:last-child', view: 'scheduler' },

  // Agents & Skills
  { title: 'Your agents', body: 'Each agent is a card: avatar, purpose, persona, model, and the tools it may use. Edit opens its page; Chat starts a conversation with it. For a picture, Adjust image lets you drag and zoom to choose what shows on the card.', target: '.tcards, .agents-empty', view: 'agents' },
  { title: 'New agent', body: 'A short wizard: a purpose, a name, a persona (personality and style), an avatar, and a model. Templates like Researcher or Coder are a quick start.', target: '.list-new', view: 'agents' },
  { title: 'Agents that help each other', body: 'Turn on Other agents in an agent’s tools (or in a chat’s settings) and it can hand part of the work to your other agents, all of them or just the ones you choose. Each one works with its own model, skills, and tools, and you see in the chat what it was asked, what it did, and what it answered.', target: '.tcards, .agents-empty', view: 'agents' },
  { title: 'Skills', body: 'Skills are packaged instructions (the SKILL.md format). Create them here or import folders and .zip files; the model loads one only when a task needs it.', target: '.content-inner > aside .sidebar-head .seg button:last-child', view: 'agents' },
  { title: 'Copy to another profile', body: 'Copy to profile… on an agent or a skill (or right-click it in the list) puts a copy in another profile, along with the skills and agents it was given. A locked profile asks for its password.', target: '.agents-page .page-head, .agents-empty', view: 'agents' },

  // Connections
  { title: 'Connections (MCP)', body: 'Connect Penumbra to other apps and programs that speak MCP, a program on this computer or a web address, and their tools show up in your chats. Turn on Connected apps in a chat’s tools, or on an agent, to use them. Every use asks you first, once or always.', target: '.content-inner > main', view: 'connections' },
  { title: 'Penumbra as a server', body: 'The other way round: let apps like Claude Desktop or Cursor use Penumbra. Turn it on, choose what they may do (ask your models, read chats, manage projects, make images; everything starts off), and copy the block it shows into the app. Penumbra only listens on this computer, needs the secret token, and asks you before each tool unless you say otherwise.', target: '.content-inner > aside .conv-item', view: 'connections' },

  // Images
  { title: 'Find image models', body: 'Make pictures on this computer, outside Ollama. Search Hugging Face for image models: Penumbra checks each file before you download it (Z-Image and FLUX.1 work today). Models marked 18+ stay hidden unless you choose to show them.', target: '.page-head .seg button:last-child', view: 'images' },
  { title: 'Create', body: 'Write a prompt, pick a size, and Generate. Steps and seed are optional. Images are saved in Pictures/Penumbra (change it with Change…), and recent ones show below with their prompt.', target: '.images-create > .panel:first-child, .images-empty', view: 'images' },
  { title: 'Your image models', body: 'See what you downloaded and delete what you no longer need. The first model of a family also gets the image engine and a few shared files, so the next ones are smaller.', target: '.page-head .seg button:nth-child(2)', view: 'images' },
  { title: 'Images everywhere', body: 'Ask for a picture in any chat, or give an agent the Images tool, and it appears in the reply (saved in the chat’s folder if it has one). Click any image to zoom, pan, and copy its prompt. Generate… in an avatar menu makes an avatar.' },

  // Models
  { title: 'My Models', body: 'Everything you have installed, and what is loaded in memory right now with how much it uses. Load, eject, or delete models, and see their details.', target: '.content-inner > main', view: 'models' },
  { title: 'Discover', body: 'Find new models in the Ollama library or on Hugging Face (pick a quantization). Downloads can be paused and resumed, and survive restarts.', target: '.discover-tabs', view: 'discover' },

  // Profile
  { title: 'Your profile', body: 'Your name and avatar, and your profiles: each one keeps its own chats, agents, and settings, can have a password, and ★ picks the one that opens at startup.', target: '.rail-profile' },

  // Backup
  { title: 'Backup', body: 'Save chats, agents, skills, images, scheduled tasks, and settings in one .zip file: a full backup, or an incremental one with only what changed. Schedule backups with a Backup task in the Scheduler. Restore adds what you choose from a backup to this profile, without replacing anything.', target: '.backup-page .panel:first-of-type', view: 'backup' },

  // Options
  { title: 'Server', body: 'Where Penumbra finds Ollama. Change it to use Ollama on another computer.', target: '#server', view: 'developer' },
  { title: 'Internet access', body: 'Whether new chats use approved sites or the whole internet (with a warning first), and your own sites, which every chat checks before its own list. Each chat can change its access in its settings panel.', target: '#internet-access', view: 'developer' },
  { title: 'Memory settings', body: 'How often the notes update (every few of your messages), whether Penumbra writes a MEMORY.md in a chat’s or project’s folder, and what it remembers about you. Edit, pin, or forget anything.', target: '#memory', view: 'developer' },
  { title: 'Updates', body: 'Penumbra checks GitHub for new versions. When one is out, an arrow appears at the bottom of the sidebar and opens the Updates tab, with what’s new and the download.', target: '#updates', view: 'developer' },
  { title: 'Guided demo', body: 'A longer, step-by-step tour with real examples, in its own window with sample data, so your chats aren’t touched.', target: '#demo', view: 'developer' },
  { title: 'This tutorial', body: 'Open it again any time from here, and choose whether it shows when Penumbra starts.', target: '#tutorial', view: 'developer' },
  { title: "You're all set", body: 'Start a chat, or open Options → Guided demo for a step-by-step tour with real examples. Have fun!', view: 'chat' },
];

/** Mounted once in the app; `setView` switches tabs so each step's target is on screen. */
export function Tutorial({ setView }: { setView: (v: string) => void }) {
  const isOpen = useOpen();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = STEPS[i];

  useEffect(() => {
    if (isOpen) setI(0);
  }, [isOpen]);

  // Go to the step's tab, then find what to highlight (once the tab has rendered).
  useLayoutEffect(() => {
    if (!isOpen) return;
    if (step.view) setView(step.view);
    let frame = 0;
    const find = () => {
      const el = step.target ? (document.querySelector(step.target) as HTMLElement | null) : null;
      setRect(el && el.offsetParent !== null ? el.getBoundingClientRect() : null);
    };
    frame = requestAnimationFrame(() => requestAnimationFrame(find));
    window.addEventListener('resize', find);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', find);
    };
  }, [isOpen, i]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTutorial();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(STEPS.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen]);

  if (!isOpen) return null;
  const last = i === STEPS.length - 1;
  const neverAgain = () => {
    setTutorialAtStart(false);
    closeTutorial();
  };

  // Place the card next to what it describes: beside the sidebar icons; otherwise below, above, beside, or (for
  // big areas) inside the highlighted part, wherever it fits.
  const PAD = 8;
  const W = 340;
  const H = 280;
  let style: React.CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  if (rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clampX = (x: number) => Math.max(16, Math.min(vw - W - 16, x));
    const clampY = (y: number) => Math.max(16, Math.min(vh - H - 16, y));
    const centerX = clampX(rect.left + rect.width / 2 - W / 2);
    if (rect.left < 90 && rect.width < 120) style = { left: rect.right + 18, top: clampY(rect.top - 10) };
    else if (vh - rect.bottom > H + 24) style = { left: centerX, top: rect.bottom + 16 };
    else if (rect.top > H + 24) style = { left: centerX, bottom: vh - rect.top + 16 };
    else if (vw - rect.right > W + 24) style = { left: rect.right + 16, top: clampY(rect.top) };
    else if (rect.left > W + 24) style = { left: rect.left - W - 16, top: clampY(rect.top) };
    else style = { left: clampX(rect.right - W - 24), top: clampY(rect.top + 24) };
  }

  return (
    <div className="tutorial" role="dialog" aria-label="Tutorial">
      {rect ? (
        <div className="tut-hole" style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />
      ) : (
        <div className="tut-dim" />
      )}
      <div className={`tut-card ${rect ? '' : 'center'}`} style={style}>
        <div className="tut-head">
          <span className="tut-count">{i + 1} / {STEPS.length}</span>
          <button className="icon-btn sm" title="Close for now (Esc)" onClick={closeTutorial}><X size={14} /></button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="tut-dots">
          {STEPS.map((_, n) => <button key={n} className={n === i ? 'on' : ''} aria-label={`Step ${n + 1}`} onClick={() => setI(n)} />)}
        </div>
        <div className="tut-actions">
          <button className="link-btn small" onClick={neverAgain}>Don’t show again</button>
          <span className="flex" />
          {i > 0 && <button className="btn sm" onClick={() => setI(i - 1)}>Back</button>}
          {last ? <button className="btn primary sm" onClick={closeTutorial}>Done</button> : <button className="btn primary sm" autoFocus onClick={() => setI(i + 1)}>{i === 0 ? 'Start tour' : 'Next'}</button>}
        </div>
      </div>
    </div>
  );
}

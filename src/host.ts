// The desktop app's bridge to the Electron main process (electron/preload.cjs). It is missing when
// Penumbra runs in a plain browser (npm run dev), so every caller has to handle `undefined`.
import type { NetMode, WidgetRequest } from './widgets/network';

export interface SkillInfo {
  /** Folder name under <userData>/skills. */
  id: string;
  name: string;
  description: string;
  /** Reference files besides SKILL.md, relative to the skill folder. */
  files: string[];
}

export interface UpdateInfo {
  current: string;
  available: boolean;
  version?: string;
  url?: string;
  notes?: string;
  publishedAt?: string | null;
  /** The installer for this computer, if the release has one. */
  file?: { name: string; size: number } | null;
}

/** A line of a transcript: when it's said, by whom (numbered by who speaks first), and in which language. */
export interface TranscriptSegment { start: number; end: number; text: string; speaker?: number; lang?: string }

export interface TranscribeOptions {
  model: string;
  /** Two-letter code, or empty to find out from the sound. */
  language: string;
  /** Take the music and noise out first, and go by sung lines. */
  lyrics: boolean;
  /** null: don't tell speakers apart. 0: work out how many there are. */
  speakers: number | null;
  /** Names and words to listen for, with the models that can. */
  terms?: string[];
}

export type TranscribePhase = 'waiting' | 'installing' | 'fetching' | 'preparing' | 'vocals' | 'speakers' | 'finding' | 'transcribing' | 'done' | 'stopped' | 'error';

export interface TranscribeJob {
  id: string;
  title: string;
  phase: TranscribePhase;
  pct?: number;
  /** What is being downloaded, and how far. */
  file?: string;
  got?: number;
  total?: number;
  segments: TranscriptSegment[];
  error?: string;
  speakers: boolean;
}

export interface TranscriptInfo {
  id: string;
  title: string;
  createdAt: number;
  duration: number;
  source: { kind: 'file'; path: string } | { kind: 'link'; url: string; uploader?: string } | { kind: 'recording'; microphone: boolean; computer: boolean };
  model: string;
  language: string;
  lyrics: boolean;
  /** Names given to speakers, by number. */
  names: Record<string, string>;
  /** The job stopped before the end. */
  partial?: boolean;
  /** There is a copy of the sound to listen to. */
  audio: boolean;
}
export type Transcript = TranscriptInfo & { segments: TranscriptSegment[] };
export type TranscriptRow = TranscriptInfo & { count: number; preview: string };

export interface TranscribeModel {
  id: string;
  label: string;
  note: string;
  repo: string;
  size: number;
  installed: boolean;
  /** Offered in the Transcribe tab even before it's downloaded. */
  main: boolean;
  /** It can listen for given names and words. */
  terms: boolean;
  /** One Penumbra knows, not added from Hugging Face. */
  suggested: boolean;
  /** Only these languages; missing means nearly all, and empty means it isn't known. */
  languages?: string[];
}
/** A part some options need: vocal isolation, speaker separation, and the link reader. */
export interface TranscribeHelper { id: string; label: string; note: string; size: number; installed: boolean; version?: string }
export interface SpeechDownload { id: string; label: string; phase: 'waiting' | 'downloading' | 'done' | 'cancelled' | 'error'; file?: string; got?: number; total?: number; error?: string }
export interface TranscribeState { supported: boolean; models: TranscribeModel[]; helpers: TranscribeHelper[]; engine: string | null; downloads: SpeechDownload[]; jobs: TranscribeJob[]; disk: number }
/** What a Hugging Face repo has for the speech engine; `reason` says why not. */
export interface SpeechRepo { kind: 'whisper' | 'parakeet' | null; reason: string | null; languages: string[] | null; variants: { id: string; name: string; compact: boolean; size: number }[] }

export interface ImageModel {
  id: string;
  repo: string;
  file: string;
  family: string;
  familyLabel: string;
  size: number;
  nsfw: boolean;
  addedAt: number;
  /** Its family's shared files are all downloaded. */
  ready: boolean;
  missing: string[];
}

export interface ImagesStatus {
  /** stable-diffusion.cpp has a build for this computer. */
  supported: boolean;
  engine: { version: string } | null;
  models: ImageModel[];
  families: Record<string, string>;
  folder: string;
}

export interface SaveDir {
  dir: string;
  isDefault: boolean;
}

export interface GeneratedImage {
  image: string;
  file: string;
  prompt?: string;
  model?: string;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number;
  at?: number;
}

export interface ImageProgress {
  id: string;
  phase: 'engine' | 'downloading' | 'done' | 'error' | 'cancelled';
  file?: string;
  got?: number;
  total?: number;
  error?: string;
}

export interface ProfileInfo {
  id: string;
  name: string;
  avatar?: string;
  hasPassword: boolean;
  /** This window's profile. */
  current: boolean;
  /** The profile Penumbra opens at startup. */
  isDefault: boolean;
}

export interface BackupImage {
  file: string;
  prompt: string;
  at: number;
  width?: number;
  height?: number;
  size: number;
  /** In an opened backup: its name inside the backup. */
  name?: string;
}

export interface BackupSkill {
  id: string;
  name: string;
  description: string;
  /** A hash of its files (this profile's skills only), for incremental backups. */
  hash?: string;
}

/** What an opened backup holds. `data` has the app's JSON (chats, agents, tasks, settings). */
export interface OpenedBackup {
  file: string;
  createdAt: number;
  app: string;
  kind: 'full' | 'incremental';
  data: Record<string, unknown>;
  skills: BackupSkill[];
  images: BackupImage[];
}

/** A tool a connected MCP server offers. */
export interface McpToolInfo {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The server says the tool only reads. */
  readOnly: boolean;
}

/** What the main process needs to start or reach an MCP server. */
export interface McpConnectConfig {
  id: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  url: string;
  headers: Record<string, string>;
}

export type McpCap = 'ask' | 'read' | 'projects' | 'images';

/** What the MCP server (other apps using Penumbra) needs to run. */
export interface McpServerConfig {
  port: number;
  token: string;
  caps: Record<McpCap, boolean>;
  /** Ask the user before an app uses a tool of this kind. */
  confirm: Record<McpCap, boolean>;
  /** Tools the user chose "always allow" for. */
  allowed: string[];
  timeoutSec?: number;
}

export interface McpServerResult {
  text: string;
  images?: { data: string; mimeType: string }[];
  isError?: boolean;
}

export interface CopyCount {
  added: number;
  replaced: number;
  /** Already there and identical, so left alone. */
  same: number;
}
export interface CopyReport {
  agents: CopyCount;
  skills: CopyCount;
  /** Agents that use a skill or agent which isn't in that profile. */
  lost: string[];
}

export interface PenumbraHost {
  mcpServer: {
    start: (cfg: McpServerConfig) => Promise<{ running: boolean; error: string; port: number }>;
    update: (cfg: McpServerConfig) => Promise<void>;
    stop: () => Promise<void>;
    status: () => Promise<{ running: boolean; error: string; port: number; clients: string[]; bridge: string; exe: string }>;
    focus: () => Promise<void>;
    reply: (id: string, result: McpServerResult) => void;
    onCall: (cb: (id: string, call: { tool: string; args: Record<string, unknown>; client: string }) => void) => () => void;
    onCancel: (cb: (id: string) => void) => () => void;
    onAllowed: (cb: (tool: string) => void) => () => void;
  };
  mcp: {
    connect: (cfg: McpConnectConfig) => Promise<{ tools: McpToolInfo[]; info: { name?: string; version?: string; instructions?: string } | null }>;
    disconnect: (id: string) => Promise<void>;
    /** Calls a tool and waits up to `timeoutSec` (progress from the server restarts the wait). `callId` lets `cancel` stop it. */
    call: (id: string, name: string, args: Record<string, unknown>, timeoutSec?: number, callId?: string) => Promise<{ text: string; images: { data: string; mimeType: string }[]; isError: boolean }>;
    cancel: (id: string, callId: string) => Promise<void>;
    /** Servers this window is connected to now (still connected after a reload). */
    state: () => Promise<Record<string, { tools: McpToolInfo[]; info: { name?: string; version?: string; instructions?: string } | null }>>;
    /** Called when a server stops on its own. Returns a function that stops listening. */
    onClosed: (cb: (id: string, reason: string) => void) => () => void;
  };
  backup: {
    /** This profile's skills and images, to choose from. */
    summary: () => Promise<{ skills: BackupSkill[]; images: BackupImage[] }>;
    /** Asks where to save (suggesting `name` and the date), or with `dir` saves there without asking; then writes the .zip. Null if the user cancels. */
    save: (req: { data: Record<string, unknown>; skills: string[]; images: string[]; name?: string; kind?: 'full' | 'incremental'; dir?: string }) => Promise<{ file: string; size: number } | null>;
    /** Asks for a backup and reads it. Null if the user cancels. */
    open: () => Promise<OpenedBackup | null>;
    /** Copies the chosen skills and images (by name in the backup) into this profile, skipping ones already here; returns old → new ids and paths. */
    restoreFiles: (req: { skills: string[]; images: string[]; replace?: boolean }) => Promise<{ skills: Record<string, string>; images: Record<string, string>; skipped: number; replaced?: number }>;
    close: () => Promise<void>;
    reveal: (file: string) => Promise<void>;
  };
  skills: {
    list: () => Promise<SkillInfo[]>;
    read: (id: string) => Promise<string>;
    readFile: (id: string, rel: string) => Promise<string>;
    /** Saves SKILL.md; with no id, creates a new skill folder named after it. Returns the id. */
    save: (id: string | null, content: string) => Promise<string>;
    /** Moves the skill folder to the Trash. */
    remove: (id: string) => Promise<void>;
    /** Asks the user for folders or .zip files and installs every skill in them. */
    import: () => Promise<string[]>;
    reveal: (id?: string) => Promise<string>;
  };
  tools: {
    /** Asks the user to pick a folder; null if they cancel. */
    pickFolder: () => Promise<string | null>;
    list: (root: string, rel?: string, depth?: number) => Promise<string>;
    read: (root: string, rel: string, offset?: number) => Promise<string>;
    write: (root: string, rel: string, content: string) => Promise<{ path: string; replaced: boolean; bytes: number }>;
    /** Writes MEMORY.md in a folder (never over a file Penumbra didn't write). */
    writeMemory: (root: string, content: string) => Promise<{ written: boolean; path?: string; reason?: string }>;
    run: (root: string, command: string, id: string, timeoutSec?: number) => Promise<{ code: number | null; signal: string | null; output: string }>;
    kill: (id: string) => Promise<void>;
    fetch: (url: string) => Promise<{ url: string; status: number; type: string; title?: string; text: string }>;
    search: (query: string) => Promise<{ title: string; url: string; snippet: string }[]>;
    reveal: (root: string) => Promise<string>;
  };
  code: {
    /** A file's lines with numbers, from line `offset` (1-based), up to `limit` lines. */
    read: (root: string, rel: string, offset?: number, limit?: number) => Promise<string>;
    grep: (root: string, pattern: string, opts?: { glob?: string; path?: string; ignoreCase?: boolean; context?: number }) => Promise<string>;
    glob: (root: string, pattern: string, rel?: string) => Promise<string[]>;
    /** Replaces exact text in a file. The previous content is saved under the session and turn first. */
    edit: (root: string, rel: string, oldText: string, newText: string, all: boolean, session: string, turn: number) => Promise<{ path: string; replacements: number; line: number }>;
    write: (root: string, rel: string, content: string, session: string, turn: number) => Promise<{ path: string; created: boolean; bytes: number }>;
    changes: (session: string) => Promise<{ path: string; created: boolean; turn: number }[]>;
    /** The file before the session changed it: null if the session made it, undefined if it didn't touch it. */
    original: (session: string, rel: string) => Promise<string | null | undefined>;
    /** Restores every file changed from this turn on; returns their paths. */
    revert: (root: string, session: string, from: number) => Promise<string[]>;
    tree: (root: string) => Promise<{ entries: { path: string; dir: boolean }[]; cut: boolean }>;
    file: (root: string, rel: string) => Promise<{ binary: boolean; text: string } | null>;
    forget: (session: string) => Promise<void>;
  };
  updates: {
    check: () => Promise<UpdateInfo>;
    /** Downloads the installer for this computer to Downloads; resolves to its path. */
    download: () => Promise<string>;
    cancel: () => Promise<void>;
    /** Opens the downloaded installer (on Windows, Penumbra then quits so it can be replaced). */
    install: (file: string) => Promise<'opened' | 'shown'>;
    reveal: () => Promise<void>;
    onProgress: (cb: (p: { got: number; total: number }) => void) => () => void;
  };
  transcribe: {
    state: () => Promise<TranscribeState>;
    /** Bytes a job with these options downloads first. */
    needs: (options: TranscribeOptions, link: boolean) => Promise<number>;
    /** Queues a file or a link; resolves to the job's id, which its transcript keeps. */
    add: (req: { file?: string; url?: string; options: TranscribeOptions }) => Promise<string>;
    stop: (id: string) => Promise<void>;
    pick: () => Promise<string[]>;
    /** Where a dropped file is on disk. */
    pathOf: (file: File) => string;
    /** Asks the system for the microphone; false if it's refused. */
    mic: () => Promise<boolean>;
    openPrivacy: (what: 'microphone' | 'computer') => Promise<void>;
    /** Bytes to download before a recording with these options can start. */
    recordNeeds: (options: TranscribeOptions) => Promise<number>;
    /** Allows the next request for the computer's sound. */
    recordArm: () => Promise<void>;
    recordStart: (req: { microphone: boolean; computer: boolean; options: TranscribeOptions; title: string }) => Promise<string>;
    /** Ends the recording, which becomes a job with the id returned. */
    recordStop: () => Promise<string | null>;
    /** 16 kHz, 16-bit samples: microphone and computer, interleaved. */
    sound: (data: ArrayBuffer) => void;
    onLive: (cb: (e: { segment?: TranscriptSegment; partial?: { speaker: number; text: string }; warning?: string }) => void) => () => void;
    list: () => Promise<TranscriptRow[]>;
    get: (id: string) => Promise<Transcript | null>;
    update: (id: string, patch: { title?: string; names?: Record<string, string>; segments?: TranscriptSegment[] }) => Promise<Transcript>;
    /** Moves the transcript and its sound to the Trash. */
    remove: (id: string) => Promise<void>;
    /** Deletes a model or a helper. */
    removeModel: (id: string) => Promise<void>;
    /** Looks at a Hugging Face repo without downloading the model. */
    inspect: (repo: string) => Promise<SpeechRepo>;
    /** Downloads a known model or helper, or a variant that `inspect` found in `repo`. */
    download: (req: { id: string; repo?: string }) => Promise<void>;
    cancelDownload: (id: string) => Promise<void>;
    openModels: () => Promise<string>;
    onDownload: (cb: (d: SpeechDownload) => void) => () => void;
    onEvent: (cb: (job: Omit<TranscribeJob, 'segments'> & { segment?: TranscriptSegment }) => void) => () => void;
  };
  images: {
    status: () => Promise<ImagesStatus>;
    /** Reads a Hugging Face GGUF file's architecture without downloading it. */
    inspect: (repo: string, file: string) => Promise<{ arch: string | null; family: string | null; familyLabel?: string | null; reason: string | null }>;
    /** Downloads the model (plus the engine and shared files it needs); resolves to the job id. */
    download: (req: { repo: string; file: string; nsfw?: boolean }) => Promise<string>;
    cancel: (id: string) => Promise<void>;
    remove: (id: string) => Promise<void>;
    /** `folder`: a chat's folder to save in, instead of the chosen save folder. */
    generate: (req: { id: string; prompt: string; width?: number; height?: number; steps?: number; seed?: number; folder?: string }) => Promise<GeneratedImage>;
    stop: () => Promise<void>;
    gallery: (limit?: number) => Promise<GeneratedImage[]>;
    deleteOutput: (file: string) => Promise<void>;
    /** Shows an image in its folder; with no file, opens the save folder. */
    reveal: (file?: string) => Promise<void>;
    /** Opens the folder with models, the engine, and shared files. */
    openModels: () => Promise<void>;
    saveDir: () => Promise<SaveDir>;
    /** Asks the user for a folder; returns the (possibly unchanged) setting. */
    chooseSaveDir: () => Promise<SaveDir>;
    resetSaveDir: () => Promise<SaveDir>;
    onProgress: (cb: (p: ImageProgress) => void) => () => void;
    onGenerate: (cb: (p: { phase: 'loading' | 'sampling' | 'decoding'; step: number; steps: number }) => void) => () => void;
  };
  /** Profiles: separate data, optionally behind a password (an app lock, not disk encryption). */
  profiles: {
    current: () => Promise<ProfileInfo & { locked: boolean }>;
    list: () => Promise<ProfileInfo[]>;
    /** True if the password was right; this window's profile is then unlocked. */
    unlock: (password: string) => Promise<boolean>;
    update: (patch: { name?: string; avatar?: string | null }) => Promise<void>;
    create: (req: { name: string; password?: string }) => Promise<string>;
    /** Reopens the window on another profile. */
    switchTo: (id: string) => Promise<void>;
    /** Reopens the window on this profile, locked. */
    lock: () => Promise<void>;
    /** `next` empty removes the password; `current` is needed when one is set. */
    setPassword: (req: { current?: string; next: string }) => Promise<{ hasPassword: boolean }>;
    remove: (req: { id: string; password?: string }) => Promise<void>;
    /** Makes a profile the one Penumbra opens at startup. */
    setDefault: (id: string) => Promise<void>;
    /** Copies a chat (and agents it uses) into another profile; resolves to its id there. */
    moveChat: (req: { target: string; password?: string; conversation: unknown; agents: unknown[] }) => Promise<string>;
    /** Copies agents and skills into another profile. Ones already there with the same name are replaced or kept beside the copy. */
    copyItems: (req: { target: string; password?: string; agents: unknown[]; skills: string[]; replace: boolean }) => Promise<CopyReport>;
  };
  /** Opens the guided demo in its own window (separate chats, agents, and skills). */
  startDemo: (model: string) => Promise<'started' | 'focused'>;
  setTrayStatus: (status: { enabled: boolean; active: number; next: { name: string; when: string } | null }) => void;
  showWindow: () => void;
  setWidgetNetwork: (policy: { mode: NetMode; hosts: string[]; block: string[] }) => void;
  onWidgetRequest: (cb: (r: WidgetRequest) => void) => () => void;
}

declare global {
  interface Window {
    penumbraHost?: PenumbraHost;
  }
}

export const host = () => window.penumbraHost;

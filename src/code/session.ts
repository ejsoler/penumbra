// Code sessions: a folder, a model, the conversation, the agent's to-do list, and the approval mode.
// Kept in localStorage (per profile) like the other stores; the file snapshots for undo live in the main process.
import { useSyncExternalStore } from 'react';
import { uid } from '../store';
import type { Step } from '../agents/engine';

export type CodeMode = 'ask' | 'safe' | 'full';

export interface Todo { text: string; status: 'pending' | 'doing' | 'done' }

export interface CodeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  steps?: Step[];
  /** The turn this message belongs to (files changed in it can be undone from this turn). */
  turn: number;
  /** A plan the agent proposed, with how it was answered. */
  plan?: { text: string; status: 'waiting' | 'approved' | 'revise' };
  stats?: string;
  error?: string;
  /** The reply stopped before it finished. */
  stopped?: boolean;
}

export interface CodeSession {
  id: string;
  title: string;
  root: string;
  model: string;
  /** How edits and commands are approved. */
  mode: CodeMode;
  /** Plan first: the agent only reads until you approve its plan. */
  plan: boolean;
  numCtx: number;
  messages: CodeMessage[];
  todos: Todo[];
  /** The next turn number; each user message starts one. */
  turn: number;
  createdAt: number;
  updatedAt: number;
}

const KEY = 'ollama-gui.codeSessions';
const CURRENT = 'ollama-gui.codeCurrent';

function load(): CodeSession[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

let sessions = load();
let current: string | null = (() => {
  try {
    return localStorage.getItem(CURRENT);
  } catch {
    return null;
  }
})();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Only write what changed in this window: a reload must not overwrite data put in storage meanwhile. */
let dirty = false;

function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(sessions));
    if (current) localStorage.setItem(CURRENT, current);
  } catch (e) {
    console.warn('Could not save code sessions', e);
  }
}
if (typeof window !== 'undefined') window.addEventListener('beforeunload', flush);

function emit() {
  dirty = true;
  listeners.forEach((l) => l());
  clearTimeout(timer);
  timer = setTimeout(flush, 500);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useCodeSessions = () => useSyncExternalStore(subscribe, () => sessions);
export const useCurrentCode = () => useSyncExternalStore(subscribe, () => current);
export const getCodeSession = (id: string | null) => sessions.find((s) => s.id === id);
export const getCurrentCode = () => current;

export function newCodeSession(root: string, model: string, mode: CodeMode): CodeSession {
  const s: CodeSession = {
    id: uid(), title: root.split(/[\\/]/).filter(Boolean).pop() || 'Code', root, model, mode, plan: false, numCtx: 32768,
    messages: [], todos: [], turn: 1, createdAt: Date.now(), updatedAt: Date.now(),
  };
  sessions = [s, ...sessions];
  current = s.id;
  emit();
  return s;
}

export function updateCodeSession(id: string, patch: Partial<CodeSession> | ((s: CodeSession) => Partial<CodeSession>)) {
  sessions = sessions.map((s) => (s.id === id ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch), updatedAt: Date.now() } : s));
  emit();
}

/** Changes one message of a session. */
export function updateCodeMessage(id: string, msgId: string, patch: Partial<CodeMessage> | ((m: CodeMessage) => Partial<CodeMessage>)) {
  sessions = sessions.map((s) => (s.id === id ? { ...s, messages: s.messages.map((m) => (m.id === msgId ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)) } : s));
  emit();
}

export function selectCode(id: string | null) {
  current = id;
  emit();
}

export function deleteCodeSession(id: string) {
  sessions = sessions.filter((s) => s.id !== id);
  if (current === id) current = sessions[0]?.id ?? null;
  emit();
}

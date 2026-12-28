import type { ChatNet } from './widgets/network';
import type { ChatSummary } from './context';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from './api';
import type { Step } from './agents/engine';
import type { ToolGroup } from './agents/builtins';
import type { Orchestration } from './agents/orchestrator';
import type { GeneratedRef } from './agents/tools';
import type { MemoryItem } from './memory';

export interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  images?: string[];
  /** Text files attached to a user message; the model gets their contents. */
  files?: { name: string; text: string }[];
  model?: string;
  error?: string;
  stopped?: boolean;
  stats?: { tokens: number; tps: number; ttft: number; promptTokens: number; seconds: number };
  /** Tools the model called while writing this reply, in order. */
  steps?: Step[];
  /** The agent that wrote this reply. */
  agentId?: string;
  /** For orchestrator replies: the plan and how its tasks went. */
  orchestration?: Orchestration;
  /** Images a tool created for this reply. */
  generated?: GeneratedRef[];
  /** The reply stopped at the Max Tokens limit; Continue picks it up. */
  truncated?: boolean;
  /** Shown while the reply waits for something, like summarizing older messages. */
  notice?: string;
  /** Sent by another app through the MCP server, not typed by the user (memory never learns from it). */
  external?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  messages: UiMessage[];
  updatedAt: number;
  /** Interactive answers (widgets). Missing means on, the default. */
  interactive?: boolean;
  /** Replies come from this agent (its model, instructions, and skills) instead of the plain model. */
  agentId?: string;
  /** Tools for replies without an agent. Missing means skills only. */
  tools?: ToolGroup[];
  /** The folder file and terminal tools work in. Missing means the project's folder, if it has one. */
  folder?: string;
  /** The project this chat belongs to (see projects.ts). */
  projectId?: string;
  /** This chat's internet access, if it differs from the default for all chats. */
  net?: ChatNet;
  /** The older part of the chat, summarized so the chat fits the model's context (see context.ts). */
  summary?: ChatSummary;
  /** Notes kept from this chat (see memory.ts). */
  memory?: MemoryItem[];
  /** The last message the memory has looked at. */
  memoryUpTo?: string;
  /** The least context this chat's replies need, to fit a long file it started with. */
  minCtx?: number;
  /** Memory is off for this chat. */
  memoryOff?: boolean;
}

export const isInteractive = (c: Conversation | undefined) => c?.interactive !== false;

export interface GenParams {
  temperature: number;
  top_p: number;
  top_k: number;
  min_p: number;
  repeat_penalty: number;
  num_ctx: number;
  num_predict: number;
  /** The most characters one tool result may bring into the chat. 0 = automatic, a share of the context. */
  tool_result: number;
  seed: number;
  think: boolean;
  keep_alive: string;
}

export const DEFAULT_PARAMS: GenParams = {
  temperature: 0.8,
  top_p: 0.9,
  top_k: 40,
  min_p: 0.05,
  repeat_penalty: 1.1,
  num_ctx: 8192,
  num_predict: -1,
  tool_result: 0,
  seed: -1,
  think: true,
  keep_alive: '30m',
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** useState backed by localStorage, with a debounced write so streaming doesn't thrash storage. */
export function usePersistent<T>(key: string, initial: T, delay = 400) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        console.warn(`Could not persist ${key}`, e);
      }
    }, delay);
    return () => clearTimeout(t);
  }, [key, value, delay]);
  return [value, setValue] as const;
}

export interface OllamaState {
  connected: boolean | null;
  version: string;
  models: api.LocalModel[];
  running: api.RunningModel[];
  capabilities: Record<string, string[]>;
  refresh: () => Promise<void>;
}

/** Polls Ollama for installed + loaded models and caches each model's capabilities. */
export function useOllama(): OllamaState {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [ver, setVer] = useState('');
  const [models, setModels] = useState<api.LocalModel[]>([]);
  const [running, setRunning] = useState<api.RunningModel[]>([]);
  const [capabilities, setCapabilities] = useState<Record<string, string[]>>({});
  const capsRef = useRef(capabilities);
  capsRef.current = capabilities;

  const refresh = useCallback(async () => {
    try {
      const [m, r, v] = await Promise.all([api.listModels(), api.listRunning(), api.version()]);
      setModels(m.sort((a, b) => a.name.localeCompare(b.name)));
      setRunning(r);
      setVer(v);
      setConnected(true);
      const missing = m.filter((x) => !capsRef.current[x.name]);
      if (missing.length) {
        const entries = await Promise.all(
          missing.map(async (x) => {
            try {
              return [x.name, (await api.showModel(x.name)).capabilities ?? []] as const;
            } catch {
              return [x.name, []] as const;
            }
          }),
        );
        setCapabilities((c) => ({ ...c, ...Object.fromEntries(entries) }));
      }
    } catch {
      setConnected(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  return { connected, version: ver, models, running, capabilities, refresh };
}

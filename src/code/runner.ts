// Runs a Code session's turn outside React, so a reply keeps going while you look at another tab.
import { useSyncExternalStore } from 'react';
import * as api from '../api';
import { runAgent, toolResultLimit, type Step } from '../agents/engine';
import type { Approval, ApprovalRequest } from '../agents/tools';
import { uid } from '../store';
import { codeTools } from './tools';
import { codeSystemPrompt, loadInstructions } from './prompt';
import { getCodeSession, updateCodeMessage, updateCodeSession, type CodeMessage } from './session';

interface Run {
  ac: AbortController;
  approval: { req: ApprovalRequest; resolve: (a: Approval) => void } | null;
}
const runs = new Map<string, Run>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Whether a session is running, and the approval it is waiting on. */
export function useCodeRun(id: string | null) {
  useSyncExternalStore(subscribe, () => version);
  const r = id ? runs.get(id) : undefined;
  return { running: !!r, approval: r?.approval ?? null };
}
export const anyCodeRunning = () => runs.size > 0;
export const useAnyCodeRunning = () => useSyncExternalStore(subscribe, () => runs.size > 0);

export function answerCodeApproval(id: string, a: Approval) {
  const r = runs.get(id);
  if (!r?.approval) return;
  const { resolve } = r.approval;
  r.approval = null;
  emit();
  resolve(a);
}

export function stopCode(id: string) {
  runs.get(id)?.ac.abort();
}

const HISTORY_LIMIT = 40;

/** What the model sees of earlier turns: just the text (it re-reads what it needs). */
function historyOf(messages: CodeMessage[]): api.ChatMessage[] {
  return messages.slice(-HISTORY_LIMIT).filter((m) => m.content.trim()).map((m) => ({ role: m.role, content: m.content }));
}

/** Files the agent changed in earlier turns, so it knows what it touched. */
function changedBefore(messages: CodeMessage[]): string[] {
  return [...new Set(messages.flatMap((m) => (m.steps ?? []).filter((x) => x.status === 'done' && (x.tool === 'edit_file' || x.tool === 'write_file')).map((x) => String(x.args.path ?? ''))).filter(Boolean))];
}

const SUB_PROMPT = 'You are a read-only code search helper. Use read_file, grep, glob, and list_files to answer the question about the project, then reply with a short, exact report: file paths with line numbers and the relevant facts. Do not guess; if you could not find it, say so. You cannot change anything.';

/** Starts a turn: the user's message, then the agent works until it answers. Resolves when the turn ends. */
export async function sendCode(sessionId: string, text: string, toolsSupported: boolean): Promise<void> {
  const s = getCodeSession(sessionId);
  if (!s || runs.has(sessionId) || !text.trim()) return;
  const turn = s.turn;
  const user: CodeMessage = { id: uid(), role: 'user', content: text.trim(), turn };
  const reply: CodeMessage = { id: uid(), role: 'assistant', content: '', steps: [], turn };
  const prior = s.messages;
  updateCodeSession(sessionId, { messages: [...s.messages, user, reply], turn: turn + 1, title: s.messages.length ? s.title : text.trim().slice(0, 48) });

  const run: Run = { ac: new AbortController(), approval: null };
  runs.set(sessionId, run);
  emit();

  const live = () => getCodeSession(sessionId)!;
  const patch = (p: Partial<CodeMessage> | ((m: CodeMessage) => Partial<CodeMessage>)) => updateCodeMessage(sessionId, reply.id, p);
  const options = { num_ctx: s.numCtx, temperature: 0.2 };
  const maxResult = toolResultLimit(0, s.numCtx);
  const approve = (req: ApprovalRequest) =>
    new Promise<Approval>((resolve) => {
      if (run.ac.signal.aborted) return resolve(false);
      const done = (a: Approval) => {
        run.ac.signal.removeEventListener('abort', cancel);
        if (req.tool === 'submit_plan') patch({ plan: { text: req.detail, status: a ? 'approved' : 'revise' } });
        resolve(a);
      };
      const cancel = () => {
        run.approval = null;
        emit();
        done(false);
      };
      run.ac.signal.addEventListener('abort', cancel, { once: true });
      if (req.tool === 'submit_plan') patch({ plan: { text: req.detail, status: 'waiting' } });
      run.approval = { req, resolve: done };
      emit();
    });

  const env = {
    root: s.root,
    session: sessionId,
    turn: () => turn,
    mode: () => live().mode,
    plan: () => live().plan,
    planApproved: () => updateCodeSession(sessionId, { plan: false }),
    setTodos: (todos: ReturnType<typeof live>['todos']) => updateCodeSession(sessionId, { todos }),
    subagent: async (prompt: string, signal: AbortSignal) => {
      const r = await runAgent({
        model: s.model,
        messages: [{ role: 'system', content: SUB_PROMPT }, { role: 'user', content: prompt }],
        tools: codeTools(env, { readOnly: true }),
        options,
        keepAlive: '30m',
        signal,
        maxSteps: 25,
        maxResult,
        approve,
      });
      return r.content.trim() || '(the helper found nothing to report)';
    },
  };

  let buffer = '';
  let thought = '';
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    flushTimer = undefined;
    patch({ content: buffer, thinking: thought || undefined });
  };
  const schedule = () => {
    if (!flushTimer) flushTimer = setTimeout(flush, 80);
  };

  try {
    const instructions = await loadInstructions(s.root);
    const system = codeSystemPrompt({ root: s.root, plan: live().plan, instructions: instructions.text, hasTools: toolsSupported, changed: changedBefore(prior) });
    // Plan mode can be switched on or off between turns, so the prompt is rebuilt each turn; the tools check it as they run.
    const result = await runAgent({
      model: s.model,
      messages: [{ role: 'system', content: system }, ...historyOf(prior), { role: 'user', content: user.content }],
      tools: toolsSupported ? codeTools(env) : [],
      options,
      keepAlive: '30m',
      signal: run.ac.signal,
      maxSteps: 60,
      maxResult,
      approve,
      onText: (p) => { buffer += p; schedule(); },
      onThinking: (p) => { thought += p; schedule(); },
      onStep: (step: Step) =>
        patch((m) => {
          const steps = m.steps ?? [];
          const i = steps.findIndex((x) => x.id === step.id);
          return { steps: i >= 0 ? steps.map((x, k) => (k === i ? step : x)) : [...steps, { ...step, at: buffer.length }] };
        }),
    });
    clearTimeout(flushTimer);
    patch({
      content: result.content || buffer,
      thinking: thought || undefined,
      stats: `${result.stats.tps.toFixed(1)} tok/s · ${result.stats.tokens} tokens · ${result.stats.seconds.toFixed(0)} s`,
      stopped: result.cutOff || result.truncated || undefined,
      error: result.cutOff ? 'The agent used up its steps for this turn. Say "continue" to go on.' : result.truncated ? 'The reply was cut at the model\'s length limit. Say "continue" to go on.' : undefined,
    });
  } catch (e) {
    clearTimeout(flushTimer);
    const aborted = run.ac.signal.aborted;
    patch({ content: buffer, thinking: thought || undefined, stopped: aborted || undefined, error: aborted ? undefined : String((e as Error).message ?? e) });
  } finally {
    runs.delete(sessionId);
    emit();
  }
}

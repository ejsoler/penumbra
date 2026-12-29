// The agent loop: ask the model, run the tools it calls, give it the results, repeat until it answers
// without calling a tool. Used by chats (with or without an agent) and by the orchestrator.
import * as api from '../api';
import { Declined, toolDefinition, type Approval, type ApprovalRequest, type GeneratedRef, type Tool } from './tools';

export interface Step {
  id: string;
  tool: string;
  label: string;
  summary: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error' | 'declined';
  result?: string;
  /** Pictures the tool returned (small JPEGs, base64). */
  images?: string[];
  /** What another agent did for this call (ask_agent), and its answer while it's being written. */
  steps?: Step[];
  text?: string;
  /** Length of the reply text when the step ran, so the timeline shows it in place. */
  at: number;
}

export interface RunStats {
  tokens: number;
  tps: number;
  ttft: number;
  promptTokens: number;
  seconds: number;
}

export interface RunOptions {
  model: string;
  messages: api.ChatMessage[];
  tools?: Tool[];
  options?: Record<string, number>;
  think?: boolean;
  keepAlive?: string;
  signal: AbortSignal;
  /** Tool-call rounds before the run is cut off. */
  maxSteps?: number;
  onText?: (piece: string) => void;
  onThinking?: (piece: string) => void;
  /** Called when a step starts and again when it finishes (same id). */
  onStep?: (step: Step) => void;
  approve?: (req: ApprovalRequest) => Promise<Approval>;
  /** An image tool made a picture for this reply. */
  onImage?: (img: GeneratedRef) => void;
  /** The model can see images, so pictures a tool returns go to it too. */
  vision?: boolean;
  /** Longest tool result to keep, in characters (see toolResultLimit). */
  maxResult?: number;
}

export interface RunResult {
  content: string;
  stats: RunStats;
  /** True if the run hit maxSteps before the model gave a final answer. */
  cutOff: boolean;
  /** True if the reply stopped at the length limit (Max Tokens) rather than finishing. */
  truncated: boolean;
}

/** Characters per token, roughly (the same estimate the chat uses elsewhere). */
const CHARS_PER_TOKEN = 3.2;

/**
 * The most characters one tool result may bring into the model's context. Automatic (0) is a third of the context;
 * a number the user set is kept below 70% of it, so a result can't push the system prompt and the chat out.
 */
export function toolResultLimit(setting: number, numCtx: number) {
  const chars = numCtx * CHARS_PER_TOKEN;
  const limit = setting > 0 ? Math.min(setting, chars * 0.7) : chars * 0.35;
  return Math.round(Math.max(4000, Math.min(limit, 1_000_000)));
}

/** Tool results go back into the model's context, so keep them bounded. */
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}\n\n[…truncated, ${s.length - max} more characters]` : s);

let stepSeq = 0;

export async function runAgent(o: RunOptions): Promise<RunResult> {
  const tools = o.tools ?? [];
  const defs = tools.map(toolDefinition);
  const history = [...o.messages];
  const start = performance.now();
  const stats: RunStats = { tokens: 0, tps: 0, ttft: 0, promptTokens: 0, seconds: 0 };
  let evalSeconds = 0;
  let content = '';
  const maxSteps = o.maxSteps ?? 12;

  for (let round = 0; ; round++) {
    let doneReason = '';
    let text = '';
    let thinking = '';
    const calls: api.ToolCall[] = [];
    const stream = api.chat(
      {
        model: o.model,
        messages: history,
        options: o.options,
        keep_alive: o.keepAlive,
        ...(o.think !== undefined ? { think: o.think } : {}),
        // On the last allowed round, take tools away so the model has to answer.
        ...(defs.length && round < maxSteps ? { tools: defs } : {}),
      },
      o.signal,
    );
    for await (const chunk of stream) {
      const piece = chunk.message?.content ?? '';
      const thought = chunk.message?.thinking ?? '';
      if ((piece || thought) && !stats.ttft) stats.ttft = (performance.now() - start) / 1000;
      if (piece) {
        // Separate text written before and after tool calls.
        if (!text && content && !content.endsWith('\n\n')) {
          content += '\n\n';
          o.onText?.('\n\n');
        }
        text += piece;
        content += piece;
        o.onText?.(piece);
      }
      if (thought) {
        thinking += thought;
        o.onThinking?.(thought);
      }
      if (chunk.message?.tool_calls?.length) calls.push(...chunk.message.tool_calls);
      if (chunk.done) {
        doneReason = chunk.done_reason ?? '';
        stats.tokens += chunk.eval_count ?? 0;
        evalSeconds += (chunk.eval_duration ?? 0) / 1e9;
        stats.promptTokens = (chunk.prompt_eval_count ?? 0) + (chunk.eval_count ?? 0);
      }
    }
    history.push({ role: 'assistant', content: text, ...(thinking ? { thinking } : {}), ...(calls.length ? { tool_calls: calls } : {}) });

    if (!calls.length || round >= maxSteps) {
      stats.tps = evalSeconds ? stats.tokens / evalSeconds : 0;
      stats.seconds = (performance.now() - start) / 1000;
      return { content, stats, cutOff: calls.length > 0, truncated: !calls.length && doneReason === 'length' };
    }

    const seen: { tool: string; images: string[] }[] = [];
    for (const call of calls) {
      const tool = tools.find((t) => t.name === call.function.name);
      const args = (call.function.arguments ?? {}) as Record<string, unknown>;
      const step: Step = {
        id: `s${++stepSeq}`,
        tool: call.function.name,
        label: tool?.label ?? call.function.name,
        summary: tool?.summary?.(args) ?? '',
        args,
        status: 'running',
        at: content.length,
      };
      o.onStep?.(step);
      let extra: Pick<Step, 'steps' | 'text'> = {};
      const progress = (patch: typeof extra) => {
        extra = { ...extra, ...patch };
        o.onStep?.({ ...step, ...extra });
      };
      let result: string;
      let images: string[] = [];
      let status: Step['status'] = 'done';
      if (!tool) {
        result = `Error: there is no tool named "${call.function.name}". Available tools: ${tools.map((t) => t.name).join(', ')}`;
        status = 'error';
      } else {
        try {
          const request = [...o.messages].reverse().find((m) => m.role === 'user')?.content;
          const r = await tool.run(args, { signal: o.signal, approve: o.approve ?? (async () => false), request, progress, onImage: o.onImage });
          result = typeof r === 'string' ? r : r.text;
          images = typeof r === 'string' ? [] : r.images ?? [];
        } catch (e) {
          if (o.signal.aborted) {
            // Or the step would look busy forever.
            o.onStep?.({ ...step, ...extra, text: undefined, status: 'error', result: 'Stopped' });
            throw e;
          }
          if (e instanceof Declined) {
            result = e.message;
            status = 'declined';
          } else {
          result = `Error: ${(e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`;
          status = 'error';
          }
        }
      }
      if (images.length) {
        // A model that can see gets the pictures in the next message; one that can't is told they exist.
        if (o.vision) seen.push({ tool: call.function.name, images });
        else result += `${result ? '\n' : ''}(The tool also returned ${images.length === 1 ? 'a picture' : `${images.length} pictures`}, which this model can't see. The user can see ${images.length === 1 ? 'it' : 'them'} in the chat.)`;
      }
      result = clip(result, o.maxResult ?? toolResultLimit(0, o.options?.num_ctx ?? 8192));
      o.onStep?.({ ...step, ...extra, text: undefined, status, result, ...(images.length ? { images } : {}) });
      history.push({ role: 'tool', content: result, tool_name: call.function.name });
    }
    // After every tool result of this round (they have to stay together), show the model what the tools returned.
    if (seen.length) history.push({ role: 'user', content: `Picture${seen.flatMap((s) => s.images).length === 1 ? '' : 's'} returned by ${[...new Set(seen.map((s) => s.tool))].join(', ')}:`, images: seen.flatMap((s) => s.images) });
  }
}

// Agents that ask other agents: the ask_agent tool runs another agent (its own model, persona, skills,
// and tools) on one task and gives back its answer. A helper can ask others too, up to a few levels deep,
// but never one that is already waiting for an answer, so they can't go around in circles.
import type { ChatNet } from '../widgets/network';
import { getAgents, type Agent } from './agents';
import { runAgent, toolResultLimit, type Step } from './engine';
import { replySetup } from './setup';
import { Declined, type Tool } from './tools';

/** How many agents can be waiting on one another, counting the one in the chat. */
const MAX_DEPTH = 3;
/** Questions one reply may send to other agents, at every level together. */
export const MAX_ASKS = 10;
/** Chats keep a helper's steps too, so their results are shortened. */
const KEPT_RESULT = 2000;

/** What a helper needs from the chat it works for. */
export interface TeamEnv {
  /** The agents waiting for an answer now, outermost first (none for a chat without an agent). */
  chain: string[];
  capabilities: Record<string, string[] | undefined>;
  /** For agents without a model of their own. */
  fallbackModel: string;
  /** The model that is asking, to notice when a question would leave this computer. */
  askingModel: string;
  isCloud: (model: string) => boolean;
  options: (temperature: number | undefined, bigContext: boolean) => Record<string, number>;
  /** The Tool results setting (0 is automatic). */
  toolResult: number;
  think: boolean;
  keepAlive?: string;
  folder?: string;
  net?: ChatNet;
  /** Shared by every level. */
  asks: { left: number };
  /** The user's own message, passed on so a helper knows what it's all for. */
  request?: string;
}

/** The agents this one may ask: the chosen ones, or all, without those already waiting for an answer. */
export function teammates(env: TeamEnv, only?: string[]): Agent[] {
  if (env.chain.length >= MAX_DEPTH) return [];
  return getAgents().filter((a) => !env.chain.includes(a.id) && (a.model || env.fallbackModel) && (!only?.length || only.includes(a.id)));
}

export function teamPrompt(list: Agent[]): string {
  return `# Other agents
You can hand part of the work to these agents with ask_agent. Each has its own purpose, skills, and tools. Ask one when the user wants it, or when a part of the request fits its purpose clearly better than yours. Do everything else yourself.
An agent sees only what you write to it, not this conversation, so include every fact it needs. Pass on what the user asked for without adding requirements of your own (length, format, style): the agent knows how to do its job. Ask each agent once per task. Use its answer in your own reply; the user reads yours.

${list.map((a) => `- ${a.name}: ${a.description.trim() || a.instructions.trim().slice(0, 160) || '(no purpose written)'}`).join('\n')}`;
}

export function teamTools(list: Agent[], env: TeamEnv): Tool[] {
  if (!list.length) return [];
  const names = list.map((a) => a.name);
  return [
    {
      name: 'ask_agent',
      label: 'Ask agent',
      description: 'Give one task to another agent and get its answer. It sees only the task you write, so include all the facts it needs, and no requirements the user did not ask for.',
      parameters: {
        type: 'object',
        properties: {
          agent: { type: 'string', enum: names, description: "The agent's name" },
          task: { type: 'string', description: 'What it should do, complete on its own: the goal, and the facts and text it needs' },
        },
        required: ['agent', 'task'],
      },
      summary: (a) => String(a.agent ?? ''),
      run: async (a, ctx) => {
        const wanted = String(a.agent ?? '').trim().toLowerCase();
        const agent = list.find((x) => x.name.trim().toLowerCase() === wanted);
        if (!agent) throw new Error(`No agent named "${a.agent}". You can ask: ${names.join(', ')}`);
        const task = String(a.task ?? '').trim();
        if (!task) throw new Error('Write the task for the agent');
        if (env.asks.left <= 0) throw new Error(`Other agents were already asked ${MAX_ASKS} times for this reply. Finish with what you have.`);
        env.asks.left--;

        const model = agent.model || env.fallbackModel;
        if (env.isCloud(model) && !env.isCloud(env.askingModel)) {
          const ok = await ctx.approve({
            tool: 'ask_agent',
            title: `Send this to ${agent.name}?`,
            detail: task.length > 600 ? `${task.slice(0, 600)}…` : task,
            note: `${agent.name} uses ${model}, a cloud model, so this and your message leave this computer.`,
            confirm: 'Send',
            forRun: 'Allow for this run',
          });
          if (!ok) throw new Declined(`The user didn't allow sending this to ${agent.name}. Don't ask it again; do it yourself or tell the user.`);
        }

        const caps = env.capabilities[model] ?? [];
        const request = env.request ?? ctx.request;
        const { system, tools } = replySetup({
          agent, systemPrompt: '', interactive: false, toolsSupported: caps.includes('tools'), folder: env.folder, net: env.net,
          team: { ...env, chain: [...env.chain, agent.id], askingModel: model, request },
        });
        const options = env.options(agent.temperature, tools.length > 0);
        const context = request ? `## What the user asked, for context\n${request.length > 4000 ? `${request.slice(0, 4000)}…` : request}\n\n` : '';
        let steps: Step[] = [];
        let text = '';
        const show = () => ctx.progress?.({ steps, text });
        const r = await runAgent({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: `${context}## Your task\n${task}\n\nDo only this task, the way your own instructions and skills say. Reply with the finished result only, without comments about how you did it: another agent will use your answer.` },
          ],
          tools,
          options,
          maxResult: toolResultLimit(env.toolResult, options.num_ctx),
          keepAlive: env.keepAlive,
          ...(caps.includes('thinking') ? { think: env.think } : {}),
          vision: caps.includes('vision'),
          signal: ctx.signal,
          // The user should know which agent wants to do something.
          approve: (req) => ctx.approve({ ...req, note: [`${agent.name} is asking.`, req.note].filter(Boolean).join(' ') }),
          onImage: ctx.onImage,
          onText: (piece) => {
            text += piece;
            show();
          },
          onStep: (s) => {
            const kept: Step = { ...s, images: undefined, ...(s.result && s.result.length > KEPT_RESULT ? { result: `${s.result.slice(0, KEPT_RESULT)}…` } : {}) };
            steps = steps.some((x) => x.id === s.id) ? steps.map((x) => (x.id === s.id ? kept : x)) : [...steps, kept];
            show();
          },
        });
        ctx.progress?.({ steps, text: undefined });
        const answer = r.content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '').trim();
        if (!answer) throw new Error(`${agent.name} didn't write an answer. Do the task yourself, or ask again more simply.`);
        return answer + (r.cutOff || r.truncated ? `\n\n(${agent.name} stopped before finishing, so this may be incomplete.)` : '');
      },
    },
  ];
}

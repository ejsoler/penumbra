// What the model gets for a reply: the system prompt and tools, built from the chat and its agent.
import type { ChatNet } from '../widgets/network';
import { WIDGET_PROMPT } from '../widgets/prompt';
import type { Agent } from './agents';
import { builtinTools, toolsPrompt, type ToolGroup } from './builtins';
import { enabledSkills, skillsPrompt, skillTools } from './skills';
import { teammates, teamPrompt, teamTools, type TeamEnv } from './team';
import type { Tool } from './tools';
import { projectContext, projectSourceTool, type Project } from '../projects';
import { memoryPrompt, memoryTools } from '../memory';

/** Chats without an agent: skills, and images once an image model is installed. */
export const DEFAULT_CHAT_TOOLS: ToolGroup[] = ['skills', 'images'];

/** Who the agent is. The persona changes its manner, never its knowledge or abilities. */
export function agentPrompt(agent: Agent): string {
  const lines = [`You are ${agent.name}.`];
  if (agent.description.trim()) lines.push(`Your purpose: ${agent.description.trim()}`);
  if (agent.persona?.trim()) {
    lines.push(
      `Your persona: ${agent.persona.trim()}`,
      'Let this persona shape how you communicate, reason through problems, and approach your role, and keep it for the whole conversation. It never limits what you know or can do: use your full general knowledge and all of your abilities, and stay accurate.',
    );
  }
  if (agent.instructions.trim()) lines.push('', agent.instructions.trim());
  return lines.join('\n');
}

export function replySetup({ agent, systemPrompt, interactive, toolsSupported, chatTools, folder, net, project, numCtx, memoryConvId, team }: {
  agent?: Agent;
  systemPrompt: string;
  interactive: boolean;
  /** The model supports tool calling (Ollama's "tools" capability). */
  toolsSupported: boolean;
  /** The chat's own tools, used when there is no agent. */
  chatTools?: ToolGroup[];
  folder?: string;
  net?: ChatNet;
  /** The chat's project: its instructions and sources go first. */
  project?: Project;
  /** The context size, which decides how much of the project's sources fit. */
  numCtx?: number;
  /** The chat whose memory notes (and memory tools) this reply gets. Missing means no memory. */
  memoryConvId?: string;
  /** What other agents need to help with this reply. Missing means they can't be asked. */
  team?: TeamEnv;
}): { system: string; tools: Tool[] } {
  const parts: string[] = [];
  const tools: Tool[] = [];
  if (project) {
    const ctx = projectContext(project, numCtx ?? 8192, toolsSupported);
    parts.push(ctx.prompt);
    if (toolsSupported && ctx.shortened.length) tools.push(projectSourceTool(project));
  }
  if (memoryConvId) {
    const notes = memoryPrompt(memoryConvId, numCtx ?? 8192);
    if (notes) parts.push(notes);
    if (toolsSupported) tools.push(...memoryTools(memoryConvId));
  }
  if (agent) parts.push(agentPrompt(agent));
  if (systemPrompt.trim()) parts.push(systemPrompt.trim());
  if (toolsSupported) {
    const groups = agent ? agent.tools : chatTools ?? DEFAULT_CHAT_TOOLS;
    const env = { folder, net };
    tools.push(...builtinTools(groups, env));
    const prompt = toolsPrompt(groups, env);
    if (prompt) parts.push(prompt);
    if (groups.includes('skills')) {
      const list = enabledSkills(agent?.skills.length ? agent.skills : undefined);
      if (list.length) {
        const chosen = !!agent?.skills.length;
        parts.push(skillsPrompt(list, chosen));
        tools.push(...skillTools(list, chosen));
      }
    }
    if (team && groups.includes('agents')) {
      const list = teammates(team, agent?.team);
      if (list.length) {
        parts.push(teamPrompt(list));
        tools.push(...teamTools(list, team));
      }
    }
  }
  // Last, because it's long: the skills and tools rules above stay easy for the model to follow.
  if (interactive) parts.push(WIDGET_PROMPT);
  return { system: parts.join('\n\n'), tools };
}

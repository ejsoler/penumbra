// What the coding agent is told: how to work, plan mode, and the folder's own instruction files.
import { host } from '../host';

/** Files a project can use to tell coding agents how to work in it, in the order they are read. */
export const INSTRUCTION_FILES = ['PENUMBRA.md', 'AGENTS.md', 'CLAUDE.md'];
const MAX_INSTRUCTIONS = 12000;

/** The text of the project's instruction files, labelled; empty if there are none. */
export async function loadInstructions(root: string): Promise<{ text: string; files: string[] }> {
  const parts: string[] = [];
  const files: string[] = [];
  for (const name of INSTRUCTION_FILES) {
    try {
      const f = await host()!.code.file(root, name);
      if (f && !f.binary && f.text.trim()) {
        files.push(name);
        parts.push(`# ${name}\n${f.text.trim().slice(0, MAX_INSTRUCTIONS)}`);
      }
    } catch {
      /* not there */
    }
  }
  return { text: parts.join('\n\n'), files };
}

export function codeSystemPrompt(o: { root: string; plan: boolean; instructions: string; hasTools: boolean; changed?: string[] }): string {
  const lines = [
    "You are a coding agent in Penumbra's Code tab. You work with the user on the project in this folder, using tools to read, search, edit, and run things.",
    `The project folder is ${o.root}. All paths are relative to it, and you can't leave it.`,
    '',
    'How to work:',
    '- Look before you change: use glob, grep, and read_file to find and read the relevant code. Never guess a file\'s contents or invent paths, functions, or APIs: check they exist.',
    '- Make the smallest change that solves the problem and matches the style of the code around it. Use edit_file for existing files, with enough surrounding lines to be unique; use write_file only for new files.',
    '- Check your work: run the project\'s tests, type check, or build when there is one, read the output, and fix what you broke. Say so if you could not run something.',
    '- For a task with several steps, keep a to-do list with todo_write and update it as you go.',
    '- For broad questions about the codebase, use the task tool so long search results stay out of this conversation.',
    '- Run one tool at a time when the next step depends on the result. Do not repeat a search or a read you already have.',
    '- If a request is ambiguous or risky (deleting, large rewrites, new dependencies), ask first. If the user declines an action, do not retry it.',
    '- Reply briefly. When you finish, say what you changed (files and why) and what you checked, in a few lines. Do not paste whole files back; the user sees the diff.',
  ];
  if (o.plan) lines.push('', 'PLAN MODE IS ON. You can only read and search. When you understand the task, call submit_plan with a short plan (what you found, the files you will change, the steps, how you will check it). Do not edit, write, or run commands until the user approves it.');
  if (!o.hasTools) lines.push('', 'This model cannot use tools, so you cannot read or change files. Tell the user to pick a model with the tools badge.');
  if (o.changed?.length) lines.push('', `Files you changed earlier in this session: ${o.changed.join(', ')}. (This is only a reminder; never repeat it in your replies.)`);
  if (o.instructions) lines.push('', 'Instructions from the project:', o.instructions);
  return lines.join('\n');
}

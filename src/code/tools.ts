// The Code tab's tools: read, search, edit, write, run commands, keep a to-do list, propose a plan, and hand a
// search to a sub-agent. How much asks first depends on the session's mode (see src/code/session.ts):
//   ask:  every edit and every command asks.   safe: edits run (they can be undone), risky commands and secrets ask.
//   full: nothing asks.                        plan: only reading works until the user approves a plan.
import { host } from '../host';
import { uid } from '../store';
import { isDangerous } from '../terminalSafety';
import { Declined, type Tool, type ToolArgs, type ToolContext } from '../agents/tools';
import { diffText } from './diff';
import type { CodeMode, Todo } from './session';

export interface CodeEnv {
  root: string;
  session: string;
  turn: () => number;
  mode: () => CodeMode;
  plan: () => boolean;
  /** The user approved the plan: edits are allowed from now on. */
  planApproved: () => void;
  setTodos: (t: Todo[]) => void;
  /** Runs a read-only sub-agent on a question and returns its answer. */
  subagent: (prompt: string, signal: AbortSignal) => Promise<string>;
}

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const clipText = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s);

/** Files that hold secrets or the repository itself: they ask even in "ask only for risky" mode. */
export const sensitivePath = (rel: string) =>
  /(^|\/)(\.env(\..*)?|\.git(\/|$)|\.ssh\/|\.aws\/|\.npmrc|\.netrc|id_(rsa|ed25519|ecdsa)(\.pub)?|credentials(\.json)?|.*\.(pem|key|p12|pfx|keystore))$/i.test(rel) && !/\.env\.(example|sample|template)$/i.test(rel);

const PLAN_BLOCK = 'Plan mode is on: you can only read and search until the user approves a plan. Explore, then call submit_plan with your plan.';

/** Asks about a write unless the mode lets it through. Throws Declined when the user says no. */
async function allowWrite(env: CodeEnv, ctx: ToolContext, rel: string, preview: () => Promise<string> | string, title: string) {
  if (env.plan()) throw new Declined(PLAN_BLOCK);
  const mode = env.mode();
  const secret = sensitivePath(rel);
  if (mode === 'full' || (mode === 'safe' && !secret)) return;
  const ok = await ctx.approve({
    tool: 'code_write',
    title: secret ? `${title} It is a sensitive file` : title,
    detail: await preview(),
    note: secret ? `${rel} may hold secrets or repository data. In ${env.root}` : `${rel}. Changes can be undone from the Changes panel. In ${env.root}`,
    confirm: 'Allow',
  });
  if (!ok) throw new Declined('The user declined this change. Do not retry it; continue another way or ask the user what they want.');
}

export function codeTools(env: CodeEnv, opts: { readOnly?: boolean } = {}): Tool[] {
  const h = () => host()!.code;
  const wrap = async <T>(f: () => Promise<T>): Promise<T> => {
    try {
      return await f();
    } catch (e) {
      if (e instanceof Declined) throw e;
      throw new Error(errText(e));
    }
  };
  const readTools: Tool[] = [
    {
      name: 'read_file',
      label: 'Read',
      description: 'Read a file with line numbers. Long files are read in parts: use offset (first line) and limit (number of lines). Read a file before you edit it.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'File path relative to the project folder' }, offset: { type: 'number', description: 'First line to read (default 1)' }, limit: { type: 'number', description: 'Lines to read (default 2000)' } }, required: ['path'] },
      summary: (a) => `${str(a.path)}${a.offset ? `:${a.offset}` : ''}`,
      run: (a) => wrap(() => h().read(env.root, str(a.path), Number(a.offset) || 1, Number(a.limit) || 2000)),
    },
    {
      name: 'grep',
      label: 'Search',
      description: 'Search file contents with a regular expression. Returns file:line: text. Use glob to limit the files (for example "*.ts") and path to limit the folder. Skips node_modules, .git, and build folders.',
      parameters: { type: 'object', properties: { pattern: { type: 'string', description: 'Regular expression (JavaScript syntax)' }, glob: { type: 'string', description: 'Only files matching this, like "*.py" or "src/**/*.tsx"' }, path: { type: 'string', description: 'Folder or file to search (default: the whole project)' }, ignore_case: { type: 'boolean' }, context: { type: 'number', description: 'Lines around each match (0 to 5)' } }, required: ['pattern'] },
      summary: (a) => `${str(a.pattern)}${a.glob ? `  in ${str(a.glob)}` : ''}`,
      run: (a) => wrap(() => h().grep(env.root, str(a.pattern), { glob: str(a.glob) || undefined, path: str(a.path) || undefined, ignoreCase: !!a.ignore_case, context: Number(a.context) || 0 })),
    },
    {
      name: 'glob',
      label: 'Find files',
      description: 'Find files by name with a pattern like "**/*.test.ts", "src/**/*.css", or "package.json". Returns paths. Skips node_modules, .git, and build folders.',
      parameters: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string', description: 'Folder to look in (default: the whole project)' } }, required: ['pattern'] },
      summary: (a) => str(a.pattern),
      run: (a) => wrap(async () => {
        const files = await h().glob(env.root, str(a.pattern), str(a.path) || '.');
        return files.length ? files.join('\n') + (files.length >= 500 ? '\n… (cut at 500 files; use a narrower pattern)' : '') : 'No files match.';
      }),
    },
    {
      name: 'list_files',
      label: 'List',
      description: 'List a folder (two levels deep by default) to see how the project is laid out.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'Folder, relative to the project (default: the project folder)' }, depth: { type: 'number', description: '1 to 5' } } },
      summary: (a) => str(a.path) || '.',
      run: (a) => wrap(() => host()!.tools.list(env.root, str(a.path) || '.', Number(a.depth) || 2)),
    },
  ];
  if (opts.readOnly) return readTools;

  const todoTool: Tool = {
    name: 'todo_write',
    label: 'To-do list',
    description: 'Keep a short to-do list for a task with several steps. Send the whole list every time: each item has text and status (pending, doing, or done). Only one item should be "doing". Update it as you finish steps.',
    parameters: { type: 'object', properties: { todos: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, status: { type: 'string', enum: ['pending', 'doing', 'done'] } }, required: ['text', 'status'] } } }, required: ['todos'] },
    summary: (a) => `${Array.isArray(a.todos) ? a.todos.length : 0} items`,
    run: async (a) => {
      const list = (Array.isArray(a.todos) ? a.todos : []).slice(0, 30).map((t: ToolArgs) => ({ text: str(t.text).slice(0, 200), status: (['pending', 'doing', 'done'].includes(str(t.status)) ? str(t.status) : 'pending') as Todo['status'] })).filter((t) => t.text);
      env.setTodos(list);
      return `To-do list saved (${list.filter((t) => t.status === 'done').length} of ${list.length} done).`;
    },
  };

  const edit: Tool = {
    name: 'edit_file',
    label: 'Edit',
    description: 'Change a file by replacing exact text. old_string must match the file exactly (spaces and indentation included) and be unique in it: include a few lines around the change. Set replace_all to change every occurrence (for renaming). Prefer this to write_file for existing files. Read the file first.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, old_string: { type: 'string', description: 'The exact text to replace' }, new_string: { type: 'string', description: 'The text to put there' }, replace_all: { type: 'boolean' } }, required: ['path', 'old_string', 'new_string'] },
    summary: (a) => str(a.path),
    run: async (a, ctx) => {
      const rel = str(a.path);
      await allowWrite(env, ctx, rel, () => diffText(str(a.old_string), str(a.new_string), 60), 'Edit this file?');
      const r = await wrap(() => h().edit(env.root, rel, str(a.old_string), str(a.new_string), !!a.replace_all, env.session, env.turn()));
      return `Edited ${r.path} at line ${r.line} (${r.replacements} replacement${r.replacements === 1 ? '' : 's'}).\n${clipText(diffText(str(a.old_string), str(a.new_string), 30))}`;
    },
  };

  const write: Tool = {
    name: 'write_file',
    label: 'Write',
    description: 'Create a file, or replace one completely. For changes to an existing file use edit_file instead. Creates folders as needed.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string', description: 'The whole file' } }, required: ['path', 'content'] },
    summary: (a) => str(a.path),
    run: async (a, ctx) => {
      const rel = str(a.path);
      const content = str(a.content);
      await allowWrite(env, ctx, rel, async () => {
        const before = await host()!.code.file(env.root, rel).catch(() => null);
        return before && !before.binary ? diffText(before.text, content, 60) : `New file, ${content.split('\n').length} lines:\n${clipText(content, 1500)}`;
      }, 'Write this file?');
      const r = await wrap(() => h().write(env.root, rel, content, env.session, env.turn()));
      return `${r.created ? 'Created' : 'Replaced'} ${r.path} (${r.bytes} bytes).`;
    },
  };

  const run: Tool = {
    name: 'run_command',
    label: 'Run command',
    description: "Run a shell command in the project folder and return its output: run tests, build, install, use git. Don't use it to read or search files (use read_file, grep, glob), or to edit them (use edit_file). Run one command at a time.",
    parameters: { type: 'object', properties: { command: { type: 'string' }, timeout_seconds: { type: 'number', description: 'Stop after this many seconds (default 120, max 600)' } }, required: ['command'] },
    summary: (a) => str(a.command),
    run: async (a, ctx) => {
      if (env.plan()) throw new Declined(PLAN_BLOCK);
      const command = str(a.command).trim();
      if (!command) return 'Error: empty command.';
      const mode = env.mode();
      const risky = isDangerous(command);
      if (!(mode === 'full' || (mode === 'safe' && !risky))) {
        const ok = await ctx.approve({
          tool: 'run_command',
          title: mode === 'safe' ? 'Run this command? It looks risky' : 'Run this command?',
          detail: command,
          note: mode === 'safe' ? `It could delete or change files, install something, or reach outside ${env.root}. In ${env.root}` : `In ${env.root}`,
          confirm: 'Run',
        });
        if (!ok) throw new Declined('The user declined to run this command. Do not run it again; continue another way or ask the user.');
      }
      const id = uid();
      const stop = () => host()!.tools.kill(id);
      ctx.signal.addEventListener('abort', stop, { once: true });
      try {
        const r = await host()!.tools.run(env.root, command, id, Number(a.timeout_seconds) || 120);
        return `Exit code: ${r.code ?? r.signal ?? 'unknown'}\n${r.output || '(no output)'}`;
      } finally {
        ctx.signal.removeEventListener('abort', stop);
      }
    },
  };

  const plan: Tool = {
    name: 'submit_plan',
    label: 'Plan',
    description: 'Show the user your plan for the change and wait for approval before you edit anything. Use it when plan mode is on. The plan lists the files you will change and the steps, briefly.',
    parameters: { type: 'object', properties: { plan: { type: 'string', description: 'The plan in markdown: what you found, what you will change, and how you will check it' } }, required: ['plan'] },
    summary: () => 'waiting for approval',
    run: async (a, ctx) => {
      if (!env.plan()) return 'Plan mode is off, so you can edit now. Continue with the work.';
      const ok = await ctx.approve({ tool: 'submit_plan', title: 'Approve this plan?', detail: str(a.plan), note: 'After you approve, the agent can edit files and run commands in the current approval mode.', confirm: 'Approve and start' });
      if (!ok) throw new Declined('The user did not approve the plan. Ask them what to change, revise the plan, and call submit_plan again. Do not edit anything yet.');
      env.planApproved();
      return 'The user approved the plan. Plan mode is off. Carry out the plan now.';
    },
  };

  const task: Tool = {
    name: 'task',
    label: 'Sub-agent',
    description: 'Hand a search or a question about the code to a helper that can only read, so the long results stay out of this conversation. Describe exactly what to find and what to report back (file paths and line numbers). Use it for broad questions like "where is X handled" or "how does Y work"; do small lookups yourself.',
    parameters: { type: 'object', properties: { prompt: { type: 'string', description: 'What to find out and what to report' } }, required: ['prompt'] },
    summary: (a) => str(a.prompt).slice(0, 100),
    run: async (a, ctx) => env.subagent(str(a.prompt), ctx.signal),
  };

  return [...readTools, todoTool, edit, write, run, plan, task];
}

// Terminal approval mode. By default every command the model wants to run asks first. With "Only
// ask for dangerous commands", commands that look harmless run on their own and the rest still ask.
// "Full access" never asks. The check is a deny list plus a few structural rules (paths that leave the folder, pipes into a
// shell, redirects out of the folder), so it is a convenience, not a sandbox: it can miss things.
import { useSyncExternalStore } from 'react';

export type TerminalApproval = 'ask' | 'safe' | 'full';

const KEY = 'ollama-gui.terminalApproval';
let mode: TerminalApproval = (() => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'safe' || v === 'full' ? v : 'ask';
  } catch {
    return 'ask';
  }
})();
const listeners = new Set<() => void>();

export const getTerminalApproval = () => mode;
export function setTerminalApproval(next: TerminalApproval) {
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}
export const useTerminalApproval = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mode,
  );

/** Programs that delete, overwrite, install, change permissions or the system, or reach other machines. */
const DANGEROUS_PROGRAMS = new Set([
  'rm', 'rmdir', 'unlink', 'shred', 'trash', 'mv', 'dd', 'mkfs', 'fdisk', 'diskutil', 'format', 'del', 'erase', 'rd', 'rmdir',
  'sudo', 'su', 'doas', 'chmod', 'chown', 'chgrp', 'chattr', 'xattr', 'ln',
  'kill', 'killall', 'pkill', 'shutdown', 'reboot', 'halt', 'poweroff', 'launchctl', 'systemctl', 'service', 'crontab',
  'brew', 'apt', 'apt-get', 'dnf', 'yum', 'pacman', 'snap', 'port', 'choco', 'winget', 'scoop',
  'curl', 'wget', 'scp', 'sftp', 'ssh', 'rsync', 'nc', 'ncat', 'netcat', 'ftp', 'telnet',
  'eval', 'exec', 'source', 'osascript', 'open', 'defaults', 'security', 'passwd', 'mount', 'umount', 'tee',
  'powershell', 'pwsh', 'reg', 'regedit', 'schtasks', 'taskkill', 'sc', 'netsh',
]);

/** Program + subcommand pairs that publish, install globally, rewrite history, or remove things. */
const DANGEROUS_SUBCOMMANDS: Record<string, RegExp> = {
  git: /^(push|reset|clean|checkout|restore|rebase|filter-branch|update-ref|gc|prune|remote|config|stash|branch|tag|switch|revert|merge|pull|clone|submodule|worktree)$/,
  npm: /^(publish|unpublish|login|adduser|owner|access|deprecate|uninstall|remove|rm|un|link|install|i|add|update|exec|x|run-script)$/,
  npx: /.*/, pnpm: /^(publish|install|i|add|remove|rm|uninstall|update|dlx|exec)$/, yarn: /^(publish|install|add|remove|dlx|global|exec)$/,
  pip: /^(install|uninstall)$/, pip3: /^(install|uninstall)$/, pipx: /.*/, uv: /^(pip|add|remove|tool|run|sync)$/, poetry: /^(add|remove|publish|install)$/,
  cargo: /^(publish|install|uninstall|yank|login|add|remove)$/, gem: /^(install|uninstall|push)$/, go: /^(install|get|clean)$/,
  docker: /.*/, podman: /.*/, kubectl: /.*/, gh: /.*/, aws: /.*/, gcloud: /.*/, az: /.*/, terraform: /^(apply|destroy|import|state)$/,
  find: /^$/, // find is only flagged below when it has -delete or -exec
  sed: /^$/,
};

const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'cmd', 'cmd.exe', 'python', 'python3', 'node', 'perl', 'ruby', 'php', 'deno', 'bun']);

/** True when the command could delete, overwrite, install, publish, or reach outside its folder. */
export function isDangerous(command: string): boolean {
  const cmd = command.trim();
  if (!cmd) return true;
  // Command substitution, backticks, and process substitution hide what actually runs.
  if (/\$\(|`|<\(|>\(/.test(cmd)) return true;
  // Output redirection: only ">/dev/null" and "2>&1" style are harmless.
  const noRedir = cmd.replace(/\d*>\s*\/dev\/null/g, '').replace(/\d*>&\d/g, '');
  if (/>/.test(noRedir)) return true;
  // Paths that leave the folder: absolute paths, home, parent folders, Windows drives, environment variables.
  if (/(^|[\s='"])(~|\.\.(?=[\/\\\s;&|]|$)|\/(?!dev\/null)|[a-zA-Z]:[\\/]|%[A-Za-z_]+%|\$[A-Za-z_{])/.test(cmd.replace(/https?:\/\/\S+/g, ''))) return true;
  // Split into simple commands on ; && || | & and newlines, and check each.
  const parts = cmd.split(/&&|\|\||[;|&\n]/).map((p) => p.trim()).filter(Boolean);
  const pipesToShell = /\|\s*(sudo\s+)?(ba|z|da|k)?sh\b/.test(cmd);
  if (pipesToShell) return true;
  for (const part of parts) {
    const words = part.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    let i = 0;
    // Skip leading VAR=value assignments and "env"/"command"/"time"/"nohup".
    while (i < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || ['env', 'command', 'time', 'nohup', 'nice'].includes(words[i]))) i++;
    const prog = (words[i] ?? '').replace(/^["']|["']$/g, '').toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
    if (!prog) return true;
    if (prog.includes('/') || prog.includes('\\')) return true; // ./script.sh or a full path
    if (DANGEROUS_PROGRAMS.has(prog)) return true;
    const sub = (words.slice(i + 1).find((w) => !w.startsWith('-')) ?? '').replace(/^["']|["']$/g, '');
    const pattern = DANGEROUS_SUBCOMMANDS[prog];
    if (pattern && prog !== 'find' && prog !== 'sed' && pattern.test(sub)) return true;
    const rest = words.slice(i + 1).join(' ');
    if (prog === 'find' && /(^|\s)(-delete|-exec|-execdir|-ok|-fprint|-fls)\b/.test(rest)) return true;
    if (prog === 'sed' && /(^|\s)(-i|--in-place)/.test(rest)) return true;
    if (prog === 'awk' && /system\s*\(|>/.test(rest)) return true;
    if (SHELLS.has(prog) && /(^|\s)(-c|-e|-m|--eval|-)\b/.test(rest)) return true; // runs code given inline
    if ((prog === 'npm' || prog === 'yarn' || prog === 'pnpm') && /(^|\s)(-g|--global)\b/.test(rest)) return true;
  }
  return false;
}

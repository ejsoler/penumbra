// A line diff for the Code tab's changes panel: what a session changed in a file, as hunks with context.
export type DiffLine = { kind: 'ctx' | 'add' | 'del'; text: string; a?: number; b?: number };
export interface Hunk { lines: DiffLine[] }

/** The edit script between two line lists (longest common subsequence, after trimming what's equal at both ends). */
function script(a: string[], b: string[]): { kind: 'ctx' | 'add' | 'del'; text: string }[] {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out: { kind: 'ctx' | 'add' | 'del'; text: string }[] = a.slice(0, s).map((text) => ({ kind: 'ctx', text }));
  const x = a.slice(s, ea);
  const y = b.slice(s, eb);
  if (x.length * y.length > 4_000_000) {
    // Too big for the table: show the middle as removed and added.
    x.forEach((text) => out.push({ kind: 'del', text }));
    y.forEach((text) => out.push({ kind: 'add', text }));
  } else {
    const w = y.length + 1;
    const t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { out.push({ kind: 'ctx', text: x[i] }); i++; j++; }
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) out.push({ kind: 'del', text: x[i++] });
      else out.push({ kind: 'add', text: y[j++] });
    }
    while (i < x.length) out.push({ kind: 'del', text: x[i++] });
    while (j < y.length) out.push({ kind: 'add', text: y[j++] });
  }
  a.slice(ea).forEach((text) => out.push({ kind: 'ctx', text }));
  return out;
}

/** Hunks of changed lines with `context` unchanged lines around them. */
export function diffLines(before: string, after: string, context = 3): { hunks: Hunk[]; added: number; removed: number } {
  const split = (s: string) => (s === '' ? [] : s.replace(/\r\n/g, '\n').split('\n'));
  const edits = script(split(before), split(after));
  let a = 0;
  let b = 0;
  const numbered: DiffLine[] = edits.map((e) => {
    const line: DiffLine = { ...e };
    if (e.kind !== 'add') line.a = ++a;
    if (e.kind !== 'del') line.b = ++b;
    return line;
  });
  const keep = new Array(numbered.length).fill(false);
  numbered.forEach((l, i) => {
    if (l.kind === 'ctx') return;
    for (let k = Math.max(0, i - context); k <= Math.min(numbered.length - 1, i + context); k++) keep[k] = true;
  });
  const hunks: Hunk[] = [];
  let cur: DiffLine[] | null = null;
  numbered.forEach((l, i) => {
    if (keep[i]) {
      if (!cur) { cur = []; hunks.push({ lines: cur }); }
      cur.push(l);
    } else cur = null;
  });
  return { hunks, added: numbered.filter((l) => l.kind === 'add').length, removed: numbered.filter((l) => l.kind === 'del').length };
}

/** A short text diff for a tool result or an approval, cut to `max` lines. */
export function diffText(before: string, after: string, max = 40): string {
  const { hunks } = diffLines(before, after, 2);
  const lines: string[] = [];
  for (const h of hunks) {
    lines.push(`@@ line ${h.lines[0].a ?? h.lines[0].b ?? 1} @@`);
    for (const l of h.lines) lines.push(`${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '} ${l.text}`);
  }
  return lines.length > max ? `${lines.slice(0, max).join('\n')}\n… (${lines.length - max} more lines)` : lines.join('\n');
}

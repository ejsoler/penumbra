// Copies agents and skills into another profile. Skills are folders on disk; agents live in the profile's
// browser storage, which profiles.cjs opens for us. What an agent points to (skills, other agents) is
// pointed at the copies.
const { shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { frontmatter, listFiles } = require('./skills.cjs');

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** "Memo" → "Memo 2" (or the first number that's free). */
function freeName(name, taken, join) {
  let n = 2;
  while (taken.some((t) => same(t, `${name}${join}${n}`))) n++;
  return `${name}${join}${n}`;
}

const NAME_LINE = /^name:.*$/m;
const skillName = (dir) => frontmatter(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')).meta.name || path.basename(dir);
const isSkill = (dir) => fs.existsSync(path.join(dir, 'SKILL.md'));
/** A skill's content, whatever its name: a copy that was given a number is still the same skill. */
function fingerprint(dir) {
  const h = crypto.createHash('sha256');
  for (const f of listFiles(dir).sort()) {
    const data = fs.readFileSync(path.join(dir, f));
    h.update(`${f}\0`).update(crypto.createHash('sha256').update(f === 'SKILL.md' ? data.toString('utf8').replace(NAME_LINE, '') : data).digest());
  }
  return h.digest('hex');
}

/** Copies skill folders from one profile's skills folder to another's. Returns the id each one has there. */
async function copySkills(fromRoot, toRoot, ids, replace) {
  const report = { added: 0, replaced: 0, same: 0 };
  const map = {};
  fs.mkdirSync(toRoot, { recursive: true });
  for (const id of new Set(ids.map(String))) {
    // An id is a folder name, never a path.
    if (!id || id.startsWith('.') || id !== path.basename(id) || !isSkill(path.join(fromRoot, id))) throw new Error('No such skill');
    const from = path.join(fromRoot, id);
    const there = fs.readdirSync(toRoot, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && isSkill(path.join(toRoot, e.name))).map((e) => ({ id: e.name, name: skillName(path.join(toRoot, e.name)) }));
    const name = skillName(from);
    const twin = there.find((s) => fingerprint(path.join(toRoot, s.id)) === fingerprint(from));
    if (twin) {
      map[id] = twin.id;
      report.same++;
      continue;
    }
    const clash = there.find((s) => same(s.name, name)) ?? there.find((s) => s.id === id);
    let target = id;
    let rename = null;
    if (clash && replace) target = clash.id;
    else {
      if (clash && same(clash.name, name)) rename = freeName(name, there.map((s) => s.name), '-');
      for (let n = 2; fs.existsSync(path.join(toRoot, target)); n++) target = `${id}-${n}`;
    }
    // Copied under a hidden name first, so a copy that fails halfway never shows up as a skill.
    const temp = path.join(toRoot, `.copy-${crypto.randomBytes(4).toString('hex')}`);
    try {
      fs.cpSync(from, temp, { recursive: true });
      if (rename) {
        const file = path.join(temp, 'SKILL.md');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(NAME_LINE, () => `name: ${rename}`));
      }
      if (clash && replace) await shell.trashItem(path.join(toRoot, target));
      fs.renameSync(temp, path.join(toRoot, target));
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
    map[id] = target;
    report[clash && replace ? 'replaced' : 'added']++;
  }
  return { map, report };
}

/**
 * Merges agents into the target profile's list. `skillMap` says where the copied skills are, and `hasSkill`
 * whether the target already has one that wasn't copied. An agent limited to skills or agents that aren't
 * there loses that tool, because an empty choice would mean "all of them".
 */
function mergeAgents(here, incoming, { replace, skillMap, hasSkill, newId }) {
  const report = { added: 0, replaced: 0, same: 0 };
  const lost = [];
  const list = [...here];
  const used = new Set();
  const names = (ids, all) => (ids ?? []).map((id) => all.find((x) => x.id === id)?.name.toLowerCase().replace(/ \d+$/, '')).filter(Boolean).sort();
  const skillsOf = (a) => (a.skills ?? []).map((s) => skillMap[s] ?? (hasSkill(s) ? s : null)).filter(Boolean);
  const content = (a, skills, team) => {
    const { id: _i, name: _n, createdAt: _c, createdBy: _b, team: _t, skills: _s, ...rest } = a;
    return JSON.stringify([Object.entries(rest).filter(([, v]) => v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)), [...skills].sort(), team]);
  };
  /** "Chef 2" is a copy of "Chef" that was numbered here. */
  const sameName = (there, name) => same(there, name) || (there.toLowerCase().startsWith(`${name.trim().toLowerCase()} `) && /^\d+$/.test(there.slice(name.trim().length + 1)));
  const isSame = (x, a) => sameName(x.name, a.name) && content(x, x.skills ?? [], names(x.team, here)) === content(a, skillsOf(a), names(a.team, incoming));
  const plan = incoming.map((a) => {
    const match = here.find((x) => !used.has(x.id) && isSame(x, a)) ?? here.find((x) => x.id === a.id && !used.has(x.id)) ?? here.find((x) => same(x.name, a.name) && !used.has(x.id));
    if (match) used.add(match.id);
    return { a, match };
  });
  // First where each one goes, so agents that ask each other can be pointed at the copies.
  const ids = {};
  for (const p of plan) {
    p.same = !!p.match && isSame(p.match, p.a);
    p.id = p.match && (p.same || replace) ? p.match.id : list.some((x) => x.id === p.a.id) ? newId() : p.a.id;
    ids[p.a.id] = p.id;
  }
  for (const p of plan) {
    if (p.same) {
      report.same++;
      continue;
    }
    const a = { ...p.a, id: p.id };
    let gone = false;
    if (a.skills?.length) {
      const skills = skillsOf(a);
      gone = skills.length < a.skills.length;
      if (!skills.length) a.tools = a.tools.filter((t) => t !== 'skills');
      a.skills = skills;
    }
    if (a.team?.length) {
      const team = a.team.map((t) => ids[t] ?? (here.some((x) => x.id === t) ? t : null)).filter(Boolean);
      gone ||= team.length < a.team.length;
      if (!team.length) a.tools = a.tools.filter((t) => t !== 'agents');
      a.team = team;
    }
    if (gone) lost.push(a.name);
    const at = list.findIndex((x) => x.id === a.id);
    if (at >= 0) {
      if (sameName(list[at].name, a.name)) a.name = list[at].name;
      list[at] = a;
      report.replaced++;
    } else {
      if (list.some((x) => same(x.name, a.name))) a.name = freeName(a.name, list.map((x) => x.name), ' ');
      list.push(a);
      report.added++;
    }
  }
  return { list, report, lost };
}

module.exports = { copySkills, mergeAgents };

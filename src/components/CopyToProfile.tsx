// Copies agents and skills to another profile. Choosing an agent also ticks what it was given: its chosen
// skills, and the agents it was told to ask (with theirs).
import { useEffect, useState } from 'react';
import { withTeam, type Agent } from '../agents/agents';
import { host, type CopyCount, type ProfileInfo, type SkillInfo } from '../host';
import { AgentAvatar } from './AgentAvatar';
import { CircleCheck, Loader2, Lock } from './icons';

export interface CopyChoice {
  agents: string[];
  skills: string[];
}

/** The profiles to choose from, with a password field when the chosen one is locked. */
export function ProfileTargets({ profiles, target, password, onTarget, onPassword }: {
  profiles: ProfileInfo[];
  target: string;
  password: string;
  onTarget: (id: string) => void;
  onPassword: (p: string) => void;
}) {
  const chosen = profiles.find((p) => p.id === target);
  return (
    <>
      <div className="move-targets">
        {profiles.map((p) => (
          <button type="button" key={p.id} className={`move-target ${target === p.id ? 'on' : ''}`} onClick={() => onTarget(p.id)}>
            <AgentAvatar agent={{ id: p.id, name: p.name, avatar: p.avatar }} size={30} />
            <span className="flex">{p.name}</span>
            {p.hasPassword && <Lock size={13} className="muted" />}
          </button>
        ))}
      </div>
      {chosen?.hasPassword && (
        <input className="text plain" type="password" autoFocus value={password} placeholder={`${chosen.name}'s password`} onChange={(e) => onPassword(e.target.value)} />
      )}
    </>
  );
}

/** Adds what the chosen agents were given. */
function withNeeds(choice: CopyChoice, all: Agent[], skills: SkillInfo[]): CopyChoice {
  const agents = withTeam(all.filter((a) => choice.agents.includes(a.id)), all);
  const needed = agents.flatMap((a) => (a.tools.includes('skills') ? a.skills : [])).filter((id) => skills.some((s) => s.id === id));
  return { agents: agents.map((a) => a.id), skills: [...new Set([...choice.skills, ...needed])] };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const describe = (c: CopyCount, word: string) =>
  [c.added && `${plural(c.added, word)} added`, c.replaced && `${plural(c.replaced, word)} replaced`, c.same && `${plural(c.same, word)} already there`].filter(Boolean).join(', ');

export function CopyToProfile({ start, agents, skills, onClose }: { start: CopyChoice; agents: Agent[]; skills: SkillInfo[]; onClose: () => void }) {
  const [choice, setChoice] = useState(() => withNeeds(start, agents, skills));
  const [profiles, setProfiles] = useState<ProfileInfo[] | null>(null);
  const [target, setTarget] = useState('');
  const [password, setPassword] = useState('');
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ text: string; lost: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    host()!.profiles.list().then((l) => {
      const others = l.filter((p) => !p.current);
      setProfiles(others);
      setTarget(others[0]?.id ?? '');
    }).catch(() => setProfiles([]));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next: CopyChoice) => {
    setChoice(next);
    setDone(null);
    setError('');
  };
  const toggleAgent = (id: string, on: boolean) =>
    change(on ? withNeeds({ ...choice, agents: [...choice.agents, id] }, agents, skills) : { ...choice, agents: choice.agents.filter((x) => x !== id) });
  const toggleSkill = (id: string, on: boolean) => change({ ...choice, skills: on ? [...choice.skills, id] : choice.skills.filter((x) => x !== id) });
  const chosen = profiles?.find((p) => p.id === target);
  const picked = agents.filter((a) => choice.agents.includes(a.id));
  const count = picked.length + choice.skills.length;

  const copy = async () => {
    if (!chosen || !count || busy) return;
    setBusy(true);
    setError('');
    setDone(null);
    try {
      const r = await host()!.profiles.copyItems({ target: chosen.id, ...(chosen.hasPassword ? { password } : {}), agents: picked, skills: choice.skills, replace });
      setDone({ text: `${chosen.name}: ${[describe(r.agents, 'agent'), describe(r.skills, 'skill')].filter(Boolean).join('; ')}.`, lost: r.lost });
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal copy-profile" role="dialog" aria-label="Copy to another profile" onSubmit={(e) => { e.preventDefault(); copy(); }}>
        <h3>Copy to another profile</h3>
        {profiles && !profiles.length ? (
          <p>There's no other profile yet. Create one from the profile button at the bottom of the sidebar.</p>
        ) : (
          <>
            <p>They stay here too. The copies are separate, so changing one doesn’t change the other.</p>
            <div className="copy-list">
              {agents.length > 0 && (
                <h4>Agents <button type="button" className="link-btn small" onClick={() => change(picked.length === agents.length ? { ...choice, agents: [] } : withNeeds({ ...choice, agents: agents.map((a) => a.id) }, agents, skills))}>{picked.length === agents.length ? 'None' : 'All'}</button></h4>
              )}
              {agents.map((a) => (
                <label key={a.id} className="check-row">
                  <input type="checkbox" checked={choice.agents.includes(a.id)} onChange={(e) => toggleAgent(a.id, e.target.checked)} />
                  <AgentAvatar agent={a} size={20} />
                  <span><b>{a.name}</b> <span className="muted small">{a.description}</span></span>
                </label>
              ))}
              {skills.length > 0 && (
                <h4>Skills <button type="button" className="link-btn small" onClick={() => change({ ...choice, skills: choice.skills.length === skills.length ? [] : skills.map((s) => s.id) })}>{choice.skills.length === skills.length ? 'None' : 'All'}</button></h4>
              )}
              {skills.map((s) => (
                <label key={s.id} className="check-row">
                  <input type="checkbox" checked={choice.skills.includes(s.id)} onChange={(e) => toggleSkill(s.id, e.target.checked)} />
                  <span><b>{s.name}</b> <span className="muted small">{s.description}</span></span>
                </label>
              ))}
            </div>
            <ProfileTargets profiles={profiles ?? []} target={target} password={password} onTarget={(id) => { setTarget(id); setPassword(''); setError(''); setDone(null); }} onPassword={(p) => { setPassword(p); setError(''); }} />
            <label className="copy-exists">
              <span>If the name is already there</span>
              <select className="wide-select" value={replace ? 'replace' : 'both'} onChange={(e) => { setReplace(e.target.value === 'replace'); setDone(null); }}>
                <option value="both">Keep both</option>
                <option value="replace">Replace the one there</option>
              </select>
            </label>
            {picked.some((a) => a.tools.includes('mcp')) && <p className="small">Connected apps belong to each profile: connect them there too if these agents need them.</p>}
          </>
        )}
        {error && <p className="lock-error small">{error}</p>}
        {done && (
          <>
            <p className="copy-done small"><CircleCheck size={13} /> {done.text}</p>
            {done.lost.length > 0 && <p className="small">{done.lost.join(', ')} had skills or agents to use that aren’t in that profile, so {done.lost.length === 1 ? 'it goes' : 'they go'} without them.</p>}
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>{done ? 'Done' : 'Cancel'}</button>
          <button className="btn primary" disabled={!chosen || !count || busy || (chosen.hasPassword && !password)}>{busy ? <Loader2 size={14} className="spin" /> : null} Copy{count ? ` ${count}` : ''}</button>
        </div>
      </form>
    </div>
  );
}

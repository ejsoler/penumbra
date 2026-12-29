import { useState } from 'react';
import type { Step } from '../agents/engine';
import { getAgents } from '../agents/agents';
import { AgentAvatar } from './AgentAvatar';
import { openLightbox } from './Lightbox';
import { Markdown } from './Markdown';
import { Ban, Bot, ChevronRight, CircleAlert, CircleCheck, Loader2, Wrench } from './icons';

/** A skill shows up only once it has actually loaded: not while the model is asking, and not if it was turned down. */
export const visibleSteps = (steps: Step[]) => steps.filter((s) => s.tool !== 'load_skill' || s.status === 'done' || s.status === 'error');

/** The tools a reply used, in order. Each one opens to show what it returned. */
export function Steps({ steps }: { steps: Step[] }) {
  const shown = visibleSteps(steps);
  if (!shown.length) return null;
  return (
    <div className="steps">
      {shown.map((s) => <StepRow key={s.id} step={s} />)}
    </div>
  );
}

function StepRow({ step }: { step: Step }) {
  return step.tool === 'ask_agent' ? <AgentStep step={step} /> : <ToolStep step={step} />;
}

/** A question to another agent: the task, what that agent did, and its answer (shown live while it works). */
function AgentStep({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const running = step.status === 'running';
  const Icon = running ? Loader2 : step.status === 'error' ? CircleAlert : step.status === 'declined' ? Ban : CircleCheck;
  const name = String(step.args.agent ?? step.summary);
  const agent = getAgents().find((a) => a.name.toLowerCase() === name.trim().toLowerCase());
  const task = String(step.args.task ?? '');
  const shown = open || running;
  return (
    <div className={`step agent-step ${step.status} ${open ? 'open' : ''}`}>
      <button className="step-head" onClick={() => setOpen(!open)} disabled={running}>
        <Icon size={13} className={running ? 'spin' : ''} />
        {agent ? <AgentAvatar agent={agent} size={18} /> : <Bot size={13} className="muted" />}
        <span className="step-label">{running ? `Asking ${name}` : `Asked ${name}`}</span>
        <span className="step-summary">{task}</span>
        {step.status === 'declined' && <span className="step-tag">declined</span>}
        {!running && <ChevronRight size={13} className="chev" />}
      </button>
      {shown && (open || step.steps?.length || step.text) ? (
        <div className="step-body agent-step-body">
          {open && <p className="agent-step-task">{task}</p>}
          {step.steps?.length ? <Steps steps={step.steps} /> : null}
          {running ? step.text && <p className="agent-step-live">{step.text.slice(-400)}</p> : step.status === 'done' ? <Markdown text={step.result ?? ''} /> : <pre className="step-result">{step.result}</pre>}
        </div>
      ) : null}
    </div>
  );
}

function ToolStep({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  const Icon = step.status === 'running' ? Loader2 : step.status === 'error' ? CircleAlert : step.status === 'declined' ? Ban : CircleCheck;
  return (
    <div className={`step ${step.status} ${open ? 'open' : ''}`}>
      <button className="step-head" onClick={() => setOpen(!open)} disabled={step.status === 'running'}>
        <Icon size={13} className={step.status === 'running' ? 'spin' : ''} />
        <Wrench size={12} className="muted" />
        <span className="step-label">{step.label}</span>
        {step.summary && <span className="step-summary mono">{step.summary}</span>}
        {step.status === 'declined' && <span className="step-tag">declined</span>}
        {step.status !== 'running' && <ChevronRight size={13} className="chev" />}
      </button>
      {!!step.images?.length && (
        <div className="step-images">
          {step.images.map((b64, i) => (
            <img key={i} src={`data:image/jpeg;base64,${b64}`} alt="" className="zoomable" onClick={() => openLightbox(step.images!.map((b) => ({ src: `data:image/jpeg;base64,${b}`, caption: step.label })), i)} />
          ))}
        </div>
      )}
      {open && (
        <div className="step-body">
          {Object.keys(step.args).length > 0 && <pre className="step-args">{JSON.stringify(step.args, null, 2)}</pre>}
          <pre className="step-result">{step.result}</pre>
        </div>
      )}
    </div>
  );
}

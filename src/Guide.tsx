// The "?" button in the top-right corner of the website, and the short animated guide it opens.
// Each step is a small scene drawn with plain HTML and CSS animations (see .guide-* in style.css).
// A scene replays from the start each time its step is shown.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const delay = (seconds: number): CSSProperties => ({ animationDelay: `${seconds}s` });

const PEOPLE = [
  { name: 'Ana', color: '#e8a04c' },
  { name: 'Ben', color: '#5b8def' },
  { name: 'Chloe', color: '#4fa37a' }
];

/** A pretend video call: three people, and Quicken's seat once it has joined. */
function Call({ quicken, speakingAt }: { quicken: 'absent' | 'arriving' | 'here'; speakingAt?: number }) {
  return (
    <div className="guide-call">
      {PEOPLE.map(person => (
        <div className="guide-tile" key={person.name}>
          <span className="guide-face" style={{ background: person.color }}>{person.name[0]}</span>
          <span className="guide-name">{person.name}</span>
        </div>
      ))}
      {quicken === 'absent'
        ? <div className="guide-tile guide-empty" />
        : (
          <div className={`guide-tile guide-quicken ${quicken === 'arriving' ? 'guide-pop' : ''}`} style={quicken === 'arriving' ? delay(2.3) : undefined}>
            {speakingAt !== undefined && <span className="guide-ring" style={delay(speakingAt)} />}
            <img src="/chicken.png" alt="" />
            <span className="guide-name">Quicken</span>
          </div>
        )}
    </div>
  );
}

function Said({ who, at, children }: { who: string; at: number; children: ReactNode }) {
  return (
    <p className={`guide-said guide-rise ${who === 'Quicken' ? 'guide-said-quicken' : ''}`} style={delay(at)}>
      <strong>{who}</strong> {children}
    </p>
  );
}

const STEPS: { title: string; text: string; scene: ReactNode }[] = [
  {
    title: 'Paste your meeting link',
    text: 'Start your call as usual, then tell Quicken where it is and what the meeting is for. There is nothing to install.',
    scene: (
      <div className="guide-form">
        <div className="guide-label">Meeting link</div>
        <div className="guide-field"><span className="guide-typing">meet.google.com/abc-defg-hij</span></div>
        <div className="guide-label guide-rise" style={delay(1.7)}>What is this meeting for?</div>
        <div className="guide-field guide-rise" style={delay(1.7)}>Decide the launch date</div>
        <div className="guide-send guide-pop" style={delay(2.6)}>Send Quicken to the call</div>
      </div>
    )
  },
  {
    title: 'Quicken joins the call',
    text: 'It asks to join like any other guest. Someone clicks Admit, and Quicken takes its own seat in the call.',
    scene: (
      <>
        <Call quicken="arriving" />
        <div className="guide-door">
          <div className="guide-knock">
            <span>Quicken wants to join</span><span className="guide-admit">Admit</span>
          </div>
          <div className="guide-joined guide-rise" style={delay(2.9)}>Quicken joined the call</div>
        </div>
      </>
    )
  },
  {
    title: 'It joins quietly',
    text: 'No introduction and no speech. Quicken takes its seat and listens while you get going.',
    scene: (
      <>
        <Call quicken="here" />
        <Said who="Ana" at={0.4}>Okay, let’s get started on the launch date.</Said>
        <Said who="Ben" at={1.6}>I think we’re nearly ready.</Said>
        <p className="guide-joined guide-rise" style={{ ...delay(2.8), alignSelf: 'center' }}>Quicken is listening</p>
      </>
    )
  },
  {
    title: 'It speaks only when it helps',
    text: 'Most of the time it just listens. It speaks up when the talk drifts, a question is left hanging, or a task has no owner or date. You can also say “Hey Quicken” and ask about anything said so far.',
    scene: (
      <>
        <Call quicken="here" speakingAt={3} />
        <Said who="Ben" at={0.4}>Did anyone watch the game last night?</Said>
        <Said who="Chloe" at={1.6}>That ending! I couldn’t believe it.</Said>
        <Said who="Quicken" at={3}>Let’s come back to the launch date. Which day works?</Said>
      </>
    )
  },
  {
    title: 'You get the notes',
    text: 'Press End meeting for a short spoken recap, or just say “Quicken, leave the call.” Either way it leaves, and the notes appear on this page to download.',
    scene: (
      <div className="guide-notes">
        <div className="guide-notes-title">Meeting notes</div>
        <p className="guide-rise" style={delay(0.5)}><span>Decision</span>Launch on March 14</p>
        <p className="guide-rise" style={delay(1.3)}><span>Action</span>Ben emails customers by Friday</p>
        <p className="guide-rise" style={delay(2.1)}><span>Open question</span>What is the budget for the launch event?</p>
        <div className="guide-download guide-pop" style={delay(3)}>Download</div>
      </div>
    )
  }
];

export function Guide() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length - 1;

  function close() { setOpen(false); opener.current?.focus(); }

  useEffect(() => {
    if (!open) return;
    next.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') setStep(current => Math.min(STEPS.length - 1, current + 1));
      if (event.key === 'ArrowLeft') setStep(current => Math.max(0, current - 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button ref={opener} className="guide-button" aria-label="How Quicken works" title="How Quicken works" onClick={() => { setStep(0); setOpen(true); }}>?</button>
      {open && (
        <div className="guide-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
          <section className="guide-card" role="dialog" aria-modal="true" aria-labelledby="guide-title">
            <button className="guide-close" aria-label="Close" onClick={close}>×</button>
            {/* The key makes React rebuild the scene, which restarts its animations. */}
            <div className="guide-stage" key={step} aria-hidden="true">{STEPS[step].scene}</div>
            <div className="guide-count">Step {step + 1} of {STEPS.length}</div>
            <h2 id="guide-title">{STEPS[step].title}</h2>
            <p className="guide-text">{STEPS[step].text}</p>
            <footer>
              <div className="guide-dots">
                {STEPS.map((item, index) => (
                  <button key={item.title} className={index === step ? 'on' : ''} aria-label={`Step ${index + 1}: ${item.title}`} aria-current={index === step} onClick={() => setStep(index)} />
                ))}
              </div>
              {step > 0 && <button onClick={() => setStep(step - 1)}>Back</button>}
              <button ref={next} className="primary" onClick={() => (last ? close() : setStep(step + 1))}>{last ? 'Got it' : 'Next'}</button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

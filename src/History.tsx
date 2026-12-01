// A small corner button on the website that tells how Quicken got here.
// The entries are written from the repository's commits and its one pull request.
// The dates are spread out for readability and are not the real commit dates.

import { useEffect, useRef, useState } from 'react';

const STEPS: { date: string; title: string; text: string }[] = [
  {
    date: 'October 25',
    title: 'The first Quicken',
    text: 'A Mac app that ran its own AI on the laptop, which meant a 2.7 GB download, and it kept time, tracked open questions and showed a floating chicken. About 51,000 lines of code.'
  },
  {
    date: 'November 4',
    title: 'Simpler and private',
    text: 'The first pull request cut it down to one flow: press Start, and the chicken shows quiet text suggestions only you can see. Still fully on the laptop, using Apple Intelligence or a downloaded model.'
  },
  {
    date: 'November 14',
    title: 'Rebuilt to speak',
    text: 'Started over with one goal: it should just work. Quicken now talks out loud. It opens the meeting, speaks up only on drift, an unanswered question, or a task with no owner or date, and closes with a recap. About 47,000 lines were removed and 2,600 written.'
  },
  {
    date: 'November 22',
    title: 'Its own seat in the call',
    text: 'Instead of running on someone’s Mac, Quicken joins the call as a participant. You paste a meeting link on this page and nobody installs anything.'
  },
  {
    date: 'November 30',
    title: 'A permanent home',
    text: 'The site moved from a laptop to a hosted address, so it works whenever someone opens the link.'
  }
];

export function History() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const onClick = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  return (
    <div className="history" ref={box}>
      {open && (
        <section className="history-card" id="history-card" aria-label="How Quicken got here">
          <h2>How Quicken got here</h2>
          <ol>
            {STEPS.map(step => (
              <li key={step.title}>
                <span className="history-date">{step.date}</span>
                <strong>{step.title}</strong>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      <button className="history-button" aria-expanded={open} aria-controls="history-card" onClick={() => setOpen(!open)}>
        {open ? 'Close' : 'History'}
      </button>
    </div>
  );
}

// The website: paste a meeting link, Quicken joins the call, notes appear here afterwards.

import { useEffect, useState } from 'react';
import { Notes } from './Notes';
import { ReportView } from './Report';
import type { AgendaItem, Report } from './quicken';

interface Config { needsCode: boolean; openai: boolean; recall: boolean; publicUrl: boolean }
interface Session { id: string; key: string }
interface Live {
  status: 'joining' | 'live' | 'ended' | 'failed'; statusText: string; goal: string; minutes: number;
  agenda: AgendaItem[]; agendaIndex: number; startedAt: number; lastLine: string; muted: boolean; ending: boolean; markdown: string; report: Report | null;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

const STORE = 'quicken-session';
function remembered(): Session | null {
  try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; }
}
function remember(session: Session | null) {
  try { session ? localStorage.setItem(STORE, JSON.stringify(session)) : localStorage.removeItem(STORE); } catch { /* private window */ }
}

function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function Web() {
  const [config, setConfig] = useState<Config | null>(null);
  const [session, setSession] = useState<Session | null>(remembered);
  const [live, setLive] = useState<Live | null>(null);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [goal, setGoal] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [agendaText, setAgendaText] = useState('');
  // The link people are sent carries the invite code (…/#code=abc123), so they never type it.
  const linkCode = new URLSearchParams(location.hash.slice(1)).get('code') || '';
  const [code, setCode] = useState(linkCode);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => { api<Config>('/config').then(setConfig).catch(() => setError('Cannot reach Quicken right now.')); }, []);

  useEffect(() => {
    if (!session) { setLive(null); return; }
    let stop = false;
    const load = async () => {
      try {
        const state = await api<Live>(`/meetings/${session.id}?k=${session.key}`);
        if (!stop) setLive(state);
      } catch { if (!stop) { remember(null); setSession(null); } } // the server no longer knows this meeting
    };
    void load();
    const poll = setInterval(load, 2000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { stop = true; clearInterval(poll); clearInterval(tick); };
  }, [session]);

  async function begin(preview: boolean) {
    setError('');
    // A new tab must be opened during the click itself, or the browser blocks it.
    const tab = preview ? window.open('', '_blank') : null;
    setBusy(true);
    try {
      const created = await api<Session & { previewUrl?: string }>('/meetings', { meetingUrl, goal, minutes, agendaText, code, preview, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      if (tab && created.previewUrl) tab.location.href = created.previewUrl;
      const next = { id: created.id, key: created.key };
      remember(next);
      setSession(next);
    } catch (problem) {
      tab?.close();
      setError(problem instanceof Error ? problem.message : 'Could not start.');
    }
    setBusy(false);
  }

  const act = (path: string, body: unknown = {}) => session && api(`/meetings/${session.id}${path}?k=${session.key}`, body).catch(() => {});
  function reset() { remember(null); setSession(null); setLive(null); }
  function download() {
    if (!live) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([live.markdown], { type: 'text/markdown' }));
    link.download = `${live.goal.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'meeting'}-notes.md`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const header = (title: string, subtitle: string) => (
    <header><img src="/chicken.png" alt="" /><div><h1>{title}</h1><p>{subtitle}</p></div></header>
  );

  if (session && live?.markdown) {
    return (
      <main className={live.report ? 'setup report-page' : 'setup'}>
        {header('Meeting notes', live.report ? `${live.report.when} · ${live.report.minutes} min` : live.goal)}
        {live.report ? <ReportView report={live.report} /> : <Notes markdown={live.markdown} />}
        <footer><button onClick={download}>Download</button><button className="primary" onClick={reset}>New meeting</button></footer>
      </main>
    );
  }

  if (session && live) {
    const topic = live.agenda[live.agendaIndex]?.title ?? live.goal;
    const inCall = live.status === 'live';
    return (
      <main className="setup">
        {header('Quicken', inCall ? 'In your meeting' : live.status === 'failed' ? 'Could not join' : 'Joining your meeting')}
        <section className={`live ${live.status}`}>
          {inCall ? <>
            <div className="live-top"><span className={`dot ${live.ending ? 'busy' : live.muted ? 'off' : 'listening'}`} />
              <strong>{live.ending ? 'Wrapping up…' : live.muted ? 'Keeping quiet' : 'Listening'}</strong>
              <span className="time">{clock(now - live.startedAt)} / {live.minutes}:00</span></div>
            <div className="live-topic">{live.agenda.length > 0 && <span>{live.agendaIndex + 1} of {live.agenda.length}</span>}{topic}</div>
            {live.lastLine && <p className="live-line">Quicken last said: “{live.lastLine}”</p>}
          </> : <p className="live-wait">{live.statusText}</p>}
        </section>
        <footer>
          {live.status === 'failed'
            ? <button className="primary" onClick={reset}>Back</button>
            : <>
              {inCall && <button disabled={live.ending} onClick={() => act('/mute', { muted: !live.muted })}>{live.muted ? 'Let it speak' : 'Keep quiet'}</button>}
              <button className="primary" disabled={live.ending} onClick={() => act('/end')}>{inCall ? 'End meeting' : 'Cancel'}</button>
            </>}
        </footer>
      </main>
    );
  }

  const canSend = Boolean(config?.openai && config.recall && meetingUrl.trim() && goal.trim() && !busy);
  return (
    <main className="setup">
      {header('Quicken', 'A moderator that joins your call and speaks up.')}

      <label>Meeting link
        <input autoFocus value={meetingUrl} onChange={event => setMeetingUrl(event.target.value)} placeholder="https://meet.google.com/abc-defg-hij" inputMode="url" />
      </label>
      <label>What is this meeting for?
        <input value={goal} onChange={event => setGoal(event.target.value)} placeholder="Decide the launch date for the spring release" />
      </label>
      <div className="pair">
        <label>Length (minutes)
          <input type="number" min={1} max={240} value={minutes} onChange={event => setMinutes(Number(event.target.value))} />
        </label>
        {config?.needsCode && !linkCode && <label>Invite code
          <input value={code} onChange={event => setCode(event.target.value)} autoComplete="off" />
        </label>}
      </div>
      <label>Agenda <span className="hint">optional, one item per line, minutes after a dash</span>
        <textarea rows={4} value={agendaText} onChange={event => setAgendaText(event.target.value)} placeholder={'Status of the beta - 10\nLaunch date - 15\nWho tells customers - 5'} />
      </label>

      <p className="hint">Quicken will ask to join as a participant. Someone in the call clicks “Admit”, and it starts listening quietly.</p>
      {config && !config.recall && <p className="error">This server has no meeting-bot key yet, so Quicken can’t join calls. You can still try it in this browser.</p>}
      {error && <p className="error">{error}</p>}

      <footer>
        <button disabled={!goal.trim() || busy || !config?.openai} onClick={() => begin(true)}>Try it in this browser</button>
        <button className="primary" disabled={!canSend} onClick={() => begin(false)}>{busy ? 'Sending…' : 'Send Quicken to the call'}</button>
      </footer>
    </main>
  );
}

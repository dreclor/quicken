import { useEffect, useState } from 'react';
import { Notes } from './Notes';
import { ReportView } from './Report';
import type { SavedNotes } from './quicken';

interface Checks { key: boolean; mic: boolean; blackhole: boolean }

async function listDevices() {
  let mic = true;
  try {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach(track => track.stop());
  } catch { mic = false; }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    mic,
    blackhole: devices.some(device => device.kind === 'audiooutput' && /blackhole/i.test(device.label)),
    mics: devices.filter(device => device.kind === 'audioinput' && device.deviceId !== 'default' && !/blackhole/i.test(device.label))
  };
}

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className={ok ? 'ok' : 'todo'}><span className="mark">{ok ? '✓' : '!'}</span><span>{children}</span></li>;
}

export function Setup() {
  const [goal, setGoal] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [agendaText, setAgendaText] = useState('');
  const [micId, setMicId] = useState('');
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [checks, setChecks] = useState<Checks | null>(null);
  const [notes, setNotes] = useState<SavedNotes | null>(null);
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  async function saveKey() {
    setSavingKey(true);
    const ok = await window.quicken.saveKey(key);
    setSavingKey(false);
    if (ok) { setKey(''); void refresh(); } else setKeyError('OpenAI did not accept that key.');
  }

  async function refresh() {
    const [status, devices] = await Promise.all([window.quicken.status(), listDevices()]);
    setChecks({ key: status.hasKey, mic: devices.mic, blackhole: devices.blackhole });
    setMics(devices.mics);
  }

  useEffect(() => {
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    const off = window.quicken.onNotes(saved => { setNotes(saved); void refresh(); });
    return () => { navigator.mediaDevices.removeEventListener('devicechange', refresh); off(); };
  }, []);

  async function start() {
    setError('');
    try { await window.quicken.start({ goal, minutes, agendaText, micId }); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Could not start.'); }
  }

  if (notes) {
    return (
      <main className="setup">
        <header><img src="./chicken.png" alt="" /><div><h1>Meeting notes</h1><p>{notes.file ? 'Saved to Documents/Quicken' : 'Not saved'}</p></div></header>
        {notes.report ? <ReportView report={notes.report} /> : <Notes markdown={notes.markdown} />}
        <footer>
          {notes.file && <button onClick={() => window.quicken.reveal(notes.file)}>Show in Finder</button>}
          <button className="primary" onClick={() => setNotes(null)}>New meeting</button>
        </footer>
      </main>
    );
  }

  const ready = Boolean(checks?.key && checks.mic) && goal.trim().length > 0;
  return (
    <main className="setup">
      <header><img src="./chicken.png" alt="" /><div><h1>Quicken</h1><p>A moderator that speaks up in your meeting.</p></div></header>

      <label>What is this meeting for?
        <input autoFocus value={goal} onChange={event => setGoal(event.target.value)} placeholder="Decide the launch date for the spring release" />
      </label>

      <div className="pair">
        <label>Length (minutes)
          <input type="number" min={1} max={240} value={minutes} onChange={event => setMinutes(Number(event.target.value))} />
        </label>
        <label>Your microphone
          <select value={micId} onChange={event => setMicId(event.target.value)}>
            <option value="">System default</option>
            {mics.map(mic => <option key={mic.deviceId} value={mic.deviceId}>{mic.label}</option>)}
          </select>
        </label>
      </div>

      <label>Agenda <span className="hint">optional, one item per line, minutes after a dash</span>
        <textarea rows={4} value={agendaText} onChange={event => setAgendaText(event.target.value)} placeholder={'Status of the beta - 10\nLaunch date - 15\nWho tells customers - 5'} />
      </label>

      {checks && <ul className="checks">
        <Check ok={checks.key}>
          {checks.key ? 'OpenAI key saved' : <>
            Paste your OpenAI key. <button className="link" onClick={() => window.quicken.open('openaiKeys')}>Get one</button>
            <span className="key-row">
              <input type="password" value={key} onChange={event => { setKey(event.target.value); setKeyError(''); }} placeholder="sk-…" aria-label="OpenAI key" />
              <button onClick={saveKey} disabled={!key.trim() || savingKey}>{savingKey ? 'Checking…' : 'Save'}</button>
            </span>
            {keyError && <span className="error">{keyError}</span>}
          </>}
        </Check>
        <Check ok={checks.mic}>
          {checks.mic ? 'Microphone allowed' : <>Quicken needs your microphone. <button className="link" onClick={() => window.quicken.open('microphone')}>Open settings</button></>}
        </Check>
<li className="ok">
          <span className="mark">{checks.blackhole ? '🎧' : '🔊'}</span>
          <span>{checks.blackhole
            ? <><strong>Headphone mode.</strong> Wear headphones and choose “BlackHole 2ch” as the microphone in your call.</>
            : <><strong>Speaker mode.</strong> Don’t wear headphones: Quicken talks through this Mac’s speakers. For cleaner sound, <button className="link" onClick={() => window.quicken.open('blackhole')}>install BlackHole</button>.</>}</span>
        </li>
      </ul>}

      {error && <p className="error">{error}</p>}
      <footer><button className="primary" disabled={!ready} onClick={start}>Start meeting</button></footer>
    </main>
  );
}

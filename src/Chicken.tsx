import { useEffect, useRef, useState } from 'react';
import { Engine, desktopRig, type Status } from './engine';
import type { MeetingInfo } from './quicken';

const LABEL: Record<Status, string> = {
  connecting: 'Connecting…',
  listening: 'Listening',
  speaking: 'Speaking',
  reconnecting: 'Reconnecting…',
  stopped: 'Stopped'
};

function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function Chicken() {
  const [meeting, setMeeting] = useState<MeetingInfo | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [agendaIndex, setAgendaIndex] = useState(0);
  const [line, setLine] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const warn = (message: string) => setWarnings(list => (list.includes(message) ? list : [...list, message]));
  const [muted, setMuted] = useState(false);
  const [ending, setEnding] = useState(false);
  const [now, setNow] = useState(Date.now());
  const engine = useRef<Engine | null>(null);
  const mutedRef = useRef(false);

  async function say(text: string, kind: 'steer' | 'answer' | 'close') {
    setLine(text);
    const ok = await engine.current?.speak(text);
    if (ok) await window.quicken.spoke({ text, kind });
  }

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const offSay = window.quicken.onSay(({ text, kind }) => { if (!mutedRef.current) void say(text, kind); });
    const offState = window.quicken.onState(state => setAgendaIndex(state.agendaIndex));
    void (async () => {
      const info = await window.quicken.meeting();
      if (!info) return;
      setMeeting(info);
      try {
        const rig = await desktopRig(info.micId, warn);
        const created = new Engine({
          rig,
          getSecret: () => window.quicken.secret(),
          onStatus: setStatus,
          onHeard: text => void window.quicken.heard(text)
        });
        engine.current = created;
        // Quicken starts without a word; it speaks only when the meeting needs it.
        await created.start();
      } catch (error) {
        warn(error instanceof Error ? error.message : 'Could not start audio.');
      }
    })();
    return () => { clearInterval(tick); offSay(); offState(); engine.current?.stop(); };
  }, []);

  function toggleMute() {
    mutedRef.current = !muted;
    setMuted(!muted);
    void window.quicken.mute(!muted);
  }

  async function end() {
    if (ending) return;
    setEnding(true);
    const { recap } = await window.quicken.end();
    if (recap && !mutedRef.current) await say(recap, 'close');
    engine.current?.stop();
    await window.quicken.finished();
  }

  const agenda = meeting?.config.agenda ?? [];
  const topic = agenda[agendaIndex]?.title ?? meeting?.config.goal ?? '';
  const elapsed = meeting ? now - meeting.startedAt : 0;
  const state = ending ? 'Wrapping up…' : muted ? 'Quiet' : LABEL[status];

  return (
    <div className={`chicken ${status === 'speaking' ? 'speaking' : ''}`}>
      <img className="chicken-art" src="./chicken.png" alt="Quicken" draggable={false} />
      <div className="card">
        <div className="card-top">
          <span className={`dot ${ending ? 'busy' : muted ? 'off' : status}`} />
          <span className="state">{state}</span>
          <span className="time">{clock(elapsed)}{meeting ? ` / ${meeting.config.minutes}:00` : ''}</span>
        </div>
        {topic && (
          <div className="topic">
            {agenda.length > 0 && <span className="step">{agendaIndex + 1}/{agenda.length}</span>}
            {topic}
          </div>
        )}
        {warnings.map(message => <div key={message} className="warning">{message}</div>)}
        {warnings.length === 0 && line && <div className="line">“{line}”</div>}
        <div className="buttons">
          <button onClick={toggleMute} disabled={ending}>{muted ? 'Let it speak' : 'Keep quiet'}</button>
          <button className="primary" onClick={end} disabled={ending}>End meeting</button>
        </div>
      </div>
    </div>
  );
}

// The page the meeting bot shows as its camera and speaks from. It runs inside the
// bot's browser, in the call: its microphone is the meeting, its speaker is Quicken's voice.
// With ?preview=1 it runs in an ordinary browser tab, using that computer's microphone.

import { useEffect, useRef, useState } from 'react';
import { Engine, botRig, type Status } from './engine';
import type { MeetingConfig } from './quicken';

const params = new URLSearchParams(location.search);
const id = params.get('m') || '';
const key = params.get('k') || '';
const preview = params.get('preview') === '1';

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/bot/${id}${path}?k=${key}`, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Request failed');
  return response.json();
}

const LABEL: Record<Status, string> = { connecting: 'Joining…', listening: 'Listening', speaking: 'Speaking', reconnecting: 'Reconnecting…', stopped: 'Meeting ended' };

export function Bot() {
  const [config, setConfig] = useState<MeetingConfig | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [agendaIndex, setAgendaIndex] = useState(0);
  const [line, setLine] = useState('');
  const [problem, setProblem] = useState('');
  const [waiting, setWaiting] = useState(preview);
  const engine = useRef<Engine | null>(null);
  const muted = useRef(false);
  const ending = useRef(false);
  const opening = useRef('');

  async function say(text: string, kind: 'open' | 'steer' | 'close') {
    setLine(text);
    const ok = await engine.current?.speak(text);
    if (ok) await api('/spoke', { text, kind }).catch(() => {});
  }

  async function end() {
    if (ending.current) return;
    ending.current = true;
    const { recap } = await api<{ recap: string }>('/end', {}).catch(() => ({ recap: '' }));
    if (recap && !muted.current) await say(recap, 'close');
    engine.current?.stop();
    await api('/finished', {}).catch(() => {});
  }

  async function start() {
    setWaiting(false);
    try {
      const created = new Engine({
        rig: await botRig(),
        getSecret: async () => (await api<{ value: string }>('/secret', {})).value,
        onStatus: setStatus,
        onHeard: async text => {
          if (ending.current) return;
          const reply = await api<{ say: string | null; agendaIndex: number }>('/heard', { text }).catch(() => null);
          if (!reply) return;
          setAgendaIndex(reply.agendaIndex);
          if (reply.say && !muted.current && !ending.current) void say(reply.say, 'steer');
        }
      });
      engine.current = created;
      await created.start();
      await say(opening.current, 'open');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not start audio.');
    }
  }

  useEffect(() => {
    let poll: ReturnType<typeof setInterval>;
    void (async () => {
      try {
        const info = await api<{ config: MeetingConfig; opening: string; ended: boolean }>('');
        setConfig(info.config);
        opening.current = info.opening;
        if (info.ended) { setStatus('stopped'); return; }
        if (!preview) void start();
        poll = setInterval(async () => {
          const state = await api<{ end: boolean; muted: boolean; agendaIndex: number }>('/poll').catch(() => null);
          if (!state) return;
          muted.current = state.muted;
          setAgendaIndex(state.agendaIndex);
          if (state.end) void end();
        }, 2000);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : 'Could not load the meeting.');
      }
    })();
    return () => { clearInterval(poll); engine.current?.stop(); };
  }, []);

  const agenda = config?.agenda ?? [];
  const topic = agenda[agendaIndex]?.title ?? config?.goal ?? '';

  return (
    <div className={`tile ${status === 'speaking' ? 'speaking' : ''}`}>
      <img className="tile-art" src="/chicken.png" alt="" />
      <div className="tile-text">
        <div className="tile-name">Quicken <span>AI moderator</span></div>
        <div className="tile-status"><span className={`dot ${status}`} />{problem || LABEL[status]}</div>
        {topic && <div className="tile-topic">{agenda.length > 0 && <span>{agendaIndex + 1} of {agenda.length}</span>}{topic}</div>}
        {line && status === 'speaking' && <div className="tile-line">“{line}”</div>}
        {waiting && <button className="primary tile-start" onClick={start}>Start preview</button>}
      </div>
    </div>
  );
}

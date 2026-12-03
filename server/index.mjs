// Quicken's web server: the page people use to send Quicken to a call, the page the
// meeting bot shows and speaks from, and the small API between them.
// One process, state in memory. Notes are also written to data/notes.

import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, askJson, hasKey, realtimeSecret } from '../core/openai.mjs';
import { LEAVING_LINE, Moderator, askedToLeave, notesMarkdown, notesReport, parseAgenda } from '../core/moderator.mjs';
import { createBot, getBotState, hasRecall, leaveCall, validMeetingUrl } from './recall.mjs';
import { loadEnv } from '../core/env.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(root);

const PORT = Number(process.env.PORT) || 4317;
const PUBLIC_URL = (process.env.QUICKEN_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const INVITE_CODE = process.env.QUICKEN_INVITE_CODE || '';
const MAX_LIVE = 3;
const meetings = new Map();

const token = () => randomBytes(18).toString('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

function ask({ kind, instructions, input, schema }) {
  return kind === 'notes'
    ? askJson({ model: MODELS.notes, instructions, input, schema, maxTokens: 6000, fast: false, timeoutMs: 90_000 })
    : askJson({ model: MODELS.live, instructions, input, schema, maxTokens: kind === 'answer' ? 300 : 200, fast: true, timeoutMs: 15_000 });
}

/** Write the notes once, however the meeting ended. */
function finish(meeting) {
  meeting.finishing ??= writeNotes(meeting);
  return meeting.finishing;
}

async function writeNotes(meeting) {
  if (meeting.markdown) return;
  if (!meeting.notes) {
    try { meeting.notes = await meeting.moderator.finish(); }
    catch (error) { console.error('[quicken] notes failed:', error.message); }
  }
  const notes = meeting.notes || { recap: '', summary: 'Notes could not be generated; the transcript is below.', decisions: [], actions: [], openQuestions: [] };
  const endedAt = Date.now();
  meeting.report = notesReport(meeting.config, notes, meeting.moderator.transcript, meeting.startedAt, endedAt, meeting.timeZone);
  meeting.markdown = notesMarkdown(meeting.config, notes, meeting.moderator.transcript, meeting.startedAt, endedAt, meeting.timeZone);
  meeting.status = 'ended';
  try {
    const folder = path.join(root, 'data', 'notes');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${new Date(meeting.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${meeting.id.slice(0, 6)}.md`), meeting.markdown);
  } catch (error) { console.error('[quicken] could not save notes:', error.message); }
}

/** Follow the bot through Recall: waiting to be admitted, in the call, gone. */
async function refreshBot(meeting) {
  if (!meeting.botId || meeting.status === 'ended' || meeting.status === 'failed') return;
  if (Date.now() - meeting.botCheckedAt < 3000) return;
  meeting.botCheckedAt = Date.now();
  try {
    const state = await getBotState(meeting.botId);
    if (meeting.status === 'joining') {
      if (state.waiting) meeting.statusText = 'Quicken is asking to join. Click “Admit” in your call.';
      else if (state.inCall) meeting.statusText = 'Quicken is in the call and starting up…';
    }
    if (state.gone) {
      if (meeting.status === 'joining') { meeting.status = 'failed'; meeting.statusText = state.reason || 'Quicken could not join the call.'; }
      else {
        // Everyone hung up, so the bot left by itself. Nobody has to press End: show "Wrapping up" and write the notes.
        if (!meeting.endRequested) console.log('[quicken] the call ended; writing notes');
        meeting.endRequested = true;
        void finish(meeting);
      }
    }
  } catch (error) { console.error('[quicken] bot status check failed:', error.message); }
}

const routes = {
  'GET /api/config': () => ({ needsCode: Boolean(INVITE_CODE), openai: hasKey(), recall: hasRecall(), publicUrl: /^https:/.test(PUBLIC_URL) }),

  'POST /api/meetings': async ({ body }) => {
    if (INVITE_CODE && !same(String(body.code || '').trim().toLowerCase(), INVITE_CODE.trim().toLowerCase())) throw problem(403, 'That invite code is not right.');
    if (!hasKey()) throw problem(503, 'The server has no OpenAI key.');
    const preview = body.preview === true;
    if (!preview && !hasRecall()) throw problem(503, 'The server has no Recall key, so Quicken cannot join calls yet.');
    if (!preview && !validMeetingUrl(body.meetingUrl)) throw problem(400, 'Paste a Google Meet, Zoom or Teams meeting link.');
    if (!String(body.goal || '').trim()) throw problem(400, 'Say what the meeting is for.');
    if ([...meetings.values()].filter(m => m.status === 'joining' || m.status === 'live').length >= MAX_LIVE) throw problem(429, 'Quicken is busy in other meetings. Try again shortly.');

    const config = { goal: String(body.goal).trim().slice(0, 300), minutes: Math.min(240, Math.max(1, Number(body.minutes) || 30)), agenda: parseAgenda(String(body.agendaText || '').slice(0, 4000)).slice(0, 20) };
    const meeting = {
      id: token(), viewKey: token(), botKey: token(), config, moderator: new Moderator(config, ask),
      status: 'joining', statusText: preview ? 'Preview: open the Quicken tab.' : 'Quicken is on its way to the call…',
      botId: '', botCheckedAt: 0, startedAt: Date.now(), timeZone: String(body.timeZone || '').slice(0, 64), agendaLine: '', lastLine: '', endRequested: false, notes: null, markdown: ''
    };
    const botUrl = `${PUBLIC_URL}/bot?m=${meeting.id}&k=${meeting.botKey}`;
    if (!preview) meeting.botId = await createBot({ meetingUrl: body.meetingUrl, pageUrl: botUrl, minutes: config.minutes });
    meetings.set(meeting.id, meeting);
    return { id: meeting.id, key: meeting.viewKey, ...(preview ? { previewUrl: botUrl + '&preview=1' } : {}) };
  },

  // The person who started the meeting
  'GET /api/meetings/:id': async ({ meeting }) => {
    await refreshBot(meeting);
    return {
      status: meeting.status, statusText: meeting.statusText, goal: meeting.config.goal, minutes: meeting.config.minutes,
      agenda: meeting.config.agenda, agendaIndex: meeting.moderator.agendaIndex, startedAt: meeting.startedAt,
      lastLine: meeting.lastLine, muted: meeting.moderator.muted, ending: meeting.endRequested, markdown: meeting.markdown, report: meeting.report ?? null
    };
  },
  'POST /api/meetings/:id/mute': ({ meeting, body }) => { meeting.moderator.muted = Boolean(body.muted); return {}; },
  'POST /api/meetings/:id/end': async ({ meeting }) => {
    meeting.endRequested = true;
    // If the bot page never came up there is nobody to speak a recap: wrap up here.
    if (meeting.status === 'joining') { if (meeting.botId) await leaveCall(meeting.botId).catch(() => {}); await finish(meeting); }
    return {};
  },

  // The page inside the meeting bot
  'GET /api/bot/:id': ({ meeting }) => {
    if (meeting.status === 'joining') {
      meeting.status = 'live';
      meeting.statusText = '';
      meeting.startedAt = meeting.moderator.startedAt = Date.now();
    }
    return { config: meeting.config, startedAt: meeting.startedAt, ended: meeting.status === 'ended' };
  },
  'POST /api/bot/:id/secret': async () => ({ value: await realtimeSecret() }),
  'POST /api/bot/:id/heard': async ({ meeting, body }) => {
    const text = String(body.text || '').slice(0, 2000);
    meeting.moderator.heard(text);
    // "Quicken, leave the call": skip the usual check and go.
    if (!meeting.endRequested && askedToLeave(text)) {
      meeting.endRequested = true;
      console.log('[quicken] asked to leave the call');
      return { say: null, leave: LEAVING_LINE, agendaIndex: meeting.moderator.agendaIndex };
    }
    // "Hey Quicken, …": answer the question instead of running the usual check.
    const question = meeting.moderator.addressed(text);
    if (question !== null) {
      let answer = null;
      if (question && !meeting.moderator.muted) {
        try { answer = await meeting.moderator.answer(question); }
        catch (error) { console.error('[quicken] answer failed:', error.message); answer = "Sorry, I couldn't work that out just now."; }
      }
      return { say: answer, kind: 'answer', agendaIndex: meeting.moderator.agendaIndex };
    }
    let say = null;
    try { say = await meeting.moderator.consider(); } catch (error) { console.error('[quicken] live check failed:', error.message); }
    return { say, agendaIndex: meeting.moderator.agendaIndex };
  },
  'POST /api/bot/:id/spoke': ({ meeting, body }) => {
    const text = String(body.text || '').slice(0, 2000);
    meeting.moderator.spoke(text, { steering: body.kind === 'steer' });
    meeting.lastLine = text;
    return {};
  },
  'GET /api/bot/:id/poll': ({ meeting }) => ({ end: meeting.endRequested, muted: meeting.moderator.muted, agendaIndex: meeting.moderator.agendaIndex }),
  'POST /api/bot/:id/end': async ({ meeting }) => {
    meeting.endRequested = true;
    if (!meeting.notes) { try { meeting.notes = await meeting.moderator.finish(); } catch (error) { console.error('[quicken] notes failed:', error.message); meeting.moderator.ended = true; } }
    return { recap: meeting.notes?.recap || "That's the end of the meeting. Thanks, everyone." };
  },
  'POST /api/bot/:id/finished': async ({ meeting }) => {
    // Hang up first: writing the notes can take several seconds and nobody should wait on a silent bot.
    if (meeting.botId) await leaveCall(meeting.botId).catch(error => console.error('[quicken] leave failed:', error.message));
    await finish(meeting);
    return {};
  }
};

function problem(status, message) { return Object.assign(new Error(message), { status }); }

async function readBody(request) {
  let raw = '';
  for await (const chunk of request) { raw += chunk; if (raw.length > 64_000) throw problem(413, 'Too much data.'); }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw problem(400, 'Bad request.'); }
}

function match(method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const key of Object.keys(routes)) {
    const [routeMethod, routePath] = key.split(' ');
    const routeParts = routePath.split('/').filter(Boolean);
    if (routeMethod !== method || routeParts.length !== parts.length) continue;
    let id = '';
    if (routeParts.every((part, i) => part === ':id' ? (id = parts[i], true) : part === parts[i])) return { handler: routes[key], id, forBot: routeParts[1] === 'bot' };
  }
  return null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

async function serveFile(response, pathname) {
  const dist = path.join(root, 'dist');
  let file = path.normalize(path.join(dist, pathname));
  if (!file.startsWith(dist) || !path.extname(file)) file = path.join(dist, 'index.html'); // "/" and "/bot" are the same app
  try {
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    response.end(data);
  } catch { response.writeHead(404).end('Not found'); }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveFile(response, url.pathname);
  try {
    const found = match(request.method, url.pathname);
    if (!found) throw problem(404, 'Not found.');
    let meeting;
    if (found.id) {
      meeting = meetings.get(found.id);
      const key = url.searchParams.get('k') || '';
      if (!meeting || !same(key, found.forBot ? meeting.botKey : meeting.viewKey)) throw problem(404, 'Meeting not found.');
    }
    const body = request.method === 'POST' ? await readBody(request) : {};
    const result = await found.handler({ body, meeting });
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result ?? {}));
  } catch (error) {
    if (!error.status) console.error('[quicken]', error);
    response.writeHead(error.status || 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.status ? error.message : 'Something went wrong on the server.' }));
  }
});

// Keep an eye on every bot from here, so a call that simply ends still gets its notes
// even if the person who sent Quicken has closed the page.
setInterval(() => { for (const meeting of meetings.values()) void refreshBot(meeting).catch(() => {}); }, 3000).unref();

server.listen(PORT, () => {
  console.log(`Quicken is running at ${PUBLIC_URL}`);
  console.log(`  OpenAI key: ${hasKey() ? 'found' : 'MISSING (set OPENAI_API_KEY)'}`);
  console.log(`  Recall key: ${hasRecall() ? 'found' : 'MISSING (set RECALL_API_KEY) - only the in-browser preview will work'}`);
  if (INVITE_CODE) console.log(`  Invite code: ${INVITE_CODE}`);
});

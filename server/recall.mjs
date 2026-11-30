// Recall.ai puts Quicken in the call as its own participant. The bot shows one of our
// web pages as its camera; the page hears the meeting and whatever it plays is spoken.

const base = () => `https://${process.env.RECALL_REGION || 'us-west-2'}.recall.ai/api/v1`;

export const hasRecall = () => Boolean(process.env.RECALL_API_KEY);

const MEETING_HOSTS = ['meet.google.com', 'zoom.us', 'zoom.com', 'teams.microsoft.com', 'teams.live.com'];
export function validMeetingUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && !url.username && MEETING_HOSTS.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
  } catch { return false; }
}

async function recall(method, path, body) {
  const response = await fetch(base() + path, {
    method,
    headers: { Authorization: `Token ${process.env.RECALL_API_KEY}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.detail || data.message || Object.values(data).flat().find(value => typeof value === 'string') || '';
    throw Object.assign(new Error(response.status === 507 ? 'No meeting bot is free right now. Try again in a minute.' : `The meeting-bot service refused (${response.status}). ${detail}`.trim()), { status: 502 });
  }
  return data;
}

/** Send the bot to the call. Returns its id. */
export async function createBot({ meetingUrl, pageUrl, minutes }) {
  const bot = await recall('POST', '/bot/', {
    meeting_url: meetingUrl,
    bot_name: 'Quicken',
    // The page runs a live audio connection, which needs more than the default quarter of a CPU.
    variant: { google_meet: 'web_4_core', zoom: 'web_4_core', microsoft_teams: 'web_4_core' },
    output_media: { camera: { kind: 'webpage', config: { url: pageUrl } } },
    automatic_leave: { waiting_room_timeout: 600, noone_joined_timeout: 600, in_call_not_recording_timeout: Math.max(3600, minutes * 60 + 1800) }
  });
  return bot.id;
}

/** Where the bot is: waiting to be let in, in the call, or gone. */
export async function getBotState(id) {
  const bot = await recall('GET', `/bot/${encodeURIComponent(id)}/`);
  const last = (bot.status_changes || []).at(-1) || {};
  const code = String(last.code || '');
  const gone = ['call_ended', 'done', 'fatal'].includes(code);
  return {
    waiting: code === 'in_waiting_room',
    inCall: code.startsWith('in_call') || code.startsWith('recording_permission'),
    gone,
    reason: gone ? (last.message || (last.sub_code ? `Quicken left the call (${String(last.sub_code).replace(/_/g, ' ')}).` : '')) : ''
  };
}

export async function leaveCall(id) {
  await recall('POST', `/bot/${encodeURIComponent(id)}/leave_call/`);
}

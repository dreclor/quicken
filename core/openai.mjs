// The only place Quicken talks to OpenAI from the main process.
// The API key never reaches a window: windows get a short-lived Realtime secret.

export const MODELS = {
  voice: process.env.QUICKEN_VOICE_MODEL || 'gpt-realtime-2.1',
  transcribe: process.env.QUICKEN_TRANSCRIBE_MODEL || 'gpt-transcribe',
  live: process.env.QUICKEN_LIVE_MODEL || 'gpt-6-luna',
  notes: process.env.QUICKEN_NOTES_MODEL || 'gpt-6.2-astra'
};
export const VOICE = process.env.QUICKEN_VOICE || 'marin';

const VOICE_INSTRUCTIONS =
  'You are the voice of Quicken, a friendly, calm meeting moderator. ' +
  'You only ever read out the exact line you are given, in a warm, clear, brisk voice. ' +
  'Never add, answer, or comment on anything you hear.';

function key() {
  const value = process.env.OPENAI_API_KEY;
  if (!value) throw new Error('No OpenAI key is set.');
  return value;
}

async function post(path, body, timeoutMs) {
  const response = await fetch('https://api.openai.com/v1' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`OpenAI ${path} failed (${response.status}): ${data.error?.message || 'unknown error'}`);
  return data;
}

export function hasKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}

/** True when OpenAI accepts this key. */
export async function keyWorks(candidate) {
  const response = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + candidate }, signal: AbortSignal.timeout(15_000) });
  return response.ok;
}

/** The Realtime session Quicken listens and speaks through. It never replies on its own. */
export function realtimeSession() {
  return {
    type: 'realtime',
    model: MODELS.voice,
    instructions: VOICE_INSTRUCTIONS,
    output_modalities: ['audio'],
    audio: {
      input: {
        transcription: { model: MODELS.transcribe, language: process.env.QUICKEN_LANGUAGE || 'en', prompt: 'A work meeting moderated by an assistant called Quicken.' },
        // 'high' ends a turn about a second after someone stops; the default waited up to 3.5 s after a statement.
        turn_detection: { type: 'semantic_vad', eagerness: 'high', create_response: false, interrupt_response: false }
      },
      output: { voice: VOICE }
    }
  };
}

/** A short-lived secret a window can use to open the Realtime connection. */
export async function realtimeSecret() {
  const data = await post('/realtime/client_secrets', { session: realtimeSession() }, 20_000);
  return data.value;
}

/** One structured-output call. Returns the parsed JSON object. */
export async function askJson({ model, instructions, input, schema, maxTokens = 400, fast = true, timeoutMs = 30_000 }) {
  const data = await post('/responses', {
    model,
    instructions,
    input,
    store: false,
    max_output_tokens: maxTokens,
    ...(fast ? { reasoning: { effort: 'none' } } : {}),
    text: { format: { type: 'json_schema', name: 'quicken', strict: true, schema } }
  }, timeoutMs);
  const text = (data.output || [])
    .filter(item => item.type === 'message')
    .flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text')
    .map(part => part.text)
    .join('');
  if (data.status !== 'completed' || !text) throw new Error(`OpenAI reply was ${data.status || 'empty'}`);
  return JSON.parse(text);
}

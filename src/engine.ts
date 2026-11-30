// Quicken's ears and voice: one OpenAI Realtime connection that transcribes what it
// hears and reads aloud only the exact lines it is handed. It never answers by itself.
//
// The connection is the same everywhere. What differs is the audio around it (the "rig"):
//
//   botRig      Runs inside the meeting bot. The page's microphone IS the meeting, and
//               whatever the page plays is spoken into the meeting.
//   desktopRig  Runs in the Mac app. Hears your microphone (plus the call, with BlackHole)
//               and plays the voice to you (and into the call, with BlackHole).
//
// While Quicken talks its ears are closed, so it never hears or interrupts itself.

export type Status = 'connecting' | 'listening' | 'speaking' | 'reconnecting' | 'stopped';

export interface Rig {
  /** The single audio track sent to the model. */
  input: MediaStreamTrack;
  setEars(open: boolean): void;
  /** Called with Quicken's voice stream each time a connection is made. */
  playVoice(stream: MediaStream): void;
  stop(): void;
}

interface Options {
  rig: Rig;
  getSecret(): Promise<string>;
  onStatus(status: Status): void;
  onHeard(text: string): void;
}

const CALLS_URL = 'https://api.openai.com/v1/realtime/calls';

/** Inside the meeting bot: no mixing needed. */
export async function botRig(): Promise<Rig> {
  const meeting = await navigator.mediaDevices.getUserMedia({ audio: true });
  const input = meeting.getAudioTracks()[0];
  const speaker = new Audio();
  speaker.autoplay = true;
  return {
    input,
    setEars: open => { input.enabled = open; },
    playVoice: stream => { speaker.srcObject = stream; void speaker.play().catch(() => {}); },
    stop: () => { meeting.getTracks().forEach(track => track.stop()); speaker.pause(); speaker.srcObject = null; }
  };
}

/** In the Mac app. With BlackHole installed it also hears the call and speaks into it. */
export async function desktopRig(micId: string, onWarning: (message: string) => void): Promise<Rig> {
  const ctx = new AudioContext();
  await ctx.resume();
  const toModel = ctx.createMediaStreamDestination();
  const toCall = ctx.createMediaStreamDestination();
  const ears = ctx.createGain();
  ears.connect(toModel);
  const streams: MediaStream[] = [];
  const elements: HTMLAudioElement[] = [];
  let voice: MediaStreamAudioSourceNode | null = null;

  const mic = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: micId ? { exact: micId } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: true }
  });
  streams.push(mic);
  const micSource = ctx.createMediaStreamSource(mic);
  micSource.connect(ears);
  micSource.connect(toCall);

  const outputs = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'audiooutput');
  const blackhole = outputs.find(device => /blackhole/i.test(device.label));
  if (blackhole) {
    // Headphone mode. The other people on the call are this Mac's audio output...
    try {
      const system = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      system.getVideoTracks().forEach(track => { track.stop(); system.removeTrack(track); });
      if (!system.getAudioTracks().length) throw new Error('no audio track');
      streams.push(system);
      ctx.createMediaStreamSource(system).connect(ears);
    } catch {
      onWarning("Can't hear the call. Allow Screen & System Audio Recording for Quicken in System Settings, then reopen Quicken.");
    }
    // ...and your microphone plus Quicken's voice go into the call through BlackHole.
    const toCallElement = new Audio();
    toCallElement.srcObject = toCall.stream;
    await toCallElement.setSinkId(blackhole.deviceId);
    await toCallElement.play();
    elements.push(toCallElement);
  }
  // Otherwise speaker mode: Quicken talks through the speakers, and the microphone alone
  // hears the room and the call, and carries Quicken's voice to the other side.

  return {
    input: toModel.stream.getAudioTracks()[0],
    setEars: open => { ears.gain.value = open ? 1 : 0; },
    playVoice: stream => {
      // Chromium only feeds a remote WebRTC stream into Web Audio once an element is consuming it.
      const keepAlive = new Audio();
      keepAlive.muted = true;
      keepAlive.srcObject = stream;
      void keepAlive.play().catch(() => {});
      elements.push(keepAlive);
      voice?.disconnect();
      voice = ctx.createMediaStreamSource(stream);
      voice.connect(toCall);          // into the call (BlackHole)
      voice.connect(ctx.destination); // to you
    },
    stop: () => {
      streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
      elements.forEach(element => { element.pause(); element.srcObject = null; });
      void ctx.close();
    }
  };
}

export class Engine {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private stopped = false;
  private reconnecting = false;
  private queue: Promise<unknown> = Promise.resolve();
  private finishSpeaking: ((ok: boolean) => void) | null = null;
  private ready: Promise<void> = Promise.resolve();

  constructor(private options: Options) {}

  async start() {
    this.options.onStatus('connecting');
    await this.connect();
  }

  private async connect() {
    const secret = await this.options.getSecret();
    const pc = new RTCPeerConnection();
    const dc = pc.createDataChannel('oai-events');
    this.pc = pc;
    this.dc = dc;
    pc.addTrack(this.options.rig.input, new MediaStream([this.options.rig.input]));
    pc.ontrack = event => this.options.rig.playVoice(event.streams[0]);

    this.ready = new Promise<void>((resolve, reject) => {
      dc.addEventListener('open', () => { this.options.onStatus('listening'); resolve(); });
      dc.addEventListener('error', () => reject(new Error('Realtime channel failed')));
    });
    this.ready.catch(() => {});
    dc.addEventListener('message', event => this.onEvent(JSON.parse(event.data)));
    pc.addEventListener('connectionstatechange', () => {
      if (pc !== this.pc || this.stopped) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') void this.reconnect();
    });
    // OpenAI ends a Realtime session after 60 minutes; the channel closing is the cue to reconnect.
    dc.addEventListener('close', () => { if (pc === this.pc && !this.stopped) void this.reconnect(); });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const response = await fetch(CALLS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/sdp' },
      body: offer.sdp
    });
    if (!response.ok) throw new Error(`Realtime connection refused (${response.status})`);
    await pc.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    await this.ready;
  }

  private async reconnect() {
    if (this.reconnecting || this.stopped) return;
    this.reconnecting = true;
    this.options.onStatus('reconnecting');
    this.finishSpeaking?.(false);
    this.pc?.close();
    for (let attempt = 0; !this.stopped; attempt++) {
      try { await this.connect(); break; } catch { await new Promise(resolve => setTimeout(resolve, Math.min(8000, 1000 * 2 ** attempt))); }
    }
    this.reconnecting = false;
  }

  private onEvent(event: { type: string; transcript?: string; response?: { status?: string }; error?: { message?: string } }) {
    switch (event.type) {
      case 'conversation.item.input_audio_transcription.completed':
        if (event.transcript?.trim()) this.options.onHeard(event.transcript.trim());
        break;
      case 'output_audio_buffer.stopped':
        this.finishSpeaking?.(true);
        break;
      case 'output_audio_buffer.cleared':
        this.finishSpeaking?.(false);
        break;
      case 'response.done':
        if (event.response?.status && event.response.status !== 'completed') this.finishSpeaking?.(false);
        break;
      case 'error':
        console.warn('[quicken] realtime error:', event.error?.message);
        break;
    }
  }

  /** Say one line out loud. Resolves true once it has been fully spoken. */
  speak(text: string): Promise<boolean> {
    const run = async () => {
      if (this.stopped) return false;
      try { await this.ready; } catch { return false; }
      if (this.dc?.readyState !== 'open') return false;
      this.options.onStatus('speaking');
      this.options.rig.setEars(false);
      const spoken = new Promise<boolean>(resolve => {
        const limit = setTimeout(() => this.finishSpeaking?.(false), 12_000 + text.length * 90);
        this.finishSpeaking = ok => { clearTimeout(limit); this.finishSpeaking = null; resolve(ok); };
      });
      this.dc.send(JSON.stringify({
        type: 'response.create',
        response: {
          conversation: 'none',
          input: [],
          instructions: `Read this line out loud exactly as written, then stop. Do not add anything.\n\n${text}`
        }
      }));
      const ok = await spoken;
      await new Promise(resolve => setTimeout(resolve, 350));
      this.options.rig.setEars(true);
      if (!this.stopped && this.dc?.readyState === 'open') this.options.onStatus('listening');
      return ok;
    };
    const result = this.queue.then(run, run);
    this.queue = result;
    return result;
  }

  stop() {
    this.stopped = true;
    this.finishSpeaking?.(false);
    this.pc?.close();
    this.options.rig.stop();
    this.options.onStatus('stopped');
  }
}

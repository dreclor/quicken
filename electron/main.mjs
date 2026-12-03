import { app, BrowserWindow, desktopCapturer, ipcMain, safeStorage, screen, session, shell, systemPreferences } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, askJson, hasKey, keyWorks, realtimeSecret } from '../core/openai.mjs';
import { Moderator, notesMarkdown, notesReport, parseAgenda } from '../core/moderator.mjs';
import { loadEnv } from '../core/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
loadEnv(root);

let setupWindow = null;
let chickenWindow = null;
let meeting = null; // { config, moderator, micId, startedAt, notes }

const page = hash => ({ file: path.join(root, 'dist', 'index.html'), hash });
const webPreferences = { preload: path.join(here, 'preload.cjs'), backgroundThrottling: false };

function openSetup() {
  setupWindow = new BrowserWindow({ width: 560, height: 720, minWidth: 480, minHeight: 600, title: 'Quicken', backgroundColor: '#fffaf2', webPreferences });
  const { file, hash } = page('setup');
  setupWindow.loadFile(file, { hash });
  setupWindow.on('closed', () => { setupWindow = null; if (!chickenWindow) app.quit(); });
}

function openChicken() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 300, height = 340;
  chickenWindow = new BrowserWindow({
    width, height, x: area.x + area.width - width - 24, y: area.y + area.height - height - 24,
    frame: false, transparent: true, resizable: false, hasShadow: false, alwaysOnTop: true,
    fullscreenable: false, skipTaskbar: true, title: 'Quicken', webPreferences
  });
  chickenWindow.setAlwaysOnTop(true, 'floating');
  chickenWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const { file, hash } = page('chicken');
  chickenWindow.loadFile(file, { hash });
  chickenWindow.on('closed', () => { chickenWindow = null; });
}

function ask({ kind, instructions, input, schema }) {
  return kind === 'notes'
    ? askJson({ model: MODELS.notes, instructions, input, schema, maxTokens: 6000, fast: false, timeoutMs: 90_000 })
    : askJson({ model: MODELS.live, instructions, input, schema, maxTokens: kind === 'answer' ? 300 : 200, fast: true, timeoutMs: 15_000 });
}

function pushState() {
  if (!meeting || !chickenWindow) return;
  chickenWindow.webContents.send('quicken:state', { agendaIndex: meeting.moderator.agendaIndex });
}

async function saveNotes() {
  const { config, moderator, startedAt } = meeting;
  const notes = meeting.notes || { recap: '', summary: 'Notes could not be generated; the transcript is below.', decisions: [], actions: [], openQuestions: [] };
  const endedAt = Date.now();
  const markdown = notesMarkdown(config, notes, moderator.transcript, startedAt, endedAt);
  const report = notesReport(config, notes, moderator.transcript, startedAt, endedAt);
  const folder = path.join(os.homedir(), 'Documents', 'Quicken');
  const stamp = new Date(startedAt).toLocaleString('sv').slice(0, 16).replace(':', '');
  const slug = (config.goal || 'meeting').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'meeting';
  const file = path.join(folder, `${stamp} ${slug}.md`);
  await mkdir(folder, { recursive: true });
  await writeFile(file, markdown);
  return { file, markdown, report };
}

// A key pasted into the setup screen is kept encrypted with the Mac's keychain.
const keyFile = () => path.join(app.getPath('userData'), 'openai-key');
const LINKS = {
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  systemAudio: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  blackhole: 'https://existential.audio/blackhole/',
  openaiKeys: 'https://platform.openai.com/api-keys'
};

app.whenReady().then(async () => {
  // Key order: the shell or .env, then one pasted into the setup screen, then one bundled into the app.
  if (!hasKey()) {
    try { process.env.OPENAI_API_KEY = safeStorage.decryptString(await readFile(keyFile())); } catch { /* none saved yet */ }
  }
  if (!hasKey()) {
    try { process.env.OPENAI_API_KEY = JSON.parse(await readFile(path.join(here, 'bundled-key.json'), 'utf8')).openaiKey || ''; } catch { /* none bundled */ }
  }
  // System audio (the other people on the call) reaches the app through getDisplayMedia.
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      callback(sources[0] ? { video: sources[0], audio: 'loopback' } : null);
    } catch { callback(null); }
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(true));
  session.defaultSession.setPermissionCheckHandler(() => true);
  if (process.platform === 'darwin') await systemPreferences.askForMediaAccess('microphone').catch(() => false);

  ipcMain.handle('quicken:status', () => ({ hasKey: hasKey(), models: MODELS }));

  const start = input => {
    if (meeting) throw new Error('A meeting is already running.');
    const config = {
      goal: String(input.goal || '').trim(),
      minutes: Math.min(240, Math.max(1, Number(input.minutes) || 30)),
      agenda: parseAgenda(input.agendaText)
    };
    meeting = { config, moderator: new Moderator(config, ask), micId: input.micId || '', startedAt: Date.now(), notes: null };
    openChicken();
    setupWindow?.hide();
  };
  ipcMain.handle('quicken:start', (_event, input) => start(input));

  ipcMain.handle('quicken:meeting', () => meeting && {
    config: meeting.config, micId: meeting.micId, startedAt: meeting.startedAt
  });

  ipcMain.handle('quicken:secret', () => realtimeSecret());

  ipcMain.handle('quicken:heard', async (_event, text) => {
    if (!meeting) return;
    const current = meeting;
    current.moderator.heard(text);
    console.log('[heard]', text);
    try {
      // "Hey Quicken, …": answer the question instead of running the usual check.
      const question = current.moderator.addressed(text);
      if (question !== null) {
        const answer = question && !current.moderator.muted ? await current.moderator.answer(question) : null;
        if (answer) console.log('[answer]', answer);
        if (answer && meeting === current) chickenWindow?.webContents.send('quicken:say', { text: answer, kind: 'answer' });
        return;
      }
      const say = await current.moderator.consider();
      pushState();
      if (say) console.log('[steer]', say);
      if (say && meeting === current) chickenWindow?.webContents.send('quicken:say', { text: say, kind: 'steer' });
    } catch (error) {
      console.error('[quicken] live check failed:', error.message);
    }
  });

  ipcMain.handle('quicken:spoke', (_event, { text, kind }) => {
    console.log('[spoke]', kind, text);
    meeting?.moderator.spoke(text, { steering: kind === 'steer' });
  });

  ipcMain.handle('quicken:mute', (_event, muted) => { if (meeting) meeting.moderator.muted = Boolean(muted); });

  // End of meeting, step 1: write the notes and hand back the recap for Quicken to say.
  ipcMain.handle('quicken:end', async () => {
    if (!meeting) return { recap: '' };
    try {
      meeting.notes = await meeting.moderator.finish();
    } catch (error) {
      console.error('[quicken] notes failed:', error.message);
      meeting.moderator.ended = true;
    }
    return { recap: meeting.notes?.recap || "That's the end of the meeting. Thanks, everyone." };
  });

  // Step 2, after the recap has been spoken: save, close the chicken, show the notes.
  ipcMain.handle('quicken:finished', async () => {
    if (!meeting) return;
    let result;
    try { result = await saveNotes(); } catch (error) { result = { file: '', markdown: 'Notes could not be saved: ' + error.message }; }
    meeting = null;
    chickenWindow?.close();
    if (!setupWindow) openSetup(); else setupWindow.show();
    const send = () => setupWindow?.webContents.send('quicken:notes', result);
    if (setupWindow.webContents.isLoading()) setupWindow.webContents.once('did-finish-load', send); else send();
  });

  ipcMain.handle('quicken:reveal', (_event, file) => { if (file) shell.showItemInFolder(file); });
  ipcMain.handle('quicken:open', (_event, name) => { if (LINKS[name]) return shell.openExternal(LINKS[name]); });
  ipcMain.handle('quicken:save-key', async (_event, value) => {
    const candidate = String(value || '').trim();
    if (!candidate || !(await keyWorks(candidate).catch(() => false))) return false;
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeFile(keyFile(), safeStorage.encryptString(candidate), { mode: 0o600 });
    process.env.OPENAI_API_KEY = candidate;
    return true;
  });

  openSetup();

  // Development aids: QUICKEN_SHOTS=<folder> saves a picture of each window every 2 seconds;
  // QUICKEN_AUTOSTART=<goal> starts a meeting straight away; QUICKEN_AUTOEND=<seconds> then ends it.
  if (process.env.QUICKEN_SHOTS) {
    setInterval(() => {
      for (const [name, win] of [['setup', setupWindow], ['chicken', chickenWindow]]) {
        if (win?.isVisible()) win.webContents.capturePage().then(image => writeFile(path.join(process.env.QUICKEN_SHOTS, name + '.png'), image.toPNG())).catch(() => {});
      }
    }, 2000);
  }
  if (process.env.QUICKEN_AUTOSTART) {
    setTimeout(() => start({ goal: process.env.QUICKEN_AUTOSTART, minutes: 30, agendaText: process.env.QUICKEN_AUTOSTART_AGENDA || '', micId: '' }), 4000);
    if (process.env.QUICKEN_AUTOEND) {
      setTimeout(() => chickenWindow?.webContents.executeJavaScript("document.querySelector('button.primary').click()"), 4000 + Number(process.env.QUICKEN_AUTOEND) * 1000);
    }
  }
});

app.on('window-all-closed', () => app.quit());

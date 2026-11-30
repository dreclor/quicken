const { contextBridge, ipcRenderer } = require('electron');

const call = channel => (...args) => ipcRenderer.invoke(channel, ...args);
const on = channel => handler => {
  const listener = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('quicken', {
  status: call('quicken:status'),
  start: call('quicken:start'),
  meeting: call('quicken:meeting'),
  secret: call('quicken:secret'),
  heard: call('quicken:heard'),
  spoke: call('quicken:spoke'),
  mute: call('quicken:mute'),
  end: call('quicken:end'),
  finished: call('quicken:finished'),
  reveal: call('quicken:reveal'),
  open: call('quicken:open'),
  saveKey: call('quicken:save-key'),
  onSay: on('quicken:say'),
  onState: on('quicken:state'),
  onNotes: on('quicken:notes')
});

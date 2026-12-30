const { contextBridge, ipcRenderer } = require('electron')
const api = { onStatus: (f) => ipcRenderer.on('status', (_, s) => f(s)), onAsk: (f) => ipcRenderer.on('fc-ask', (_, q) => f(q)), onInstall: (f) => ipcRenderer.on('fc-install', (_, s) => f(s)) }
for (const n of [
  'browser',
  'localFile',
  'localLab',
  'github',
  'changes',
  'problem',
  'openEditor',
  'connectionHint',
  'integrations',
  'report',
  'projectSources',
  'registry',
  'insertDocument',
  'saveMemory',
  'project',
  'storageInfo',
  'lookForUpdate',
  'installUpdate',
  'stats',
  'doctor',
  'limits',
  'modelList',
  'nameModels',
  'addModel',
  'answer',
  'suggestModels',
  'findModel',
  'installModel',
  'stopInstall',
  'removeModel',
  'openBackups',
  'verifyBackup',
  'backup',
  'init',
  'notifications',
  'openMemory',
  'voice',
  'voiceSet',
  'voiceGet',
  'voiceCancel',
  'voiceSample',
  'voiceTest',
  'voiceTeach',
  'voiceRemove',
  'phone',
  'phoneSet',
  'phonePair',
  'phonePairStop',
  'phoneDrop',
  'phoneOpen',
  'looks',
  'look',
  'notificationTest',
  'overlay',
  'more',
  'area',
  'projectSettings',
  'find',
  'card',
  'say',
  'retry',
  'preferences',
  'level',
  'change',
  'unload',
  'load',
  'source',
  'copy',
  'folder',
  'create',
  'reference',
  'verify',
])
  api[n] = (...a) => ipcRenderer.invoke(n, ...a)
api.onMemory = (f) => ipcRenderer.on('fc-memory', (_, m) => f(m))
api.onAlert = (f) => ipcRenderer.on('fc-alert', (_, kind) => f(kind))
api.onVoice = (f) => ipcRenderer.on('fc-voice', (_, s) => f(s))
api.onVoiceLevel = (f) => ipcRenderer.on('fc-voice-level', (_, n) => f(n))
api.onBrowser = (f) => ipcRenderer.on('fc-browser', (_, s) => f(s))
api.onProject = (f) => ipcRenderer.on('project', (_, id) => f(id))
api.onMore = (f) => ipcRenderer.on('fc-more', (_, id) => f(id))
api.onBehind = (f) => ipcRenderer.on('fc-behind', (_, s) => f(s))
api.onPanel = (f) => ipcRenderer.on('fc-panel', (_, which) => f(which))
contextBridge.exposeInMainWorld('desk', api)

ipcRenderer.on('fc-theme', (_, light) => document.documentElement.classList.toggle('light', light))

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('museAPI', {
  loadAccounts: () => ipcRenderer.invoke('accounts:load'),
  saveAccounts: (list) => ipcRenderer.invoke('accounts:save', list),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings, accountIds) =>
    ipcRenderer.invoke('settings:save', settings, accountIds),
  applyProxy: (proxy, accountIds) =>
    ipcRenderer.invoke('proxy:apply', proxy, accountIds),
  clearAccountData: (id) => ipcRenderer.invoke('account:clear-data', id),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  getVersion: () => ipcRenderer.invoke('app:version'),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
});

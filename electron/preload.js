const { contextBridge, ipcRenderer } = require('electron');

// The page gets exactly two capabilities: run a named storage operation, and hear that the window is closing.
contextBridge.exposeInMainWorld('inkwellHost', {
  call: (op, args) => ipcRenderer.invoke('inkwell', op, args),
  onClosing: cb => { ipcRenderer.on('inkwell-closing', () => cb()); },
});

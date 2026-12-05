import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';

// The only surface the renderer gets: a typed RPC call and an event subscription.
contextBridge.exposeInMainWorld('nova', {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke('nova:rpc', method, args),
  on: (listener: (event: unknown) => void) => {
    const handler = (_e: IpcRendererEvent, event: unknown) => listener(event);
    ipcRenderer.on('nova:event', handler);
    return () => ipcRenderer.off('nova:event', handler);
  },
  platform: process.platform,
});

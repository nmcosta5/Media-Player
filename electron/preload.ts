import { contextBridge, ipcRenderer } from "electron";

type MediaFile = { name: string; path: string; url: string };

contextBridge.exposeInMainWorld("merci", {
  openFiles: (): Promise<MediaFile[]> => ipcRenderer.invoke("media:open"),
  getLyrics: (input: {title:string;artist?:string;album?:string;duration?:number;filePath?:string}): Promise<{status:string;trackName?:string;artistName?:string;albumName?:string;duration?:number|null;plainLyrics?:string|null;syncedLyrics?:string|null;savedPath?:string;source?:string;message?:string;retryAfter?:number|null}> => ipcRenderer.invoke("lyrics:get", input),
  getMetadata: (filePath: string): Promise<{title:string|null;artist:string|null;album:string|null;year:number|null;artwork:string|null;duration:number|null;bitrate:number|null;genre?:string[];trackNo?:number|null;discNo?:number|null;replayGainTrackDb?:number|null;replayGainAlbumDb?:number|null}|null> => ipcRenderer.invoke("media:metadata", filePath),
  getArtwork: (input: {title:string;artist:string;album?:string}): Promise<{artwork:string|null;source:string}> => ipcRenderer.invoke("media:artwork", input),
  importPlaylist: (): Promise<MediaFile[]> => ipcRenderer.invoke("media:import-playlist"),
  openOne: (): Promise<MediaFile[]> => ipcRenderer.invoke("media:open-one"),
  openFolder: (): Promise<MediaFile[]> => ipcRenderer.invoke("media:open-folder"),
  restoreFiles: (paths: string[]): Promise<MediaFile[]> => ipcRenderer.invoke("media:restore-files", paths),
  findSubtitle: (filePath: string): Promise<{name:string;content:string;path:string}|null> => ipcRenderer.invoke("media:find-subtitle", filePath),
  saveSnapshot: (dataUrl: string, suggestedName: string): Promise<{canceled:boolean;filePath?:string}> => ipcRenderer.invoke("media:save-snapshot", dataUrl, suggestedName),
  setAlwaysOnTop: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke("window:always-on-top", enabled),
  openDefaultAppsSettings: (): Promise<boolean> => ipcRenderer.invoke("window:open-default-apps"),
  ready: (): void => ipcRenderer.send("renderer:ready"),
  onFolderUpdated: (callback: (update: {root:string;files:MediaFile[]}) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, update: {root:string;files:MediaFile[]}) => callback(update);
    ipcRenderer.on("media:folder-updated", listener);
    return () => ipcRenderer.removeListener("media:folder-updated", listener);
  },
  onOpenFiles: (callback: (files: MediaFile[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, files: MediaFile[]) => callback(files);
    ipcRenderer.on("media:open-args", listener);
    return () => ipcRenderer.removeListener("media:open-args", listener);
  },
  minimize: (): Promise<void> => ipcRenderer.invoke("window:minimize"),
  maximize: (): Promise<boolean> => ipcRenderer.invoke("window:maximize"),
  close: (): Promise<void> => ipcRenderer.invoke("window:close"),
  onMenu: (callback: (action: string) => void) => {
    const listeners = new Map<string, (_event: Electron.IpcRendererEvent) => void>();
    for (const action of ["open", "open-folder", "open-multiple", "play-pause", "stop", "fullscreen"]) {
      const listener = () => callback(action);
      listeners.set(action, listener);
      ipcRenderer.on("menu:" + action, listener);
    }
    return () => {
      for (const [action, listener] of listeners) {
        ipcRenderer.removeListener("menu:" + action, listener);
      }
    };
  }
});
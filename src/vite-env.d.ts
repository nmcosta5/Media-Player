/// <reference types="vite/client" />

type MediaFile = { name: string; path: string; url: string };

declare global {
  interface Window {
    merci?: {
      openFiles: () => Promise<MediaFile[]>;
      getLyrics: (input: {title:string;artist?:string;album?:string;duration?:number;filePath?:string}) => Promise<{status:string;trackName?:string;artistName?:string;albumName?:string;duration?:number|null;plainLyrics?:string|null;syncedLyrics?:string|null;savedPath?:string;source?:string;message?:string;retryAfter?:number|null}>;
      getMetadata: (filePath: string) => Promise<{title:string|null;artist:string|null;album:string|null;year:number|null;artwork:string|null;duration:number|null;bitrate:number|null;genre?:string[];trackNo?:number|null;discNo?:number|null;replayGainTrackDb?:number|null;replayGainAlbumDb?:number|null}|null>;
      getArtwork: (input: {title:string;artist:string;album?:string}) => Promise<{artwork:string|null;source:string}>;
      importPlaylist?: () => Promise<MediaFile[]>;
      openOne: () => Promise<MediaFile[]>;
      openFolder: () => Promise<MediaFile[]>;
      restoreFiles: (paths: string[]) => Promise<MediaFile[]>;
      onFolderUpdated?: (callback: (update: {root:string;files:MediaFile[]}) => void) => () => void;
      findSubtitle: (filePath: string) => Promise<{name:string;content:string;path:string}|null>;
      saveSnapshot: (dataUrl: string, suggestedName: string) => Promise<{canceled:boolean;filePath?:string}>;
      setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
      openDefaultAppsSettings: () => Promise<boolean>;
      ready: () => void;
      onOpenFiles: (callback: (files: MediaFile[]) => void) => () => void;
      minimize: () => Promise<void>;
      maximize: () => Promise<boolean>;
      close: () => Promise<void>;
      onMenu: (callback: (action: string) => void) => () => void;
    };
  }
}

export {};
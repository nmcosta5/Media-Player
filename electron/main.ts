import { scoreLocalLyricsFilename } from "./localLyrics";
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { watch, type FSWatcher } from "node:fs";
import { createHash } from "node:crypto";
import { scoreReleaseGroupMatch } from "./musicArtwork";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readdir, readFile, stat, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const isDev = !app.isPackaged;
app.setName("Merci Player");
if (process.platform === "win32") app.setAppUserModelId("com.merciplayer.desktop");
let mainWindow: BrowserWindow | null = null;
let pendingOpenFiles: ReturnType<typeof asMediaFile>[] = [];
let rendererReady = false;
const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) app.quit();


function createWindow() {
  rendererReady = false;
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 760, minHeight: 560,
    backgroundColor: "#111814", title: "Merci Player",
    icon: path.join(__dirname, "../build/icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    },
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#17211b", symbolColor: "#d5e0d6", height: 58 }
  });
  if (isDev) mainWindow.loadURL("http://127.0.0.1:5173");
  else mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

const mediaExtensions = new Set(["mp4","mkv","avi","mov","webm","m4v","mpg","mpeg","wmv","ts","mp3","wav","flac","aac","ogg","m4a","wma","aiff","opus","png","jpg","jpeg","gif","webp","bmp","avif","svg"]);
const supportedMedia = (filePath: string) => mediaExtensions.has(path.extname(filePath).slice(1).toLowerCase());
const asMediaFile = (filePath: string) => ({ name: path.basename(filePath), path: filePath, url: pathToFileURL(filePath).href });
type WatchedFolder = { watcher: FSWatcher; timer?: NodeJS.Timeout };
const watchedFolders = new Map<string, WatchedFolder>();
const watchedFoldersFile = () => path.join(app.getPath("userData"), "watched-folders.json");
async function persistWatchedFolders() {
  try {
    await mkdir(path.dirname(watchedFoldersFile()), { recursive: true });
    await writeFile(watchedFoldersFile(), JSON.stringify([...watchedFolders.keys()], null, 2), "utf8");
  } catch { /* Watching remains available for the current session if persistence fails. */ }
}
function replayGainTag(native: unknown, kind: "track" | "album"): number | null {
  if (!native || typeof native !== "object") return null;
  const target = "replaygain_" + kind + "_gain";
  for (const group of Object.values(native as Record<string, unknown>)) {
    if (!Array.isArray(group)) continue;
    for (const rawTag of group) {
      if (!rawTag || typeof rawTag !== "object") continue;
      const tag = rawTag as { id?: unknown; description?: unknown; value?: unknown };
      const nested = tag.value && typeof tag.value === "object" ? tag.value as { description?: unknown; value?: unknown } : null;
      const descriptor = [tag.id, tag.description, nested?.description].map(value => String(value ?? "")).join(" ").toLowerCase().replace(/[\s-]+/g, "_");
      if (!descriptor.includes(target)) continue;
      const rawValue = nested?.value ?? tag.value;
      const candidates = Array.isArray(rawValue) ? rawValue : [rawValue];
      for (const candidate of candidates) {
        const match = String(candidate ?? "").match(/[-+]?\d+(?:\.\d+)?/);
        if (match) return Math.max(-24, Math.min(12, Number(match[0])));
      }
    }
  }
  return null;
}

function registerWatchedFolder(folderPath: string) {
  const root = path.resolve(folderPath);
  if (watchedFolders.has(root)) return true;
  try {
    const watcher = watch(root, { recursive: true }, () => {
      const entry = watchedFolders.get(root);
      if (!entry) return;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        void scanDirectory(root).then(files => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("media:folder-updated", { root, files });
        }).catch(() => { /* A temporarily unavailable folder is retried on its next filesystem event. */ });
      }, 750);
    });
    const entry: WatchedFolder = { watcher };
    watchedFolders.set(root, entry);
    watcher.on("error", () => {
      watcher.close();
      watchedFolders.delete(root);
      void persistWatchedFolders();
    });
    void persistWatchedFolders();
    return true;
  } catch {
    return false;
  }
}
async function restoreWatchedFolders() {
  try {
    const paths = JSON.parse(await readFile(watchedFoldersFile(), "utf8")) as unknown;
    if (!Array.isArray(paths)) return;
    for (const value of paths.slice(0, 50)) {
      if (typeof value !== "string" || value.length > 4096) continue;
      try { if ((await stat(value)).isDirectory()) registerWatchedFolder(value); } catch { /* Skip unavailable shares and removed folders. */ }
    }
  } catch { /* First launch has no watched folders yet. */ }
}
async function filesFromLaunchArgs(args: string[]) {
  const found: ReturnType<typeof asMediaFile>[] = [];
  for (const value of args) {
    if (!value || value.startsWith("-") || !supportedMedia(value)) continue;
    try {
      const candidate = path.resolve(value);
      if ((await stat(candidate)).isFile()) found.push(asMediaFile(candidate));
    } catch { /* Ignore switches, installer paths and files that no longer exist. */ }
  }
  return found;
}
function deliverPendingOpenFiles() {
  if (!rendererReady || !mainWindow || mainWindow.webContents.isLoadingMainFrame() || !pendingOpenFiles.length) return;
  const files = pendingOpenFiles.splice(0);
  mainWindow.webContents.send("media:open-args", files);
}
function queueOpenFiles(files: ReturnType<typeof asMediaFile>[]) {
  if (!files.length) return;
  pendingOpenFiles.push(...files);
  if (mainWindow && !mainWindow.webContents.isLoadingMainFrame()) deliverPendingOpenFiles();
}
if (singleInstanceLock) {
  app.on("second-instance", async (_event, commandLine) => {
    const files = await filesFromLaunchArgs(commandLine.slice(1));
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    queueOpenFiles(files);
  });
}


async function scanDirectory(root: string) {
  const found: ReturnType<typeof asMediaFile>[] = [];
  const pending = [root];
  const maxFiles = 12000;
  while (pending.length && found.length < maxFiles) {
    const current = pending.pop()!;
    let entries;
    try { entries = await readdir(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && entry.name !== "node_modules" && entry.name !== "$RECYCLE.BIN") pending.push(fullPath);
      } else if (entry.isFile() && supportedMedia(fullPath)) {
        found.push(asMediaFile(fullPath));
        if (found.length >= maxFiles) break;
      }
    }
  }
  return found;
}

async function chooseMedia(multiple = true) {
  const result = await dialog.showOpenDialog({
    title: "Open media",
    properties: multiple ? ["openFile", "multiSelections"] : ["openFile"],
    filters: [
      { name: "Supported media", extensions: [
        "mp4","mkv","avi","mov","webm","m4v","mpg","mpeg","wmv","ts",
        "mp3","wav","flac","aac","ogg","m4a","wma","aiff","opus",
        "png","jpg","jpeg","gif","webp","bmp","avif","svg"
      ] },
      { name: "All files", extensions: ["*"] }
    ]
  });
  if (result.canceled) return [];
  return result.filePaths.map(asMediaFile);
}

type LyricsRecord = {
  id?: number; trackName?: string; name?: string; artistName?: string; albumName?: string;
  duration?: number; instrumental?: boolean; plainLyrics?: string | null; syncedLyrics?: string | null;
};
const lyricsDirectory = () => path.join(app.getPath("documents"), "MerciPlayer", "Lyrics");
const safeLyricsName = (value: string) => value.normalize("NFKC").replace(/[<>:"\\|?*\x00-\x1f]/g, "_").replace(/\//g, "_").replace(/[. ]+$/g, "").trim().slice(0, 90) || "Unknown";
const lyricsHeaders = { "User-Agent": "MerciPlayer/1.0 (https://github.com/nmcosta5/Media-Player)", "Lrclib-Client": "Merci Player/1.0 (https://github.com/nmcosta5/Media-Player)", "Lrclib-App-Id": "Kr9q8mN_4Whs-GIFOis7imxakHza-9Iba1nAkA1hFbc", "Accept": "application/json" };
let lyricsRequestTail: Promise<void> = Promise.resolve();
let lyricsLastRequestAt = 0;
let lyricsRetryAt = 0;

type LyricsResponse = {
  status: string;
  id?: number | null;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number | null;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  savedPath?: string;
  source?: string;
  message?: string;
  retryAfter?: number | null;
};
const lyricsMemoryCache = new Map<string, LyricsResponse>();
const lyricsInFlight = new Map<string, Promise<LyricsResponse>>();

function lyricsResult(record: LyricsRecord, title: string, artist: string, album: string, directory: string, source: string): LyricsResponse {
  const syncedLyrics = typeof record.syncedLyrics === "string" && record.syncedLyrics.trim() ? record.syncedLyrics : null;
  const plainLyrics = typeof record.plainLyrics === "string" && record.plainLyrics.trim() ? record.plainLyrics : null;
  return {
    status: record.instrumental || (!syncedLyrics && !plainLyrics) ? "instrumental" : "found",
    id: record.id ?? null,
    trackName: record.trackName ?? record.name ?? title,
    artistName: record.artistName ?? artist,
    albumName: record.albumName ?? album,
    duration: record.duration ?? null,
    syncedLyrics,
    plainLyrics,
    savedPath: directory,
    source
  };
}

async function getLyricsForTrack(input: { title: string; artist?: string; album?: string; duration?: number; filePath?: string }): Promise<LyricsResponse> {
  const title = input.title.trim().slice(0, 240);
  const artist = (input.artist ?? "").trim().slice(0, 240);
  const album = (input.album ?? "").trim().slice(0, 240);
  const duration = Number.isFinite(input.duration) && Number(input.duration) >= 1 && Number(input.duration) <= 3600 ? Math.round(Number(input.duration)) : undefined;
  if (!title) return { status: "invalid", message: "Track title is missing." };

  const directory = lyricsDirectory();
  const baseName = safeLyricsName((artist ? artist + " - " : "") + title + (album ? " - " + album : ""));
  const localSynced = path.join(directory, baseName + ".lrc");
  const localPlain = path.join(directory, baseName + ".txt");
  const cacheKey = [title, artist, album, duration ?? ""].map(value => String(value).normalize("NFKC").toLocaleLowerCase()).join("|");

  const memoryHit = lyricsMemoryCache.get(cacheKey);
  if (memoryHit) return { ...memoryHit, source: "LRCLIB memory cache" };
  const pending = lyricsInFlight.get(cacheKey);
  if (pending) return pending;

  const operation = (async (): Promise<LyricsResponse> => {
    const localFilenameScore = (fileName: string, preferredStem?: string) =>
      scoreLocalLyricsFilename(fileName, title, artist, album, preferredStem, baseName);

    const readLocalPair = async (folder: string, source: string, preferredStem?: string): Promise<LyricsResponse | null> => {
      try {
        const entries = await readdir(folder, { withFileTypes: true });
        const candidates = entries
          .filter(entry => entry.isFile())
          .map(entry => ({
            name: entry.name,
            score: localFilenameScore(entry.name, preferredStem),
            extension: path.extname(entry.name).toLocaleLowerCase(),
            stem: path.parse(entry.name).name
          }))
          .filter(entry => entry.score >= (preferredStem ? 1000 : 100))
          .sort((a, b) =>
            b.score - a.score ||
            (a.extension === b.extension ? a.name.localeCompare(b.name) : a.extension === ".lrc" ? -1 : 1)
          );

        const syncedCandidate = candidates.find(entry => entry.extension === ".lrc");
        const plainCandidate = candidates.find(entry =>
          entry.extension === ".txt" &&
          (!syncedCandidate || entry.stem === syncedCandidate.stem || entry.score >= syncedCandidate.score)
        );
        const [syncedLyrics, plainLyrics] = await Promise.all([
          syncedCandidate ? readFile(path.join(folder, syncedCandidate.name), "utf8").catch(() => null) : Promise.resolve(null),
          plainCandidate ? readFile(path.join(folder, plainCandidate.name), "utf8").catch(() => null) : Promise.resolve(null)
        ]);
        const synced = typeof syncedLyrics === "string" && syncedLyrics.trim() ? syncedLyrics : null;
        const plain = typeof plainLyrics === "string" && plainLyrics.trim() ? plainLyrics : null;
        if (synced || plain) {
          return {
            status: "cached",
            trackName: title,
            artistName: artist,
            albumName: album,
            syncedLyrics: synced,
            plainLyrics: plain,
            savedPath: folder,
            source
          };
        }
      } catch { /* Missing or unreadable local lyric folders are not fatal. */ }
      return null;
    };

    // Exact saved LRCLIB results are returned immediately on repeat playback.
    try {
      const [syncedLyrics, plainLyrics] = await Promise.all([
        readFile(localSynced, "utf8").catch(() => null),
        readFile(localPlain, "utf8").catch(() => null)
      ]);
      if ((typeof syncedLyrics === "string" && syncedLyrics.trim()) ||
          (typeof plainLyrics === "string" && plainLyrics.trim())) {
        return {
          status: "cached",
          trackName: title,
          artistName: artist,
          albumName: album,
          syncedLyrics: typeof syncedLyrics === "string" && syncedLyrics.trim() ? syncedLyrics : null,
          plainLyrics: typeof plainLyrics === "string" && plainLyrics.trim() ? plainLyrics : null,
          savedPath: directory,
          source: "Saved LRCLIB cache"
        };
      }
    } catch { /* Continue to LRCLIB and local fallback. */ }

    const request = async (url: URL): Promise<{ response: Response; data: unknown }> => {
      const task = lyricsRequestTail.then(async () => {
        const retryWait = Math.max(0, lyricsRetryAt - Date.now());
        if (retryWait > 0) {
          throw Object.assign(
            new Error("LRCLIB rate limit cooldown is active. Try again in " + Math.ceil(retryWait / 1000) + " seconds."),
            { retryAfter: Math.ceil(retryWait) }
          );
        }
        const delay = Math.max(0, 350 - (Date.now() - lyricsLastRequestAt));
        if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
        lyricsLastRequestAt = Date.now();

        const fetchOptions = { signal: AbortSignal.timeout(12000) };
        let requestHeaders: Record<string, string> = { ...lyricsHeaders };
        let response = await fetch(url, { ...fetchOptions, headers: requestHeaders });
        if (response.status === 401 && "Lrclib-App-Id" in requestHeaders) {
          const fallbackHeaders = { ...requestHeaders };
          delete fallbackHeaders["Lrclib-App-Id"];
          requestHeaders = fallbackHeaders;
          response = await fetch(url, { ...fetchOptions, headers: requestHeaders });
        }
        if (response.status === 429) {
          const rawRetry = response.headers.get("retry-after") || "30";
          const numericRetry = Number(rawRetry);
          const parsedRetry = Number.isFinite(numericRetry) ? numericRetry : (Date.parse(rawRetry) - Date.now()) / 1000;
          const retryAfter = Number.isFinite(parsedRetry) ? Math.max(1, parsedRetry) : 30;
          lyricsRetryAt = Date.now() + retryAfter * 1000 + Math.random() * retryAfter * 300;
          throw Object.assign(new Error("LRCLIB rate limit reached. Retry-After will be respected."), { retryAfter: Math.ceil(retryAfter) });
        }
        if (response.status === 503) {
          const rawRetry = response.headers.get("retry-after") || "1";
          const numericRetry = Number(rawRetry);
          const parsedRetry = Number.isFinite(numericRetry) ? numericRetry : (Date.parse(rawRetry) - Date.now()) / 1000;
          const retryAfter = Number.isFinite(parsedRetry) ? Math.max(1, parsedRetry) : 1;
          if (retryAfter <= 4) {
            await new Promise<void>(resolve => setTimeout(resolve, retryAfter * 1000 + Math.random() * retryAfter * 300));
            response = await fetch(url, { ...fetchOptions, headers: requestHeaders });
          }
        }
        if (!response.ok && response.status !== 404) {
          if (response.status >= 500) return { response, data: null };
          throw new Error("LRCLIB returned HTTP " + response.status);
        }
        const contentType = response.headers.get("content-type") || "";
        const data = response.ok && contentType.includes("application/json") ? await response.json() as unknown : null;
        return { response, data };
      });
      lyricsRequestTail = task.then(() => undefined, () => undefined);
      return task;
    };

    const hasUsableLyrics = (candidate: LyricsRecord | null) => !!candidate && (
      (typeof candidate.syncedLyrics === "string" && candidate.syncedLyrics.trim().length > 0) ||
      (typeof candidate.plainLyrics === "string" && candidate.plainLyrics.trim().length > 0)
    );
    const normalise = (value: string) => value.toLocaleLowerCase().normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(?:official\s+(?:audio|video)|lyrics?\s+video|visualizer)\b/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const tokenSimilarity = (left: string, right: string) => {
      const a = new Set(left.split(/\s+/).filter(Boolean));
      const b = new Set(right.split(/\s+/).filter(Boolean));
      if (!a.size || !b.size) return 0;
      let shared = 0;
      for (const token of a) if (b.has(token)) shared++;
      return shared / new Set([...a, ...b]).size;
    };
    const rankCandidates = (candidates: LyricsRecord[]) => {
      const wantedTitle = normalise(title);
      const wantedArtist = normalise(artist);
      const wantedAlbum = normalise(album);
      return candidates.map(candidate => {
        const candidateTitle = normalise(candidate.trackName ?? candidate.name ?? "");
        const candidateArtist = normalise(candidate.artistName ?? "");
        const candidateAlbum = normalise(candidate.albumName ?? "");
        const titleSimilarity = candidateTitle === wantedTitle ? 1 : tokenSimilarity(candidateTitle, wantedTitle);
        let score = titleSimilarity * 10;
        let reject = !candidateTitle || titleSimilarity < 0.45;
        if (wantedArtist) {
          if (!candidateArtist) score -= 1;
          else if (candidateArtist === wantedArtist) score += 6;
          else if (candidateArtist.includes(wantedArtist) || wantedArtist.includes(candidateArtist)) score += 2;
          else { score -= 8; reject = true; }
        }
        if (wantedAlbum && candidateAlbum) {
          if (candidateAlbum === wantedAlbum) score += 2;
          else score -= 1;
        }
        let durationDelta = Number.POSITIVE_INFINITY;
        if (duration && typeof candidate.duration === "number") {
          durationDelta = Math.abs(candidate.duration - duration);
          if (durationDelta <= 2) score += 5;
          else if (durationDelta <= 5) score += 3;
          else if (durationDelta <= 10) score += 1;
          else if (durationDelta <= 25) score -= 4;
          else { score -= 9; reject = true; }
        }
        if (typeof candidate.syncedLyrics === "string" && candidate.syncedLyrics.trim()) score += 1;
        return { candidate, score, reject, durationDelta };
      }).filter(value => !value.reject && value.score >= (wantedArtist ? 10 : 7) && hasUsableLyrics(value.candidate))
        .sort((a, b) => b.score - a.score || a.durationDelta - b.durationDelta);
    };

    let networkFailure: (Error & { retryAfter?: number }) | null = null;
    let record: LyricsRecord | null = null;
    try {
      // The v1 search response already contains the lyric payload, so a good match needs only one request.
      const search = new URL("https://lrclib.net/api/search");
      if (artist) {
        search.searchParams.set("track_name", title);
        search.searchParams.set("artist_name", artist);
      } else {
        search.searchParams.set("q", title);
      }
      if (album) search.searchParams.set("album_name", album);
      const result = await request(search);
      if (!result.response.ok && result.response.status >= 500) throw new Error("LRCLIB is temporarily unavailable.");
      const candidates = Array.isArray(result.data) ? result.data as LyricsRecord[] : [];
      record = rankCandidates(candidates)[0]?.candidate ?? null;

      // Targeted exact lookup is only used if the search results have no confident match.
      if (!hasUsableLyrics(record) && artist) {
        const signature = new URL("https://lrclib.net/api/get");
        signature.searchParams.set("track_name", title);
        signature.searchParams.set("artist_name", artist);
        if (album) signature.searchParams.set("album_name", album);
        if (duration) signature.searchParams.set("duration", String(duration));
        const exact = await request(signature);
        if (exact.response.ok && exact.data && typeof exact.data === "object") {
          const candidate = exact.data as LyricsRecord;
          if (hasUsableLyrics(candidate)) record = candidate;
        }
      }
    } catch (error) {
      networkFailure = error as Error & { retryAfter?: number };
    }

    if (record && hasUsableLyrics(record)) {
      const result = lyricsResult(record, title, artist, album, directory, "LRCLIB");
      if (result.status === "found") {
        try {
          await mkdir(directory, { recursive: true });
          if (result.syncedLyrics) await writeFile(localSynced, result.syncedLyrics + "\n", "utf8");
          if (result.plainLyrics) await writeFile(localPlain, result.plainLyrics + "\n", "utf8");
        } catch { /* In-memory lyrics remain usable when disk caching is unavailable. */ }
      }
      return result;
    }

    // Fuzzy local filenames and same-name sidecars are an offline fallback after LRCLIB.
    const documentLyrics = await readLocalPair(directory, "Local lyrics");
    if (documentLyrics) return documentLyrics;
    if (typeof input.filePath === "string" && input.filePath.length < 4096 && supportedMedia(input.filePath)) {
      try {
        const mediaPath = path.resolve(input.filePath);
        const mediaStat = await stat(mediaPath);
        if (mediaStat.isFile()) {
          const sidecar = await readLocalPair(path.dirname(mediaPath), "Local sidecar lyrics", path.parse(mediaPath).name);
          if (sidecar) return sidecar;
        }
      } catch { /* Media may have been moved or removed. */ }
    }

    if (networkFailure) {
      return {
        status: "error",
        message: networkFailure.message || "Could not reach LRCLIB.",
        retryAfter: networkFailure.retryAfter ?? null
      };
    }
    return { status: "not-found", message: "No matching lyrics were found on LRCLIB or in local lyric files." };
  })();

  lyricsInFlight.set(cacheKey, operation);
  try {
    const result = await operation;
    if (result.status === "found" || result.status === "cached" || result.status === "instrumental") {
      lyricsMemoryCache.set(cacheKey, result);
    }
    return result;
  } finally {
    lyricsInFlight.delete(cacheKey);
  }
}

let musicBrainzTail: Promise<void> = Promise.resolve();
let lastMusicBrainzRequestAt = 0;
const artworkMemoryCache = new Map<string, string | null>();

async function requestMusicBrainz(url: URL) {
  const task = musicBrainzTail.then(async () => {
    const delay = Math.max(0, 1050 - (Date.now() - lastMusicBrainzRequestAt));
    if (delay > 0) await new Promise<void>(resolve => setTimeout(resolve, delay));
    lastMusicBrainzRequestAt = Date.now();
    return fetch(url, {
      signal: AbortSignal.timeout(9000),
      headers: {
        Accept: "application/json",
        "User-Agent": "MerciPlayer/1.1.0 (https://github.com/nmcosta5/Media-Player)"
      }
    });
  });
  musicBrainzTail = task.then(() => undefined, () => undefined);
  return task;
}

async function getArtworkForTrack(input: { title: string; artist?: string; album?: string }) {
  const title = input.title.trim().slice(0, 240);
  const artist = (input.artist ?? "").trim().slice(0, 240);
  const album = (input.album ?? "").trim().slice(0, 240);
  if (!title || !artist) return { artwork: null, source: "generated" };

  const key = createHash("sha256").update([title, artist, album].join("|").toLocaleLowerCase()).digest("hex");
  const remembered = artworkMemoryCache.get(key);
  if (remembered !== undefined) return { artwork: remembered, source: remembered ? "MusicBrainz / Cover Art Archive" : "generated" };

  const directory = path.join(app.getPath("userData"), "artwork-cache");
  const cachedJson = path.join(directory, key + ".json");
  try {
    const cached = JSON.parse(await readFile(cachedJson, "utf8")) as { artwork?: string | null; expiresAt?: number };
    if (cached.expiresAt && cached.expiresAt > Date.now()) {
      artworkMemoryCache.set(key, cached.artwork ?? null);
      return { artwork: cached.artwork ?? null, source: cached.artwork ? "Artwork cache" : "generated" };
    }
  } catch { /* No local artwork cache. */ }

  try {
    const albumQuery = album || title;
    const search = new URL("https://musicbrainz.org/ws/2/release-group/");
    search.searchParams.set("query", 'releasegroup:"' + albumQuery.replace(/["\\]/g, " ") + '" AND artist:"' + artist.replace(/["\\]/g, " ") + '"');
    search.searchParams.set("fmt", "json");
    search.searchParams.set("limit", "5");
    const response = await requestMusicBrainz(search);
    if (!response.ok) throw new Error("MusicBrainz artwork search failed.");
    const payload = await response.json() as {
      "release-groups"?: Array<{ id?: string; title?: string; score?: number; "artist-credit"?: Array<string | { name?: string; artist?: { name?: string } }> }>
    };
    const ranked = (payload["release-groups"] ?? [])
      .map(group => ({ group, score: scoreReleaseGroupMatch(group, albumQuery, artist) }))
      .filter(entry => entry.score >= 66 && !!entry.group.id)
      .sort((a, b) => b.score - a.score);
    const releaseGroupId = ranked[0]?.group.id;
    if (!releaseGroupId) {
      artworkMemoryCache.set(key, null);
      await mkdir(directory, { recursive: true });
      await writeFile(cachedJson, JSON.stringify({ artwork: null, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 }), "utf8");
      return { artwork: null, source: "generated" };
    }

    const coverResponse = await fetch("https://coverartarchive.org/release-group/" + releaseGroupId + "/front-500", {
      signal: AbortSignal.timeout(12000),
      headers: { "User-Agent": "MerciPlayer/1.1.0 (https://github.com/nmcosta5/Media-Player)" }
    });
    if (!coverResponse.ok) throw new Error("No front cover is available for this release.");
    const contentType = coverResponse.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) throw new Error("Cover Art Archive returned a non-image response.");
    const bytes = Buffer.from(await coverResponse.arrayBuffer());
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error("Artwork image size is invalid.");
    const artwork = "data:" + contentType + ";base64," + bytes.toString("base64");
    await mkdir(directory, { recursive: true });
    await writeFile(cachedJson, JSON.stringify({ artwork, expiresAt: Date.now() + 180 * 24 * 60 * 60 * 1000 }), "utf8");
    artworkMemoryCache.set(key, artwork);
    return { artwork, source: "MusicBrainz / Cover Art Archive" };
  } catch {
    artworkMemoryCache.set(key, null);
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(cachedJson, JSON.stringify({ artwork: null, expiresAt: Date.now() + 24 * 60 * 60 * 1000 }), "utf8");
    } catch { /* Artwork lookup is optional. */ }
    return { artwork: null, source: "generated" };
  }
}

app.whenReady().then(async () => {
  if (!singleInstanceLock) return;
  ipcMain.on("renderer:ready", () => { rendererReady = true; deliverPendingOpenFiles(); });
  pendingOpenFiles = [...pendingOpenFiles, ...await filesFromLaunchArgs(process.argv.slice(1))];
  ipcMain.handle("media:open", () => chooseMedia(true));
  ipcMain.handle("lyrics:get", async (_event, input: unknown) => {
    if (!input || typeof input !== "object") return { status: "invalid", message: "Invalid lyrics request." };
    const value = input as Record<string, unknown>;
    if (typeof value.title !== "string" || value.title.length > 240 || (value.artist !== undefined && typeof value.artist !== "string") || (value.album !== undefined && typeof value.album !== "string") || (value.filePath !== undefined && (typeof value.filePath !== "string" || value.filePath.length >= 4096))) return { status: "invalid", message: "Invalid track information." };
    return getLyricsForTrack({ title: value.title, artist: typeof value.artist === "string" ? value.artist : undefined, album: typeof value.album === "string" ? value.album : undefined, duration: typeof value.duration === "number" ? value.duration : undefined, filePath: typeof value.filePath === "string" ? value.filePath : undefined });
  });
  ipcMain.handle("media:artwork", async (_event, input: unknown) => {
    if (!input || typeof input !== "object") return { artwork: null, source: "generated" };
    const value = input as Record<string, unknown>;
    if (typeof value.title !== "string" || value.title.length > 240 ||
        typeof value.artist !== "string" || value.artist.length > 240 ||
        (value.album !== undefined && typeof value.album !== "string")) return { artwork: null, source: "generated" };
    return getArtworkForTrack({
      title: value.title,
      artist: value.artist,
      album: typeof value.album === "string" ? value.album : undefined
    });
  });
  ipcMain.handle("media:metadata", async (_event, filePath: string) => {
    try {
      const { parseFile } = await import("music-metadata");
      const metadata = await parseFile(filePath);
      const picture = metadata.common.picture?.[0];
      return {
        title: metadata.common.title ?? null,
        artist: metadata.common.artist ?? metadata.common.artists?.join(", ") ?? null,
        album: metadata.common.album ?? null,
        year: metadata.common.year ?? null,
        artwork: picture ? `data:${picture.format};base64,${Buffer.from(picture.data).toString("base64")}` : null,
        duration: metadata.format.duration ?? null,
        bitrate: metadata.format.bitrate ?? null,
        genre: metadata.common.genre ?? [],
        trackNo: metadata.common.track.no ?? null,
        discNo: metadata.common.disk.no ?? null,
        replayGainTrackDb: replayGainTag(metadata.native, "track"),
        replayGainAlbumDb: replayGainTag(metadata.native, "album")
      };
    } catch { return null; }
  });
  ipcMain.handle("media:import-playlist", async () => {
    const result = await dialog.showOpenDialog({
      title: "Import M3U playlist",
      properties: ["openFile"],
      filters: [{ name: "M3U playlists", extensions: ["m3u", "m3u8"] }]
    });
    if (result.canceled || !result.filePaths[0]) return [];
    const playlistPath = result.filePaths[0];
    const source = await readFile(playlistPath, "utf8");
    const entries = source.replace(/^\uFEFF/, "").split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith("#"))
      .slice(0, 2000);
    const root = path.dirname(playlistPath);
    const output: ReturnType<typeof asMediaFile>[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      let candidate = entry;
      if (candidate.toLowerCase().startsWith("file://")) {
        try { candidate = fileURLToPath(new URL(candidate)); } catch { continue; }
      } else if (!path.isAbsolute(candidate)) {
        candidate = path.resolve(root, candidate);
      }
      candidate = path.resolve(candidate);
      if (!supportedMedia(candidate) || seen.has(candidate.toLowerCase())) continue;
      try {
        if (!(await stat(candidate)).isFile()) continue;
        seen.add(candidate.toLowerCase());
        output.push(asMediaFile(candidate));
      } catch { /* Missing playlist entries are skipped without aborting the rest. */ }
    }
    return output;
  });
  ipcMain.handle("media:open-one", () => chooseMedia(false));
  ipcMain.handle("media:open-folder", async () => {
    const result = await dialog.showOpenDialog({ title: "Open media folder or network share", properties: ["openDirectory"] });
    if (result.canceled || !result.filePaths[0]) return [];
    registerWatchedFolder(result.filePaths[0]);
    return scanDirectory(result.filePaths[0]);
  });
  ipcMain.handle("media:restore-files", async (_event, paths: unknown) => {
    if (!Array.isArray(paths)) return [];
    const safePaths = paths.filter((value): value is string => typeof value === "string" && value.length < 4096).slice(0, 100);
    const restored: ReturnType<typeof asMediaFile>[] = [];
    for (const filePath of safePaths) {
      try { if (supportedMedia(filePath) && (await stat(filePath)).isFile()) restored.push(asMediaFile(filePath)); } catch { /* Skip unavailable files. */ }
    }
    return restored;
  });
  ipcMain.handle("media:find-subtitle", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string" || filePath.length > 4096) return null;
    const directory = path.dirname(filePath);
    const base = path.basename(filePath, path.extname(filePath)).toLowerCase();
    try {
      const entries = await readdir(directory, { withFileTypes: true });
      const match = entries.find(entry => {
        if (!entry.isFile() || ![".srt", ".vtt"].includes(path.extname(entry.name).toLowerCase())) return false;
        const candidate = path.basename(entry.name, path.extname(entry.name)).toLowerCase();
        return candidate === base || candidate.startsWith(base + ".");
      });
      if (!match) return null;
      const subtitlePath = path.join(directory, match.name);
      return { name: match.name, content: await readFile(subtitlePath, "utf8"), path: subtitlePath };
    } catch { return null; }
  });
  ipcMain.handle("media:save-snapshot", async (_event, dataUrl: unknown, suggestedName: unknown) => {
    if (typeof dataUrl !== "string" || dataUrl.length > 32_000_000) throw new Error("Snapshot image is too large or invalid.");
    const match = dataUrl.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error("Only PNG and JPEG snapshots are supported.");
    const extension = match[1] === "jpeg" ? "jpg" : "png";
    const baseName = typeof suggestedName === "string" ? path.basename(suggestedName).replace(/[^a-z0-9._-]/gi, "_").slice(0, 80) : "Merci-Player-Snapshot";
    const result = await dialog.showSaveDialog({
      title: "Save video snapshot",
      defaultPath: path.join(app.getPath("pictures"), (path.parse(baseName).name || "Merci-Player-Snapshot") + "." + extension),
      filters: [{ name: extension.toUpperCase() + " image", extensions: [extension] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await writeFile(result.filePath, Buffer.from(match[2], "base64"));
    return { canceled: false, filePath: result.filePath };
  });
  ipcMain.handle("window:open-default-apps", async () => { if (process.platform === "win32") await shell.openExternal("ms-settings:defaultapps"); else await shell.openPath(app.getPath("home")); return true; });
  ipcMain.handle("window:always-on-top", (_event, enabled: unknown) => {
    if (!mainWindow) return false;
    const value = enabled === true;
    mainWindow.setAlwaysOnTop(value);
    return mainWindow.isAlwaysOnTop();
  });
  ipcMain.handle("window:minimize", () => mainWindow?.minimize());
  ipcMain.handle("window:maximize", () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle("window:close", () => mainWindow?.close());
  const template: Electron.MenuItemConstructorOptions[] = [
    { label: "File", submenu: [
      { label: "Open file…", accelerator: "CmdOrCtrl+O", click: () => mainWindow?.webContents.send("menu:open") },
      { label: "Open folder…", accelerator: "CmdOrCtrl+Shift+O", click: () => mainWindow?.webContents.send("menu:open-folder") },
      { label: "Open multiple files…", accelerator: "CmdOrCtrl+Alt+O", click: () => mainWindow?.webContents.send("menu:open-multiple") },
      { type: "separator" }, { role: "quit" }
    ]},
    { label: "Playback", submenu: [
      { label: "Play / Pause", click: () => mainWindow?.webContents.send("menu:play-pause") },
      { label: "Stop", click: () => mainWindow?.webContents.send("menu:stop") },
      { label: "Fullscreen", click: () => mainWindow?.webContents.send("menu:fullscreen") }
    ]},
    { label: "Help", submenu: [
      { label: "About Merci Player", click: () => dialog.showMessageBox({ title: "Merci Player", message: "Merci Player", detail: "A focused, modern media experience. Version " + app.getVersion(), buttons: ["Close"] }) }
    ]}
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  void restoreWatchedFolders();
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
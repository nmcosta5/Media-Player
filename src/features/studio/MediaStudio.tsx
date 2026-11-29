import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Album, AudioLines, Check, Clock3, Download, FileAudio,
  FolderOpen, Gauge, Heart, ImagePlus, ListMusic, Music2, Play, Search, Sparkles,
  Star, Tag, Upload, Users, Video, X
} from "lucide-react";
import "./studio.css";

type Kind = "audio" | "video" | "image";
type StudioItem = {
  id: string;
  name: string;
  path?: string;
  kind: Kind;
  info?: {
    title?: string | null;
    artist?: string | null;
    album?: string | null;
    genre?: string[];
    year?: number | null;
    duration?: number | null;
    artwork?: string | null;
    bitrate?: number | null;
  } | null;
};
type StudioMeta = { title?: string; artist?: string; album?: string; genre?: string; year?: string };
type Stats = { rating?: number; plays?: number; lastPlayed?: number };
type Collection = "all" | "artists" | "albums" | "genres" | "recent" | "popular" | "rated" | "unplayed" | "favorites";
type Chapter = { title: string; time: number };
type Props = {
  open: boolean;
  onClose: () => void;
  items: StudioItem[];
  activeItemId: string | null;
  videoElement?: HTMLVideoElement | null;
  onPlayPaths: (paths: string[]) => void;
  onArtworkChange: (key: string, artwork: string) => void;
  onMetadataChange: (key: string) => void;
  onDensityChange: (density: "comfortable" | "compact") => void;
  onVisualizerChange: (mode: "bars" | "wave" | "mirror") => void;
  density: "comfortable" | "compact";
  visualizer: "bars" | "wave" | "mirror";
};
const read = <T,>(key: string, fallback: T): T => {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) as T : fallback; }
  catch { return fallback; }
};
const keyFor = (item: StudioItem) => item.path || item.id;
const basename = (value: string) => value.replace(/[\\/]+/g, "/").split("/").pop()?.toLowerCase() || value.toLowerCase();
const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds), hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), secs = total % 60;
  return (hours ? hours + ":" + String(minutes).padStart(2, "0") : String(minutes)) + ":" + String(secs).padStart(2, "0");
};

export default function MediaStudio({
  open, onClose, items, activeItemId, videoElement, onPlayPaths, onArtworkChange,
  onDensityChange, onVisualizerChange, density, visualizer, onMetadataChange
}: Props) {
  const [collection, setCollection] = useState<Collection>("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [stats, setStats] = useState<Record<string, Stats>>(() => read("merci:media-stats", {}));
  const [overrides, setOverrides] = useState<Record<string, StudioMeta>>(() => read("merci:metadata-overrides", {}));
  const [draft, setDraft] = useState<StudioMeta>({});
  const [message, setMessage] = useState("");
  const [shortcuts, setShortcuts] = useState<Record<string,string>>(() => read("merci:custom-shortcuts", {}));
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const importRef = useRef<HTMLInputElement>(null);
  const artworkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStats(read("merci:media-stats", {}));
    setOverrides(read("merci:metadata-overrides", {}));
    setMessage("");
  }, [open]);

  const selected = items.find(item => keyFor(item) === selectedKey) || items.find(item => item.id === activeItemId) || items[0] || null;
  useEffect(() => {
    if (selected) {
      setSelectedKey(keyFor(selected));
      const key = keyFor(selected);
      const saved = read<Record<string, StudioMeta>>("merci:metadata-overrides", {});
      setDraft({ ...(selected.info || {}), ...(saved[key] || {}) } as StudioMeta);
    }
  }, [selected?.id]);

  useEffect(() => {
    const track = Array.from(videoElement?.textTracks || []).find(value => value.kind === "chapters");
    if (!track) { setChapters([]); return; }
    const update = () => {
      const cues = Array.from(track.cues || []).map(cue => {
        const value = cue as VTTCue;
        return { title: value.text?.trim() || "Chapter", time: value.startTime };
      }).filter(value => Number.isFinite(value.time)).sort((a, b) => a.time - b.time);
      setChapters(cues);
    };
    track.mode = "hidden";
    update();
    track.addEventListener("cuechange", update);
    return () => track.removeEventListener("cuechange", update);
  }, [videoElement]);

  const effective = (item: StudioItem) => {
    const key = keyFor(item);
    const override = overrides[key] || {};
    return {
      title: override.title || item.info?.title || item.name.replace(/\.[^.]+$/, ""),
      artist: override.artist || item.info?.artist || "Unknown artist",
      album: override.album || item.info?.album || "Unknown album",
      genre: override.genre || item.info?.genre?.join(", ") || "Unclassified",
      year: override.year || (item.info?.year ? String(item.info.year) : "")
    };
  };

  const filtered = useMemo(() => {
    const lower = query.trim().toLowerCase();
    let result = [...items];
    if (collection === "artists") result = result.filter(item => item.kind === "audio" && (item.info?.artist || overrides[keyFor(item)]?.artist));
    if (collection === "albums") result = result.filter(item => item.kind === "audio" && (item.info?.album || overrides[keyFor(item)]?.album));
    if (collection === "genres") result = result.filter(item => item.kind === "audio" && ((item.info?.genre?.length || 0) > 0 || !!overrides[keyFor(item)]?.genre));
    if (collection === "recent") result = result.filter(item => !!stats[keyFor(item)]?.lastPlayed).sort((a, b) => (stats[keyFor(b)]?.lastPlayed || 0) - (stats[keyFor(a)]?.lastPlayed || 0));
    if (collection === "popular") result = result.filter(item => (stats[keyFor(item)]?.plays || 0) > 0).sort((a, b) => (stats[keyFor(b)]?.plays || 0) - (stats[keyFor(a)]?.plays || 0));
    if (collection === "rated") result = result.filter(item => (stats[keyFor(item)]?.rating || 0) >= 4).sort((a, b) => (stats[keyFor(b)]?.rating || 0) - (stats[keyFor(a)]?.rating || 0));
    if (collection === "unplayed") result = result.filter(item => (stats[keyFor(item)]?.plays || 0) === 0);
    if (collection === "favorites") {
      const fav = new Set(read<string[]>("merci:favorites", []));
      result = result.filter(item => fav.has(keyFor(item)) || fav.has(item.id));
    }
    if (lower) result = result.filter(item => {
      const value = effective(item);
      return [value.title, value.artist, value.album, value.genre, item.name].join(" ").toLowerCase().includes(lower);
    });
    return result;
  }, [items, collection, query, stats, overrides]);

  const browseGroups = useMemo(() => {
    if (collection !== "artists" && collection !== "albums" && collection !== "genres") return null;
    const grouped = new Map<string, StudioItem[]>();
    for (const item of filtered) {
      const value = effective(item);
      const labels = collection === "artists" ? [value.artist] : collection === "albums" ? [value.album] : value.genre.split(",").map(label => label.trim()).filter(Boolean);
      for (const rawLabel of labels) {
        const label = rawLabel || "Unknown";
        const current = grouped.get(label) || [];
        current.push(item);
        grouped.set(label, current);
      }
    }
    return [...grouped.entries()]
      .map(([name, groupItems]) => ({ name, items: groupItems }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [filtered, collection, overrides]);

  const renderItem = (item: StudioItem) => {
    const key = keyFor(item), value = effective(item), data = stats[key] || {};
    const art = read<Record<string, string>>("merci:artwork-overrides", {})[key] || item.info?.artwork;
    return <article key={item.id} className={selected && keyFor(selected) === key ? "studio-item selected" : "studio-item"}>
      <button className="studio-item-main" onClick={() => { setSelectedKey(key); setDraft({ ...value }); }}>
        <span className="studio-item-art">{art ? <img src={art} alt=""/> : item.kind === "video" ? <Video size={19}/> : item.kind === "image" ? <ImagePlus size={19}/> : <FileAudio size={19}/>}</span>
        <span className="studio-item-copy"><strong>{value.title}</strong><small>{item.kind === "audio" ? value.artist + " · " + value.album : item.name}</small></span>
        <span className="studio-item-meta"><span>{data.rating ? "★".repeat(data.rating) : "—"}</span><small>{data.plays || 0} plays</small></span>
      </button>
      {item.path && <button className="studio-play" title="Play this item" onClick={() => onPlayPaths([item.path!])}><Play size={15} fill="currentColor"/></button>}
    </article>;
  };

  const saveMeta = () => {
    if (!selected) return;
    const key = keyFor(selected);
    const next = { ...overrides, [key]: {
      title: (draft.title || "").trim().slice(0, 240),
      artist: (draft.artist || "").trim().slice(0, 160),
      album: (draft.album || "").trim().slice(0, 160),
      genre: (draft.genre || "").trim().slice(0, 120),
      year: (draft.year || "").trim().slice(0, 8)
    } };
    setOverrides(next);
    try { localStorage.setItem("merci:metadata-overrides", JSON.stringify(next)); onMetadataChange(key); setMessage("Merci Player details saved."); }
    catch { setMessage("Details could not be saved in this profile."); }
  };

  const rate = (item: StudioItem, value: number) => {
    const key = keyFor(item);
    const next = { ...stats, [key]: { ...(stats[key] || {}), rating: stats[key]?.rating === value ? 0 : value } };
    setStats(next);
    try { localStorage.setItem("merci:media-stats", JSON.stringify(next)); } catch { setMessage("Rating could not be saved."); }
  };

  const exportM3U = (selection: StudioItem[] = filtered) => {
    const playable = selection.filter(item => item.path);
    if (!playable.length) { setMessage("Open files from disk before exporting a playlist."); return; }
    const lines = ["#EXTM3U"];
    playable.forEach(item => {
      const value = effective(item);
      lines.push("#EXTINF:-1," + (value.artist ? value.artist + " - " : "") + value.title);
      lines.push(item.path!);
    });
    const url = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "audio/x-mpegurl;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "Merci-Player-Collection.m3u"; anchor.click();
    URL.revokeObjectURL(url);
    setMessage("M3U playlist exported.");
  };

  const importM3U = async (event?: ChangeEvent<HTMLInputElement>) => {
    const file = event?.target.files?.[0];
    if (event) event.target.value = "";
    if (!event && window.merci?.importPlaylist) {
      try {
        const files = await window.merci.importPlaylist();
        const paths = files.map(value => value.path).filter(Boolean);
        if (paths.length) { onPlayPaths(paths); setMessage("Imported " + paths.length + " local playlist entries."); }
        else setMessage("No available supported media files were found in that playlist.");
      } catch { setMessage("The selected playlist could not be imported."); }
      return;
    }
    if (!file) return;
    try {
      const source = (await file.text()).replace(/^\uFEFF/, "");
      const paths = source.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#"));
      const exact = new Map(items.filter(item => item.path).map(item => [item.path!.toLowerCase(), item.path!]));
      const names = new Map(items.filter(item => item.path).map(item => [basename(item.path!), item.path!]));
      const resolved = paths.map(path => {
        const existing = exact.get(path.toLowerCase()) || names.get(basename(path));
        const absolute = path.startsWith("/") || /^[a-z]:[\\/]/i.test(path) || /^\\\\/.test(path);
        return existing || (absolute ? path : null);
      }).filter((value): value is string => !!value);
      const unique = [...new Set(resolved)];
      if (unique.length) { onPlayPaths(unique); setMessage("Loaded " + unique.length + " M3U entries."); }
      else setMessage("No usable playlist paths were found in this file.");
    } catch { setMessage("This playlist could not be read."); }
  };

  const chooseArtwork = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selected) return;
    if (!file.type.startsWith("image/")) { setMessage("Choose an image file for cover artwork."); return; }
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read image."));
        reader.onload = () => resolve(String(reader.result || ""));
        reader.readAsDataURL(file);
      });
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 640 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) { setMessage("Artwork could not be processed."); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.84);
        const key = keyFor(selected);
        const saved = read<Record<string, string>>("merci:artwork-overrides", {});
        saved[key] = compressed;
        try { localStorage.setItem("merci:artwork-overrides", JSON.stringify(saved)); } catch { setMessage("Artwork is too large for local storage."); return; }
        onArtworkChange(key, compressed);
        setMessage("Custom artwork saved for this item.");
      };
      image.onerror = () => setMessage("This image could not be decoded.");
      image.src = data;
    } catch { setMessage("Artwork could not be loaded."); }
  };

  const captureShortcut = (event: React.KeyboardEvent<HTMLInputElement>, action: string) => {
    if (["Escape", "Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    event.preventDefault();
    const key = event.key === " " ? "space" : event.key.toLowerCase();
    const next = { ...shortcuts, [action]: key };
    setShortcuts(next);
    try { localStorage.setItem("merci:custom-shortcuts", JSON.stringify(next)); setMessage("Custom keyboard shortcut saved."); }
    catch { setMessage("Shortcut could not be saved."); }
  };
  const resetShortcuts = () => {
    setShortcuts({});
    try { localStorage.removeItem("merci:custom-shortcuts"); setMessage("Default keyboard shortcuts restored."); } catch {}
  };

  const playCollection = () => {
    const paths = filtered.filter(item => item.path).map(item => item.path!);
    if (paths.length) onPlayPaths(paths);
    else setMessage("This collection has no available local files.");
  };

  const codecSupport = useMemo(() => {
    const audio = document.createElement("audio");
    const video = document.createElement("video");
    const tests = [
      ["MP3 audio", audio.canPlayType("audio/mpeg")],
      ["AAC / M4A", audio.canPlayType('audio/mp4; codecs="mp4a.40.2"')],
      ["FLAC", audio.canPlayType("audio/flac")],
      ["OGG Vorbis", audio.canPlayType('audio/ogg; codecs="vorbis"')],
      ["Opus", audio.canPlayType('audio/ogg; codecs="opus"')],
      ["MP4 / H.264", video.canPlayType('video/mp4; codecs="avc1.42E01E"')],
      ["WebM / VP9", video.canPlayType('video/webm; codecs="vp9"')],
      ["WebM / AV1", video.canPlayType('video/webm; codecs="av01.0.05M.08"')],
      ["WebM / VP8", video.canPlayType('video/webm; codecs="vp8"')]
    ];
    return tests;
  }, []);

  const audioTracks = (videoElement as (HTMLVideoElement & { audioTracks?: ArrayLike<{ id: string; label: string; language: string; enabled: boolean }> }) | null)?.audioTracks;
  const chapterTrack = Array.from(videoElement?.textTracks || []).find(track => track.kind === "chapters");
  const subtitleTracks = Array.from(videoElement?.textTracks || []).filter(track => track.kind !== "chapters" && track.kind !== "metadata");

  if (!open) return null;

  return <div className="studio-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="studio-window" role="dialog" aria-modal="true" aria-label="Media Studio">
      <header className="studio-header">
        <div className="studio-brand"><span className="studio-mark"><Sparkles size={18}/></span><div><strong>Media Studio</strong><small>YOUR COLLECTION · YOUR CONTROLS</small></div></div>
        <div className="studio-header-actions">
          <button onClick={() => window.merci?.importPlaylist ? void importM3U() : importRef.current?.click()}><Upload size={15}/> Import M3U</button>
          <button onClick={() => exportM3U()}><Download size={15}/> Export M3U</button>
          <button className="studio-close" onClick={onClose} aria-label="Close Media Studio"><X size={18}/></button>
        </div>
      </header>
      <div className="studio-body">
        <aside className="studio-sidebar">
          <span className="studio-label">LIBRARY</span>
          {([
            ["all", "All media", LibraryIcon],
            ["artists", "Artists", Users],
            ["albums", "Albums", Album],
            ["genres", "Genres", Tag],
            ["favorites", "Favorites", Heart],
          ] as const).map(([id, label, Icon]) => <button key={id} className={collection === id ? "active" : ""} onClick={() => setCollection(id)}><Icon size={16}/>{label}</button>)}
          <span className="studio-label">SMART COLLECTIONS</span>
          {([
            ["recent", "Recently played", Clock3],
            ["popular", "Most played", Activity],
            ["rated", "Top rated", Star],
            ["unplayed", "Never played", Sparkles],
          ] as const).map(([id, label, Icon]) => <button key={id} className={collection === id ? "active" : ""} onClick={() => setCollection(id as Collection)}><Icon size={16}/>{label}</button>)}
          <div className="studio-sidebar-bottom">
            <span className="studio-label">INTERFACE</span>
            <label>Density<select value={density} onChange={event => onDensityChange(event.target.value as "comfortable" | "compact")}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
            <label>Visualizer<select value={visualizer} onChange={event => onVisualizerChange(event.target.value as "bars" | "wave" | "mirror")}><option value="bars">Spectrum bars</option><option value="wave">Waveform</option><option value="mirror">Mirror</option></select></label>
            <span className="studio-label">CUSTOM SHORTCUTS</span>
            {([["playPause","Play / pause","space"],["next","Next track","n"],["previous","Previous track","p"],["lyrics","Lyrics","l"],["queue","Queue","t"]] as const).map(([id,label,defaultKey]) => <label className="studio-keybind" key={id}>{label}<input readOnly value={shortcuts[id] || ""} placeholder={defaultKey.toUpperCase()} onKeyDown={event => captureShortcut(event,id)} onFocus={event=>event.currentTarget.select()} title="Focus, then press a key to assign"/></label>)}
            <button className="studio-reset-shortcuts" onClick={resetShortcuts}>Reset shortcuts</button>
          </div>
        </aside>
        <main className="studio-main">
          <div className="studio-toolbar">
            <div><span className="studio-label">COLLECTION OVERVIEW</span><h2>{collection === "all" ? "Your media" : collection === "artists" ? "Artists" : collection === "albums" ? "Albums" : collection === "genres" ? "Genres" : collection === "recent" ? "Recently played" : collection === "popular" ? "Most played" : collection === "rated" ? "Top rated" : collection === "unplayed" ? "Never played" : "Favorites"}</h2><p>{filtered.length} items · {items.filter(item => item.kind === "audio").length} audio · {items.filter(item => item.kind === "video").length} video</p></div>
            <label className="studio-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search title, artist, album or genre"/></label>
          </div>
          <div className="studio-layout">
            <div className="studio-library">
              <div className="studio-results-head"><span>MEDIA</span><span>RATING · PLAYS</span></div>
              {browseGroups ? browseGroups.map(group => <section className="studio-group" key={group.name}>
                <header><span><strong>{group.name}</strong><small>{group.items.length} {collection === "artists" ? "tracks" : collection === "albums" ? "items" : "matching tracks"}</small></span><button onClick={() => onPlayPaths(group.items.filter(item => item.path).map(item => item.path!))} disabled={!group.items.some(item => item.path)}><Play size={13} fill="currentColor"/> Play group</button></header>
                {group.items.map(renderItem)}
              </section>) : filtered.map(renderItem)}
              {!filtered.length && <div className="studio-empty"><Music2 size={30}/><strong>No matching media</strong><span>Open files or folders to build your collection.</span></div>}
            </div>
            <aside className="studio-inspector">
              {selected ? <>
                <div className="studio-inspector-art">
                  {read<Record<string, string>>("merci:artwork-overrides", {})[keyFor(selected)] || selected.info?.artwork
                    ? <img src={read<Record<string, string>>("merci:artwork-overrides", {})[keyFor(selected)] || selected.info?.artwork || ""} alt="Selected artwork"/>
                    : <div><AudioLines size={38}/><span>NO ARTWORK</span></div>}
                  <button onClick={() => artworkRef.current?.click()}><ImagePlus size={14}/> Change artwork</button>
                </div>
                <span className="studio-label">LOCAL DETAILS</span>
                <label>Title<input value={draft.title || ""} onChange={event => setDraft({ ...draft, title: event.target.value })}/></label>
                <label>Artist<input value={draft.artist || ""} onChange={event => setDraft({ ...draft, artist: event.target.value })}/></label>
                <label>Album<input value={draft.album || ""} onChange={event => setDraft({ ...draft, album: event.target.value })}/></label>
                <label>Genre<input value={draft.genre || ""} onChange={event => setDraft({ ...draft, genre: event.target.value })}/></label>
                <label>Year<input value={draft.year || ""} onChange={event => setDraft({ ...draft, year: event.target.value })}/></label>
                <div className="studio-rating"><span>YOUR RATING</span><div>{[1,2,3,4,5].map(value => <button key={value} className={(stats[keyFor(selected)]?.rating || 0) >= value ? "rated" : ""} onClick={() => rate(selected, value)} aria-label={"Rate " + value + " stars"}><Star size={17} fill="currentColor"/></button>)}</div></div>
                <button className="studio-save" onClick={saveMeta}><Check size={15}/> Save details</button>
                <small className="studio-note">These edits are stored in Merci Player's local library profile. Original media tags are not rewritten.</small>
              </> : <div className="studio-empty">Select an item to inspect it.</div>}
            </aside>
          </div>
          {selected?.kind === "video" && videoElement && <section className="studio-video-tools">
            <div><b>Video tracks & chapters</b><small>Switch available embedded tracks or jump to a chapter.</small></div>
            {audioTracks && audioTracks.length > 0 && <label>Audio track<select value={Array.from(audioTracks).findIndex(track => track.enabled)} onChange={event => { Array.from(audioTracks).forEach((track, index) => { track.enabled = index === Number(event.target.value); }); }}><option value="-1">Default</option>{Array.from(audioTracks).map((track, index) => <option value={index} key={track.id || index}>{track.label || track.language || "Track " + (index + 1)}</option>)}</select></label>}
            {subtitleTracks.length > 0 && <label>Subtitle track<select value={subtitleTracks.findIndex(track => track.mode === "showing")} onChange={event => subtitleTracks.forEach((track, index) => { track.mode = index === Number(event.target.value) ? "showing" : "disabled"; })}><option value="-1">Off</option>{subtitleTracks.map((track, index) => <option value={index} key={index}>{track.label || track.language || track.kind + " " + (index + 1)}</option>)}</select></label>}
            {chapters.length > 0 && <label>Chapters<select defaultValue="" onChange={event => { const cue = chapters[Number(event.target.value)]; if (cue && videoElement) videoElement.currentTime = cue.time; }}><option value="">Jump to chapter…</option>{chapters.map((cue, index) => <option value={index} key={cue.time}>{formatTime(cue.time)} · {cue.title}</option>)}</select></label>}
            {chapterTrack && chapters.length === 0 && <small>Chapter track found. Chapter details are still loading.</small>}
            {!audioTracks?.length && !chapters.length && <small>No embedded track or chapter metadata is exposed by this media file.</small>}
          </section>}
          <section className="studio-system-tools">
            <div><div><Gauge size={18}/><b>Playback compatibility</b></div><small>Detected by the current Electron / Chromium media engine. Actual decoding also depends on installed platform codecs.</small></div>
            <div className="studio-codecs">{codecSupport.map(([label, value]) => <span key={label}><i className={value ? "supported" : "unknown"}/>{label}<small>{value === "probably" ? "Likely" : value === "maybe" ? "Possible" : "Not reported"}</small></span>)}</div>
          </section>
          <footer className="studio-footer">
            <span>{message || "Your ratings, local details and artwork stay on this device."}</span>
            <button onClick={playCollection} disabled={!filtered.some(item => item.path)}><Play size={15} fill="currentColor"/> Play collection</button>
            <button onClick={() => exportM3U()}><ListMusic size={15}/> Export visible</button>
          </footer>
        </main>
      </div>
      <input ref={importRef} hidden type="file" accept=".m3u,.m3u8,audio/x-mpegurl" onChange={event => void importM3U(event)}/>
      <input ref={artworkRef} hidden type="file" accept="image/*" onChange={event => void chooseArtwork(event)}/>
    </section>
  </div>;
}
function LibraryIcon({ size = 16 }: { size?: number }) { return <FolderOpen size={size}/>; }

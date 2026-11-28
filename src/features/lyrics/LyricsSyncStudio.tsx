import { useEffect, useMemo, useState } from "react";
import { Clock3, Download, Pause, Play, RotateCcw, Save, SkipBack, SkipForward, X } from "lucide-react";
import {
  applySyncAnchors,
  parseLrc,
  serializeLrc,
  type LyricsLine,
  type SyncAnchor
} from "./lyricsEngine.mjs";

type Props = {
  open: boolean;
  title: string;
  artist: string;
  lines: LyricsLine[];
  plainLyrics?: string | null;
  position: number;
  getCurrentTime: () => number;
  playing: boolean;
  onSeek: (time: number) => void;
  onTogglePlayback: () => void;
  onSave: (lines: LyricsLine[], lrc: string) => void;
  onClose: () => void;
};

const cloneLines = (value: LyricsLine[]) => value.map((line) => ({ time: line.time, text: line.text }));

function displayTime(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "";
  const minutes = Math.floor(value / 60);
  const seconds = (value % 60).toFixed(3).padStart(6, "0");
  return String(minutes).padStart(2, "0") + ":" + seconds;
}

export default function LyricsSyncStudio({
  open, title, artist, lines, plainLyrics, position, getCurrentTime,
  playing, onSeek, onTogglePlayback, onSave, onClose
}: Props) {
  const [baseLines, setBaseLines] = useState<LyricsLine[]>([]);
  const [anchors, setAnchors] = useState<SyncAnchor[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [notice, setNotice] = useState("");
  const [showPlainEditor, setShowPlainEditor] = useState(false);
  const [plainDraft, setPlainDraft] = useState("");
  const captureSelectedLine = () => {
    if (!selectedLine) return;
    const time = Math.max(0, getCurrentTime());
    if (!Number.isFinite(time)) {
      setNotice("The player clock is not available yet.");
      return;
    }
    setAnchors((current) => [
      ...current.filter((anchor) => anchor.lineIndex !== selectedIndex),
      { lineIndex: selectedIndex, time }
    ]);
    setNotice("Timestamp captured at " + displayTime(time) + ".");
    if (autoAdvance && selectedIndex < baseLines.length - 1) {
      setSelectedIndex((index) => Math.min(baseLines.length - 1, index + 1));
    }
  };


  useEffect(() => {
    if (!open) return;
    const source = lines.length ? lines : parseLrc(plainLyrics || "");
    setBaseLines(cloneLines(source));
    setAnchors([]);
    setSelectedIndex(0);
    setAutoAdvance(true);
    setNotice("");
    setPlainDraft((plainLyrics || source.map((line) => line.text).join("\n")).trim());
    setShowPlainEditor(!source.some((line) => line.time !== null));
  }, [open, lines, plainLyrics]);
  const previewLines = useMemo(
    () => applySyncAnchors(baseLines, anchors),
    [baseLines, anchors]
  );
  const selectedLine = previewLines[selectedIndex];
  const timedCount = previewLines.filter((line) => line.time !== null).length;
  const hasTimeline = baseLines.some((line) => line.time !== null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = !!target && (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      );
      if (editing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        captureSelectedLine();
      } else if (event.code === "Space" && target?.tagName !== "BUTTON") {
        event.preventDefault();
        onTogglePlayback();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, selectedLine, selectedIndex, autoAdvance, baseLines.length, getCurrentTime, onTogglePlayback]);


  if (!open) return null;

  const updateText = (index: number, text: string) => {
    setBaseLines((current) => current.map((line, lineIndex) =>
      lineIndex === index ? { ...line, text } : line
    ));
    setAnchors((current) => current.filter((anchor) => anchor.lineIndex !== index));
  };

  const updateTime = (index: number, value: string) => {
    const parsed = value.trim() ? Number(value) : null;
    if (value.trim() && (parsed === null || !Number.isFinite(parsed) || parsed < 0)) return;
    setBaseLines((current) => current.map((line, lineIndex) =>
      lineIndex === index ? { ...line, time: parsed } : line
    ));
    setAnchors((current) => current.filter((anchor) => anchor.lineIndex !== index));
  };

  const save = () => {
    if (!previewLines.some((line) => line.time !== null)) {
      setNotice("Set at least one timestamp before saving synchronised lyrics.");
      return;
    }
    onSave(previewLines, serializeLrc(previewLines));
  };

  const download = () => {
    const lrc = serializeLrc(previewLines);
    if (!lrc || !previewLines.some((line) => line.time !== null)) {
      setNotice("Add timestamps before exporting an LRC file.");
      return;
    }
    const blob = new Blob([lrc + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = (title || "Merci-Player").replace(/[\\/:*?"<>|]+/g, "-") + ".lrc";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setNotice("LRC file exported.");
  };

  const reset = () => {
    setAnchors([]);
    setBaseLines(cloneLines(lines.length ? lines : parseLrc(plainLyrics || "")));
    setPlainDraft((plainLyrics || lines.map((line) => line.text).join("\n")).trim());
    setNotice("Unsaved timing edits were reset.");
  };

  return (
    <div className="sync-studio-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="sync-studio" role="dialog" aria-modal="true" aria-labelledby="sync-studio-title">
        <header className="sync-studio-header">
          <div className="sync-studio-heading">
            <div className="sync-studio-icon"><Clock3 size={19} /></div>
            <div>
              <span>LYRICS WORKSPACE</span>
              <h2 id="sync-studio-title">Synchronisation studio</h2>
              <p>{title} {artist ? " · " + artist : ""}</p>
            </div>
          </div>
          <button className="sync-studio-close" onClick={onClose} aria-label="Close synchronisation studio"><X size={19} /></button>
        </header>

        <div className="sync-studio-toolbar">
          <div className="sync-studio-status">
            <span className="sync-live-dot" />
            <strong>{displayTime(position)}</strong>
            <small>PLAYER TIME</small>
          </div>
          <div className="sync-studio-actions">
            <button className="sync-transport" onClick={() => onSeek(Math.max(0, getCurrentTime() - 5))} title="Back 5 seconds"><SkipBack size={15} /></button>
            <button className="sync-transport primary" onClick={onTogglePlayback} title={playing ? "Pause playback" : "Resume playback"}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
            <button className="sync-transport" onClick={() => onSeek(getCurrentTime() + 5)} title="Forward 5 seconds"><SkipForward size={15} /></button>
            <label className="sync-auto-advance"><input type="checkbox" checked={autoAdvance} onChange={(event) => setAutoAdvance(event.target.checked)} /> Auto-advance</label>
          </div>
        </div>

        <div className="sync-studio-content">
          <aside className="sync-studio-instructions">
            <span className="sync-section-label">HOW IT WORKS</span>
            <h3>{hasTimeline ? "Correct timing drift" : "Create timed lyrics"}</h3>
            <p>{hasTimeline
              ? "Select a lyric and capture the exact moment it begins. Add anchors at several points in the song to correct timing drift between them."
              : "Play the song, select the line you hear, then capture its start time. Continue through the lyrics to build a synchronised timeline."}</p>
            <div className="sync-stat"><span>Timed lines</span><strong>{timedCount} / {previewLines.length}</strong></div>
            <div className="sync-stat"><span>Timing anchors</span><strong>{anchors.length}</strong></div>
            <button className="sync-capture-button" onClick={captureSelectedLine} disabled={!selectedLine}>
              <Clock3 size={16} /> Set selected line to current time
            </button>
            <div className="sync-selected">
              <span>SELECTED LINE</span>
              <strong>{selectedLine?.text || "Choose a lyric line"}</strong>
              <small>{selectedLine?.time === null || !selectedLine ? "Not timed yet" : "Current timestamp · " + displayTime(selectedLine.time)}</small>
            </div>
            {notice && <p className="sync-notice" role="status">{notice}</p>}
          </aside>

          <div className="sync-line-editor">
            <div className="sync-line-heading">
              <div><strong>Lyrics timeline</strong><span>{previewLines.length} lines · select a line to edit or calibrate it</span></div>
              <button onClick={() => setShowPlainEditor((value) => !value)}>{showPlainEditor ? "Hide text editor" : "Paste / edit lyrics"}</button>
            </div>
            {showPlainEditor && <div className="sync-plain-editor">
              <textarea aria-label="Paste plain lyrics" value={plainDraft} onChange={(event) => setPlainDraft(event.target.value)} placeholder="Paste lyrics here. Use one line per lyric." />
              <button onClick={() => {
                const next = parseLrc(plainDraft);
                setBaseLines(next.map((line) => ({ ...line, time: null })));
                setAnchors([]);
                setSelectedIndex(0);
                setNotice(next.length + " lyric lines loaded. Play the song and capture each line.");
              }}>Load lyric lines</button>
            </div>}
            <div className="sync-line-list">
              {previewLines.map((line, index) => (
                <div className={index === selectedIndex ? "sync-line-row active" : "sync-line-row"} key={index}>
                  <button className="sync-line-select" onClick={() => {
                    setSelectedIndex(index);
                    if (line.time !== null) onSeek(line.time);
                  }}>
                    <span className="sync-line-number">{String(index + 1).padStart(2, "0")}</span>
                    <span className="sync-line-copy">{line.text}</span>
                  </button>
                  {showPlainEditor ? (
                    <input className="sync-line-text-input" aria-label={"Edit lyric line " + (index + 1)} value={line.text} onChange={(event) => updateText(index, event.target.value)} />
                  ) : null}
                  <input
                    className="sync-line-time-input"
                    aria-label={"Timestamp for line " + (index + 1)}
                    type="number"
                    min="0"
                    step="0.001"
                    value={line.time === null ? "" : line.time.toFixed(3)}
                    placeholder="Seconds"
                    onChange={(event) => updateTime(index, event.target.value)}
                    onBlur={(event) => {
                      if (!event.target.value.trim()) updateTime(index, "");
                    }}
                  />
                </div>
              ))}
              {!previewLines.length && <div className="sync-lines-empty">No lyrics were loaded. Add plain lyrics in the text editor to begin.</div>}
            </div>
          </div>
        </div>

        <footer className="sync-studio-footer">
          <div className="sync-footer-note"><span>{anchors.length} calibration anchors</span><small>Press S to timestamp the selected line · Space to play or pause.</small></div>
          <div className="sync-footer-actions">
            <button className="sync-secondary" onClick={reset}><RotateCcw size={15} /> Reset edits</button>
            <button className="sync-secondary" onClick={download}><Download size={15} /> Export .LRC</button>
            <button className="sync-primary" onClick={save}><Save size={15} /> Save custom lyrics</button>
          </div>
        </footer>
      </section>
    </div>
  );
}

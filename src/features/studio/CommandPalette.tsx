import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CornerDownLeft, Search } from "lucide-react";
import "./studio.css";

export type PaletteCommand = {
  id: string;
  title: string;
  description: string;
  keywords?: string;
  shortcut?: string;
  run: () => void;
};
type Props = { open: boolean; onClose: () => void; commands: PaletteCommand[] };

export default function CommandPalette({ open, onClose, commands }: Props) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return commands;
    return commands.filter(command => [command.title, command.description, command.keywords || ""].join(" ").toLowerCase().includes(value));
  }, [commands, query]);

  const filteredRef = useRef(filtered);
  const activeIndexRef = useRef(activeIndex);
  const onCloseRef = useRef(onClose);
  filteredRef.current = filtered;
  activeIndexRef.current = activeIndex;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) { setQuery(""); setActiveIndex(0); return; }
    const focus = window.setTimeout(() => input.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); }
      else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex(index => Math.min(filteredRef.current.length - 1, index + 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex(index => Math.max(0, index - 1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        filteredRef.current[activeIndexRef.current]?.run();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.clearTimeout(focus); window.removeEventListener("keydown", onKey, true); };
  }, [open]);

  useEffect(() => setActiveIndex(0), [query]);

  if (!open) return null;
  return <div className="palette-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="palette-dialog" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="palette-input"><Search size={19}/><input ref={input} value={query} onChange={event => setQuery(event.target.value)} placeholder="Search commands, actions and views…"/><kbd>ESC</kbd></div>
      <div className="palette-results">
        {filtered.map((command, index) => <button key={command.id} className={activeIndex === index ? "active" : ""} onMouseEnter={() => setActiveIndex(index)} onClick={() => { command.run(); onClose(); }}>
          <span><strong>{command.title}</strong><small>{command.description}</small></span>{command.shortcut && <kbd>{command.shortcut}</kbd>}
        </button>)}
        {!filtered.length && <div className="palette-empty">No matching commands. Try a shorter search.</div>}
      </div>
      <footer><span><ArrowUp size={12}/> <ArrowDown size={12}/> Navigate</span><span><CornerDownLeft size={12}/> Run</span><span>Esc Close</span></footer>
    </section>
  </div>;
}

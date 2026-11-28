export type LyricsLine = { time: number | null; text: string };
export type SyncAnchor = { lineIndex: number; time: number };
export function parseLrc(input: string): LyricsLine[];
export function normalizeLyricsKey(...parts: string[]): string;
export function applySyncAnchors(lines: LyricsLine[], anchors: SyncAnchor[]): LyricsLine[];
export function formatLrcTimestamp(value: number): string;
export function serializeLrc(lines: LyricsLine[]): string;

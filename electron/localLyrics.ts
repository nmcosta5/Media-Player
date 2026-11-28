export function normalizeLocalLyricsName(value: string): string {
  return String(value ?? "")
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function scoreLocalLyricsFilename(
  fileName: string,
  title: string,
  artist: string,
  album: string,
  preferredStem?: string,
  canonicalName?: string
): number {
  const extension = fileName.slice(fileName.lastIndexOf(".")).toLocaleLowerCase();
  if (extension !== ".lrc" && extension !== ".txt") return -1;

  const stem = fileName.slice(0, fileName.lastIndexOf("."));
  const candidate = normalizeLocalLyricsName(stem);
  const preferred = preferredStem ? normalizeLocalLyricsName(preferredStem) : "";

  // An exact same-basename sidecar takes priority even when title tags differ.
  if (preferred && candidate === preferred) return 1000;

  const wantedTitle = normalizeLocalLyricsName(title);
  const wantedArtist = normalizeLocalLyricsName(artist);
  const wantedAlbum = normalizeLocalLyricsName(album);
  if (!candidate || !wantedTitle || !candidate.includes(wantedTitle)) return -1;
  if (wantedArtist && !candidate.includes(wantedArtist)) return -1;

  let score = 100;
  if (wantedArtist) score += 30;
  if (wantedAlbum && candidate.includes(wantedAlbum)) score += 10;
  if (canonicalName && candidate === normalizeLocalLyricsName(canonicalName)) score += 15;
  if (extension === ".lrc") score += 3;
  return score;
}

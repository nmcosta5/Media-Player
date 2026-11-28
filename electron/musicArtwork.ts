export type MusicBrainzReleaseGroup = {
  id?: string;
  title?: string;
  score?: number;
  "artist-credit"?: Array<string | { name?: string; artist?: { name?: string } }>;
};

export function normalizeMusicText(value: string): string {
  return String(value ?? "")
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function artistCreditName(group: MusicBrainzReleaseGroup): string {
  return (group["artist-credit"] ?? [])
    .map((credit) => typeof credit === "string" ? credit : credit.name ?? credit.artist?.name ?? "")
    .join(" ")
    .trim();
}

function similarity(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const a = new Set(left.split(" ").filter(Boolean));
  const b = new Set(right.split(" ").filter(Boolean));
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / new Set([...a, ...b]).size;
}

export function scoreReleaseGroupMatch(
  group: MusicBrainzReleaseGroup,
  album: string,
  artist: string
): number {
  const wantedAlbum = normalizeMusicText(album);
  const wantedArtist = normalizeMusicText(artist);
  const candidateAlbum = normalizeMusicText(group.title ?? "");
  const candidateArtist = normalizeMusicText(artistCreditName(group));
  if (!candidateAlbum || !candidateArtist || !wantedAlbum || !wantedArtist) return -1;

  const albumScore = similarity(candidateAlbum, wantedAlbum);
  const artistScore = similarity(candidateArtist, wantedArtist);
  if (albumScore < 0.55 || artistScore < 0.55) return -1;

  return albumScore * 70 + artistScore * 30 + Math.max(0, Math.min(100, Number(group.score) || 0)) * 0.05;
}

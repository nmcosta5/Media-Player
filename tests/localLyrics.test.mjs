import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLocalLyricsName, scoreLocalLyricsFilename } from "../electron/localLyrics.ts";

test("matches local lyrics when separators and punctuation differ", () => {
  const score = scoreLocalLyricsFilename(
    "Adele - Hello (25).LRC",
    "Hello",
    "Adele",
    "25"
  );
  assert.ok(score > 100);
});

test("rejects a same-title local lyric from a different artist", () => {
  assert.equal(
    scoreLocalLyricsFilename("Adele - Hello.lrc", "Hello", "Lionel Richie", ""),
    -1
  );
});

test("prefers an exact media-basename sidecar even when the media filename differs from tagged title", () => {
  assert.equal(
    scoreLocalLyricsFilename("scene_04.lrc", "Song from metadata", "Artist", "", "scene_04"),
    1000
  );
});

test("rejects non-lyrics files and unrelated filenames", () => {
  assert.equal(scoreLocalLyricsFilename("Adele - Hello.mp3", "Hello", "Adele", ""), -1);
  assert.equal(scoreLocalLyricsFilename("Other Song.txt", "Hello", "Adele", ""), -1);
});

test("normalises accents and unicode punctuation for local lookup", () => {
  assert.equal(normalizeLocalLyricsName("Beyoncé — Déjà Vu"), "beyonce deja vu");
});

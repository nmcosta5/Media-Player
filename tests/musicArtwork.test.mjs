import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMusicText, scoreReleaseGroupMatch } from "../electron/musicArtwork.ts";

test("normalises accents and punctuation in music metadata", () => {
  assert.equal(normalizeMusicText("Beyoncé — Déjà Vu!"), "beyonce deja vu");
});

test("prefers matching album and artist release groups", () => {
  const group = {
    title: "Random Access Memories",
    score: 100,
    "artist-credit": [{ name: "Daft Punk" }]
  };
  assert.ok(scoreReleaseGroupMatch(group, "Random Access Memories", "Daft Punk") > 90);
});

test("rejects cover art candidates from a different artist", () => {
  const group = {
    title: "Random Access Memories",
    score: 100,
    "artist-credit": [{ name: "Unknown Artist" }]
  };
  assert.equal(scoreReleaseGroupMatch(group, "Random Access Memories", "Daft Punk"), -1);
});

test("rejects weak album-title matches", () => {
  const group = {
    title: "Discovery",
    score: 100,
    "artist-credit": [{ name: "Daft Punk" }]
  };
  assert.equal(scoreReleaseGroupMatch(group, "Random Access Memories", "Daft Punk"), -1);
});

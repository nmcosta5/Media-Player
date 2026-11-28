import test from "node:test";
import assert from "node:assert/strict";
import { applySyncAnchors, parseLrc, serializeLrc } from "../src/features/lyrics/lyricsEngine.mjs";

test("parses fractions, multiple timestamps and normalises chronological order", () => {
  const result = parseLrc("[00:02.50][00:03.25]Second line\n[00:01]First line");
  assert.deepEqual(result, [
    { time: 1, text: "First line" },
    { time: 2.5, text: "Second line" },
    { time: 3.25, text: "Second line" }
  ]);
});

test("applies LRC offset metadata in milliseconds", () => {
  assert.deepEqual(parseLrc("[offset:250]\n[00:01.00]Hello"), [
    { time: 1.25, text: "Hello" }
  ]);
});

test("keeps untimed text and ignores metadata and invalid timestamps", () => {
  assert.deepEqual(parseLrc("[ti:Song]\n[ar:Artist]\n[00:77.2]Bad\nAn untimed line"), [
    { time: null, text: "An untimed line" }
  ]);
});

test("one sync anchor applies a consistent offset to timed lines", () => {
  const lines = [{ time: 10, text: "one" }, { time: 20, text: "two" }];
  assert.deepEqual(applySyncAnchors(lines, [{ lineIndex: 0, time: 11.5 }]), [
    { time: 11.5, text: "one" },
    { time: 21.5, text: "two" }
  ]);
});

test("multiple sync anchors correct timing drift between anchor points", () => {
  const lines = [
    { time: 0, text: "one" },
    { time: 10, text: "two" },
    { time: 20, text: "three" },
    { time: 30, text: "four" }
  ];
  assert.deepEqual(applySyncAnchors(lines, [
    { lineIndex: 0, time: 1 },
    { lineIndex: 2, time: 23 }
  ]), [
    { time: 1, text: "one" },
    { time: 12, text: "two" },
    { time: 23, text: "three" },
    { time: 33, text: "four" }
  ]);
});

test("plain lyrics are assigned the timestamps captured for each line", () => {
  const lines = [{ time: null, text: "one" }, { time: null, text: "two" }];
  assert.deepEqual(applySyncAnchors(lines, [{ lineIndex: 0, time: 2 }, { lineIndex: 1, time: 4 }]), [
    { time: 2, text: "one" },
    { time: 4, text: "two" }
  ]);
});

test("serializes timed lines to valid LRC timestamps", () => {
  assert.equal(serializeLrc([{ time: 65.125, text: "Hello" }, { time: null, text: "Outro" }]), "[01:05.125]Hello\nOutro");
});

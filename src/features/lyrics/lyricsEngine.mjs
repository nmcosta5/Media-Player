const TIMESTAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const METADATA = /^\[(ar|ti|al|by|re|ve|length|offset):/i;

function roundMillis(value) {
  return Math.round(Math.max(0, value) * 1000) / 1000;
}

function parseStamp(match) {
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds > 59) return null;
  const fraction = match[3] ? Number("0." + match[3]) : 0;
  return minutes * 60 + seconds + fraction;
}

export function parseLrc(input) {
  const source = String(input ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const offsetMatch = source.match(/\[offset\s*:\s*(-?\d+)\s*\]/i);
  const offsetSeconds = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0;
  const parsed = [];
  let order = 0;

  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (METADATA.test(line)) continue;
    TIMESTAMP.lastIndex = 0;
    const matches = [...line.matchAll(TIMESTAMP)];
    TIMESTAMP.lastIndex = 0;
    const text = line.replace(TIMESTAMP, "").replace(/\[[^\]]+\]/g, "").trim();
    if (!text || METADATA.test(line)) continue;

    if (matches.length) {
      for (const match of matches) {
        const time = parseStamp(match);
        if (time === null) continue;
        parsed.push({ time: roundMillis(time + offsetSeconds), text, order: order++ });
      }
    } else {
      parsed.push({ time: null, text, order: order++ });
    }
  }

  parsed.sort((a, b) => {
    if (a.time === null && b.time !== null) return 1;
    if (a.time !== null && b.time === null) return -1;
    if (a.time !== null && b.time !== null && a.time !== b.time) return a.time - b.time;
    return a.order - b.order;
  });
  return parsed.map(({ time, text }) => ({ time, text }));
}

export function normalizeLyricsKey(...parts) {
  return parts
    .map((part) => String(part ?? "").trim().normalize("NFKC").toLocaleLowerCase())
    .join("|");
}

export function applySyncAnchors(lines, anchors) {
  const original = Array.isArray(lines) ? lines : [];
  const valid = (Array.isArray(anchors) ? anchors : [])
    .filter((anchor) =>
      Number.isInteger(anchor?.lineIndex) &&
      anchor.lineIndex >= 0 &&
      anchor.lineIndex < original.length &&
      Number.isFinite(anchor.time)
    )
    .map((anchor) => ({
      lineIndex: anchor.lineIndex,
      x: original[anchor.lineIndex].time === null ? anchor.lineIndex : original[anchor.lineIndex].time,
      y: roundMillis(anchor.time)
    }))
    .sort((a, b) => a.x - b.x);

  const deduped = [];
  for (const point of valid) {
    if (deduped.length && deduped[deduped.length - 1].x === point.x) deduped[deduped.length - 1] = point;
    else deduped.push(point);
  }
  if (!deduped.length) return original.map((line) => ({ ...line }));

  const hasExistingTimeline = original.some((line) => line.time !== null);
  if (!hasExistingTimeline) {
    const byIndex = new Map(deduped.map((point) => [point.lineIndex, point.y]));
    return original.map((line, index) => ({
      ...line,
      time: byIndex.has(index) ? byIndex.get(index) : null
    }));
  }

  const mapTime = (sourceTime) => {
    if (deduped.length === 1) return sourceTime + (deduped[0].y - deduped[0].x);
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    // Outside the calibrated range, preserve the nearest anchor's fixed offset.
    if (sourceTime <= first.x) return sourceTime + (first.y - first.x);
    if (sourceTime >= last.x) return sourceTime + (last.y - last.x);

    for (let index = 0; index < deduped.length - 1; index++) {
      const left = deduped[index];
      const right = deduped[index + 1];
      if (sourceTime >= left.x && sourceTime <= right.x) {
        const span = right.x - left.x;
        const ratio = span === 0 ? 0 : (sourceTime - left.x) / span;
        return left.y + (right.y - left.y) * ratio;
      }
    }
    return sourceTime + (last.y - last.x);
  };

  const byIndex = new Map(deduped.map((point) => [point.lineIndex, point.y]));
  return original.map((line, index) => {
    if (byIndex.has(index)) return { ...line, time: byIndex.get(index) };
    if (line.time === null) return { ...line };
    return { ...line, time: roundMillis(mapTime(line.time)) };
  });
}

export function formatLrcTimestamp(value) {
  if (!Number.isFinite(value) || value < 0) return "00:00.000";
  const milliseconds = Math.round(value * 1000);
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = Math.floor((milliseconds % 60000) / 1000);
  const fraction = milliseconds % 1000;
  return String(minutes).padStart(2, "0") + ":" +
    String(seconds).padStart(2, "0") + "." +
    String(fraction).padStart(3, "0");
}

export function serializeLrc(lines) {
  return (Array.isArray(lines) ? lines : [])
    .filter((line) => typeof line?.text === "string" && line.text.trim())
    .map((line) => line.time === null || !Number.isFinite(line.time)
      ? line.text.trim()
      : "[" + formatLrcTimestamp(line.time) + "]" + line.text.trim())
    .join("\n");
}

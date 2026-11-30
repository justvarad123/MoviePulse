import type { Moment } from "@/lib/db/schema";

// Viewers write timestamps like "1:40 goosebumps" in trailer comments. Counting those
// mentions (weighted by likes) across the runtime gives a real audience-reaction curve.
const TS = /(?<![\d:])(\d{1,2}):([0-5]\d)(?![\d:])/g;

export type Comment = { text: string; likes: number };
export type Reaction = { curve: number[]; moments: Moment[]; mentions: number; bucketSec: number };

export function reactionCurve(comments: Comment[], durationSec: number, bucketSec = 4): Reaction | null {
  if (!durationSec || durationSec < 10) return null;
  const n = Math.ceil(durationSec / bucketSec);
  const raw = new Array<number>(n).fill(0);
  const quotes: { atSec: number; text: string; weight: number }[] = [];
  let mentions = 0;

  for (const c of comments) {
    const weight = 1 + Math.log2(1 + Math.max(0, c.likes));
    const seen = new Set<number>();
    for (const m of c.text.matchAll(TS)) {
      const at = Number(m[1]) * 60 + Number(m[2]);
      if (at > durationSec || seen.has(at)) continue;
      seen.add(at);
      raw[Math.min(n - 1, Math.floor(at / bucketSec))] += weight;
      quotes.push({ atSec: at, text: c.text, weight });
      mentions++;
    }
  }
  if (mentions < 3) return null; // too little signal to draw anything honest

  // Light smoothing so one comment doesn't make a spike look like a scene.
  const smooth = raw.map((_, i) => {
    let s = 0, k = 0;
    for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j < n) { s += raw[j] * (j === i ? 2 : 1); k += j === i ? 2 : 1; }
    return s / k;
  });
  const max = Math.max(...smooth) || 1;
  const curve = smooth.map((v) => Math.round((v / max) * 100));

  // Top three peaks at least 15 seconds apart.
  const order = curve.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
  const picked: number[] = [];
  for (const [, i] of order) {
    if (picked.length === 3) break;
    if (picked.every((p) => Math.abs(p - i) * bucketSec >= 15)) picked.push(i);
  }
  const totalWeight = raw.reduce((a, b) => a + b, 0);
  const usedLabels = new Set<string>();
  const moments: Moment[] = picked
    .sort((a, b) => a - b)
    .map((i) => {
      const lo = i * bucketSec - bucketSec, hi = (i + 1) * bucketSec + bucketSec;
      const near = quotes.filter((q) => q.atSec >= lo && q.atSec < hi).sort((a, b) => b.weight - a.weight);
      const share = near.reduce((a, q) => a + q.weight, 0) / totalWeight;
      const label = labelFrom(near.map((q) => q.text), usedLabels);
      usedLabels.add(label);
      return { atSec: near[0]?.atSec ?? i * bucketSec, label, share: Math.round(share * 100) };
    });
  return { curve, moments, mentions, bucketSec };
}

/** The most-liked comment at this moment that hasn't already labelled another moment. */
function labelFrom(texts: string[], used: Set<string>): string {
  for (const t of texts) {
    const clean = t.replace(TS, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/^[\s\-–:,.!]+/, "").trim();
    const label = clean.length > 70 ? clean.slice(0, 67).trimEnd() + "…" : clean;
    if (label.length >= 3 && !used.has(label)) return label;
  }
  return "Most-mentioned moment";
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

import Sentiment from "sentiment";

// AFINN covers English. Indian trailer comments mix English, Hinglish and emoji,
// so we extend it with common words from that register (scores −5…+5).
const extras: Record<string, number> = {
  // positive
  blockbuster: 4, superhit: 4, "super-hit": 4, hit: 2, goosebumps: 4, mass: 3, massy: 3,
  banger: 3, epic: 3, fire: 3, lit: 2, waiting: 2, excited: 3, hype: 2, sureshot: 3,
  zabardast: 4, jabardast: 4, kadak: 3, bawaal: 3, dhamaka: 3, mast: 2, badhiya: 3, shandaar: 4,
  kamaal: 3, bhayankar: 2, paisa: 0, vasool: 3, "paisavasool": 4, theatre: 1, firstdayfirstshow: 4, fdfs: 3,
  verithanam: 4, mass_ah: 3, semma: 4, thalaivar: 2, kirrak: 3, keka: 3, adipoli: 4, kidilam: 4,
  "🔥": 3, "❤️": 3, "❤": 3, "😍": 3, "🙌": 2, "👏": 2, "💥": 2, "🤩": 3, "💯": 2,
  // negative
  flop: -4, disaster: -4, boring: -3, copy: -2, copied: -2, cringe: -3, bakwas: -4, bekar: -3,
  overacting: -3, waste: -3, pathetic: -4, skip: -2, remake: -1, nepotism: -2, boycott: -3,
  faltu: -3, ghatiya: -4, bore: -3, mokka: -3,
  // everyday film criticism that AFINN scores as neutral
  average: -2, predictable: -2, cheap: -2, overhyped: -3, underwhelming: -3, outdated: -2, meh: -2, forgettable: -2, cliche: -2, clichéd: -2, "👎": -3, "🤮": -4, "😴": -2, "🥱": -2,
};

const analyzer = new Sentiment();

export type SentimentLabel = "positive" | "neutral" | "negative";

export function classify(text: string): SentimentLabel {
  // Separate emoji so the tokenizer sees each one as its own word.
  const spaced = text.replace(/(\p{Extended_Pictographic}️?)/gu, " $1 ");
  const { score } = analyzer.analyze(spaced, { extras });
  if (score >= 2) return "positive";
  if (score <= -2) return "negative";
  return "neutral";
}

export type SentimentSplit = { positive: number; neutral: number; negative: number; sampled: number };

/** Percentages (rounded, summing to 100) across comments, weighted by likes so popular opinions count more. */
export function sentimentSplit(comments: { text: string; likes: number }[]): SentimentSplit | null {
  if (comments.length === 0) return null;
  const w = { positive: 0, neutral: 0, negative: 0 };
  for (const c of comments) w[classify(c.text)] += 1 + Math.log10(1 + Math.max(0, c.likes));
  const total = w.positive + w.neutral + w.negative;
  const pos = Math.round((w.positive / total) * 100);
  const neg = Math.round((w.negative / total) * 100);
  return { positive: pos, negative: neg, neutral: 100 - pos - neg, sampled: comments.length };
}

// Small, dependency-free SVG charts. Colours come from CSS custom properties
// set by each template theme, so the same charts read correctly in every design.

type SparkProps = { values: number[]; width?: number; height?: number; label: string };

export function Sparkline({ values, width = 120, height = 32, label }: SparkProps) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 3 - ((v - min) / span) * (height - 6)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg className="mp-spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
      <path d={d} fill="none" stroke="var(--chart-line)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="3" fill="var(--chart-line)" />
    </svg>
  );
}

type CurveProps = {
  values: number[];
  moments: { at: string; label: string; lift: string }[];
  durationSec: number;
};

const toSec = (t: string) => {
  const [m, s] = t.split(":").map(Number);
  return m * 60 + s;
};

export function ReactionCurve({ values, moments, durationSec }: CurveProps) {
  const W = 640;
  const H = 200;
  const padB = 24;
  const padT = 10;
  const step = W / (values.length - 1);
  const y = (v: number) => padT + (1 - v / 100) * (H - padT - padB);
  const line = values.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H - padB} L0,${H - padB} Z`;
  const ticks = [0, 30, 60, 90, 120, durationSec];
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <svg className="mp-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
      aria-label="Audience reaction across the trailer, peaking near the end">
      {[25, 50, 75].map((g) => (
        <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} stroke="var(--chart-grid)" strokeWidth="1" />
      ))}
      <path d={area} fill="var(--chart-fill)" />
      <path d={line} fill="none" stroke="var(--chart-line)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {moments.map((m, i) => {
        const x = (toSec(m.at) / durationSec) * W;
        return (
          <g key={m.at}>
            <line x1={x} x2={x} y1={padT} y2={H - padB} stroke="var(--chart-mark)" strokeWidth="1.5" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <circle cx={x} cy={padT + 4} r="9" fill="var(--chart-mark)" />
            <text x={x} y={padT + 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--chart-mark-ink)">{i + 1}</text>
          </g>
        );
      })}
      {ticks.map((t) => (
        <text key={t} x={Math.min((t / durationSec) * W, W - 2)} y={H - 6} fontSize="11"
          textAnchor={t === 0 ? "start" : t === durationSec ? "end" : "middle"} fill="var(--muted)">
          {fmt(t)}
        </text>
      ))}
    </svg>
  );
}

export function SentimentBar({ positive, neutral, negative }: { positive: number; neutral: number; negative: number }) {
  return (
    <div className="mp-sentiment">
      <div className="mp-sentiment-bar" role="img" aria-label={`${positive}% positive, ${neutral}% neutral, ${negative}% negative`}>
        <span style={{ width: `${positive}%`, background: "var(--pos)" }} />
        <span style={{ width: `${neutral}%`, background: "var(--neu)" }} />
        <span style={{ width: `${negative}%`, background: "var(--neg)" }} />
      </div>
      <dl className="mp-sentiment-legend">
        <div><dt><i style={{ background: "var(--pos)" }} />Positive</dt><dd>{positive}%</dd></div>
        <div><dt><i style={{ background: "var(--neu)" }} />Neutral</dt><dd>{neutral}%</dd></div>
        <div><dt><i style={{ background: "var(--neg)" }} />Negative</dt><dd>{negative}%</dd></div>
      </dl>
    </div>
  );
}

export function CityBars({ cities, suffix = "%" }: { cities: { city: string; share: number }[]; suffix?: string }) {
  const max = Math.max(...cities.map((c) => c.share));
  return (
    <ol className="mp-cities">
      {cities.map((c) => (
        <li key={c.city}>
          <span className="mp-city-name">{c.city}</span>
          <span className="mp-city-track"><span style={{ width: `${(c.share / max) * 100}%` }} /></span>
          <span className="mp-city-val">{c.share}{suffix}</span>
        </li>
      ))}
    </ol>
  );
}

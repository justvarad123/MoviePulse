// Small SVG/HTML charts for the profit and marketing modules. Colours come from the theme.

export function HBars({ rows, format = (v) => String(v), max }: {
  rows: { label: string; value: number; note?: string; tone?: "ink" | "red" | "muted" }[]; format?: (v: number) => string; max?: number;
}) {
  const m = max ?? Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <ol className="app-hbars">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="app-hbars-label">{r.label}{r.note && <small>{r.note}</small>}</span>
          <span className="app-hbars-track"><span className={`tone-${r.tone ?? "ink"}`} style={{ width: `${Math.max(1, (Math.abs(r.value) / m) * 100)}%` }} /></span>
          <span className="app-hbars-val">{format(r.value)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Gross → receipts waterfall: first and last bars are totals, the rest are deductions. */
export function Waterfall({ steps, unit = "₹ Cr" }: { steps: { label: string; value: number }[]; unit?: string }) {
  const W = 640, H = 220, padB = 46, padT = 16;
  const top = Math.max(...steps.map((s) => Math.abs(s.value)), 1);
  const y = (v: number) => padT + (1 - v / top) * (H - padT - padB);
  const bw = W / steps.length;
  let level = 0;
  return (
    <svg className="app-wf" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={steps.map((s) => `${s.label} ${s.value}`).join(", ")}>
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--ink)" strokeWidth="2" />
      {steps.map((s, i) => {
        const total = i === 0 || i === steps.length - 1;
        const from = total ? 0 : level;
        const to = total ? s.value : level + s.value;
        if (i === 0) level = s.value; else if (!total) level = to;
        const y1 = y(Math.max(from, to)), y2 = y(Math.min(from, to));
        return (
          <g key={s.label}>
            <rect x={i * bw + 10} width={bw - 20} y={y1} height={Math.max(1, y2 - y1)} fill={total ? "var(--ink)" : "var(--red)"} />
            <text x={i * bw + bw / 2} y={y1 - 4} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--ink)">{s.value > 0 ? "" : "−"}{Math.abs(s.value).toFixed(1)}</text>
            <text x={i * bw + bw / 2} y={H - 28} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--muted)">{s.label.toUpperCase()}</text>
          </g>
        );
      })}
      <text x={W} y={H - 6} textAnchor="end" fontSize="10" fill="var(--muted)">{unit}</text>
    </svg>
  );
}

/** Round up to a readable axis maximum (1, 2, 2.5 or 5 times a power of ten). */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}
const compact = (v: number) => (v >= 1e7 ? `${+(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `${+(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : `${Math.round(v)}`);

/**
 * Lines on one time axis. Scores (all values 0-100, e.g. Pulse) keep a fixed 0-100 scale so
 * films compare fairly; anything else (tickets, reach) scales to its data with labelled gridlines.
 */
export function MultiLine({ series, label = "Pulse over time for the film and its competitors" }: {
  series: { name: string; points: { day: string; v: number }[]; strong?: boolean }[]; label?: string;
}) {
  const W = 640, H = 220, pad = 24;
  const days = [...new Set(series.flatMap((s) => s.points.map((p) => p.day)))].sort();
  if (days.length < 2) return <p className="app-empty">Needs at least two days of data.</p>;
  const peak = Math.max(...series.flatMap((s) => s.points.map((p) => p.v)), 0);
  const score = peak <= 100 && series.every((s) => s.points.every((p) => p.v >= 0));
  const top = score ? 100 : niceMax(peak * 1.05);
  const left = score ? pad : 52;
  const x = (d: string) => left + (days.indexOf(d) / (days.length - 1)) * (W - left - pad);
  const y = (v: number) => pad + (1 - v / top) * (H - pad * 2);
  const dash = ["", "6 4", "2 3", "10 4 2 4", "1 5"];
  return (
    <figure className="app-multiline">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g}>
            <line x1={left} x2={W - pad} y1={y(top * g)} y2={y(top * g)} stroke="var(--chart-grid)" />
            {!score && <text x={left - 8} y={y(top * g) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{compact(top * g)}</text>}
          </g>
        ))}
        {series.map((s, i) => (
          <g key={s.name}>
            <path fill="none" stroke={s.strong ? "var(--red)" : "var(--ink)"} strokeWidth={s.strong ? 3 : 1.5} strokeDasharray={s.strong ? "" : dash[i % dash.length]}
              d={s.points.map((p, j) => `${j ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} />
            {s.points.length <= 12 && s.points.map((p) => <circle key={p.day} cx={x(p.day)} cy={y(p.v)} r={s.strong ? 3.5 : 2.5} fill={s.strong ? "var(--red)" : "var(--ink)"} />)}
          </g>
        ))}
      </svg>
      <figcaption>
        {series.map((s, i) => (
          <span key={s.name}><svg width="26" height="8" aria-hidden><line x1="0" x2="26" y1="4" y2="4" stroke={s.strong ? "var(--red)" : "var(--ink)"} strokeWidth={s.strong ? 3 : 1.5} strokeDasharray={s.strong ? "" : dash[i % dash.length]} /></svg>{s.name}</span>
        ))}
      </figcaption>
    </figure>
  );
}

export function FunnelBars({ stages }: { stages: { label: string; value: number | null; rate: number | null; source: string }[] }) {
  const known = stages.filter((s) => s.value != null) as { value: number }[];
  const max = Math.max(...known.map((s) => s.value), 1);
  return (
    <ol className="app-funnel">
      {stages.map((s) => (
        <li key={s.label} className={s.value == null ? "is-missing" : ""}>
          <span className="app-funnel-label">{s.label}<small>{s.source}</small></span>
          <span className="app-funnel-bar"><span style={{ width: s.value == null ? "0%" : `${Math.max(0.6, Math.sqrt(s.value / max) * 100)}%` }} /></span>
          <span className="app-funnel-val">{s.value == null ? "not tracked" : s.value.toLocaleString("en-IN")}</span>
          <span className="app-funnel-rate">{s.rate == null ? "" : `${s.rate >= 0.1 ? Math.round(s.rate * 100) : (s.rate * 100).toFixed(s.rate >= 0.01 ? 1 : 2)}%`}</span>
        </li>
      ))}
    </ol>
  );
}

export function ScoreDial({ value, label }: { value: number; label: string }) {
  return (
    <span className="app-score" title={label}>
      <b>{value}</b><span className="app-score-track"><span style={{ width: `${value}%` }} /></span>
    </span>
  );
}

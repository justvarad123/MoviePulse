import { formatDay } from "@/lib/time";

/** Pulse over time with day labels. Pure SVG, scales to its container. */
export default function PulseChart({ points }: { points: { day: string; pulse: number }[] }) {
  if (points.length < 2) {
    return <p className="app-empty">The Pulse trend appears after the second daily refresh.</p>;
  }
  const W = 640, H = 200, padL = 28, padB = 24, padT = 10;
  const x = (i: number) => padL + (i / (points.length - 1)) * (W - padL - 8);
  const y = (v: number) => padT + (1 - v / 100) * (H - padT - padB);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.pulse).toFixed(1)}`).join(" ");
  const ticks = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  const last = points.at(-1)!;
  return (
    <svg className="mp-curve" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Pulse from ${points[0].pulse} on ${formatDay(points[0].day)} to ${last.pulse} on ${formatDay(last.day)}`}>
      {[25, 50, 75].map((g) => (
        <g key={g}>
          <line x1={padL} x2={W} y1={y(g)} y2={y(g)} stroke="var(--chart-grid)" />
          <text x={padL - 6} y={y(g) + 4} fontSize="11" textAnchor="end" fill="var(--muted)">{g}</text>
        </g>
      ))}
      <path d={`${d} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="var(--chart-fill)" />
      <path d={d} fill="none" stroke="var(--chart-line)" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={x(points.length - 1)} cy={y(last.pulse)} r="4" fill="var(--chart-mark)" />
      {ticks.map((i) => (
        <text key={i} x={x(i)} y={H - 6} fontSize="11" fill="var(--muted)" textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}>
          {formatDay(points[i].day).replace(/ \d{4}$/, "")}
        </text>
      ))}
    </svg>
  );
}

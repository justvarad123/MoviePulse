// Indian number formatting used across the profit and marketing screens.

export const cr = (v: number | null | undefined, digits = 1) =>
  v == null ? "—" : `${v < 0 ? "−" : ""}₹${Math.abs(v) >= 100 ? Math.round(Math.abs(v)).toLocaleString("en-IN") : Math.abs(v).toFixed(digits)} Cr`;

const trim = (s: string) => s.replace(/\.?0+$/, "");
export const lakh = (v: number | null | undefined) =>
  v == null ? "—" : `₹${Math.abs(v) >= 100 ? trim((v / 100).toFixed(2)) + " Cr" : (Number.isInteger(v) ? v : trim(v.toFixed(Math.abs(v) < 10 ? 2 : 1))) + "L"}`;

export const rs = (v: number | null | undefined) => (v == null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);

export const pct = (v: number | null | undefined, digits = 0) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);

export const num = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));

export const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

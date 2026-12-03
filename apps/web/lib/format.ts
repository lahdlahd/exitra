export function usd(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "n/a";
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1000) return `$${Math.round(x).toLocaleString("en-US")}`;
  if (a >= 100) return `$${x.toFixed(0)}`;
  return `$${x.toFixed(2)}`;
}

export function dur(secs: number): string {
  const s = Math.max(0, Math.round(secs / 60) * 60); // to the minute
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} m`;
  return `${m} m`;
}

export const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
export const iso = (unix: number) => new Date(Math.round(unix) * 1000).toISOString().replace(".000Z", "Z");
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

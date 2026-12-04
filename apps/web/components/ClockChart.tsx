"use client";
/**
 * Haircut vs time to close, one line per series (base + what-ifs), limit line, crossing markers.
 * x: time running left (now) → right (close). y: exit loss 0–100%. Hover: crosshair + tooltip with every series.
 * Palette: categorical slots 1–4 (dark), validated against the panel surface #12161b (all checks pass).
 */
import { useRef, useState } from "react";

export interface ChartSeries {
  key: string;
  name: string;
  points: { s: number; h: number }[]; // s = seconds before close, h = haircut 0..1
  crossingS: number | null;
}

const COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05"];
const W = 760;
const H = 300;
const M = { l: 46, r: 16, t: 14, b: 34 };

function fmtLeft(s: number): string {
  if (s <= 0) return "close";
  const h = s / 3600;
  if (h >= 48) return `${(h / 24).toFixed(h >= 240 ? 0 : 1)} d`;
  if (h >= 1) return `${h.toFixed(h >= 10 ? 0 : 1)} h`;
  return `${Math.round(s / 60)} m`;
}

/** linear interpolation of h at s (points ordered by decreasing s) */
function hAt(pts: { s: number; h: number }[], s: number): number {
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    if (s <= a.s && s >= b.s) return a.s === b.s ? b.h : a.h + ((b.h - a.h) * (a.s - s)) / (a.s - b.s);
  }
  return pts.at(-1)?.h ?? 0;
}

export default function ClockChart({ series, secsLeft, limit }: { series: ChartSeries[]; secsLeft: number; limit: number }) {
  const [hover, setHover] = useState<number | null>(null); // seconds before close
  const ref = useRef<SVGSVGElement>(null);
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const x = (s: number) => M.l + ((secsLeft - s) / secsLeft) * iw;
  const y = (h: number) => M.t + (1 - Math.min(1, Math.max(0, h))) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => secsLeft * (1 - f));

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    if (px < M.l || px > W - M.r) return setHover(null);
    setHover(secsLeft - ((px - M.l) / iw) * secsLeft);
  };

  return (
    <div className="chart">
      <div className="legend">
        {series.map((s, i) => (
          <span key={s.key}>
            <i style={{ background: COLORS[i % COLORS.length] }} />
            {s.name}
          </span>
        ))}
        <span>
          <i className="dash" />
          limit {(limit * 100).toFixed(0)}%
        </span>
      </div>
      <div style={{ position: "relative" }}>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Exit loss over the time left, per scenario" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} stroke="#242b34" strokeWidth={1} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#8b95a1">{v * 100}%</text>
            </g>
          ))}
          {ticks.map((s) => (
            <text key={s} x={x(s)} y={H - 12} textAnchor={s === secsLeft ? "start" : s === 0 ? "end" : "middle"} fontSize={11} fill="#8b95a1">
              {s === secsLeft ? "now" : fmtLeft(s) + (s === 0 ? "" : " left")}
            </text>
          ))}
          <line x1={M.l} x2={W - M.r} y1={y(limit)} y2={y(limit)} stroke="#e9e7e2" strokeWidth={1.5} strokeDasharray="6 5" />
          {series.map((s, i) => (
            <polyline
              key={s.key}
              fill="none"
              stroke={COLORS[i % COLORS.length]}
              strokeWidth={2}
              strokeLinejoin="round"
              points={s.points.map((p) => `${x(p.s).toFixed(1)},${y(p.h).toFixed(1)}`).join(" ")}
            />
          ))}
          {series.map((s, i) =>
            s.crossingS === null ? null : (
              <circle key={s.key} cx={x(s.crossingS)} cy={y(limit)} r={5} fill={COLORS[i % COLORS.length]} stroke="#12161b" strokeWidth={2} />
            ),
          )}
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={M.t + ih} stroke="#8b95a1" strokeWidth={1} />
              {series.map((s, i) => s.points.length > 0 && <circle key={s.key} cx={x(hover)} cy={y(hAt(s.points, hover))} r={4} fill={COLORS[i % COLORS.length]} stroke="#12161b" strokeWidth={2} />)}
            </g>
          )}
        </svg>
        {hover !== null && (
          <div className="tip" style={{ left: `${(x(hover) / W) * 100}%`, transform: x(hover) > W * 0.6 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}>
            <div className="muted">{fmtLeft(hover)} before close</div>
            {series.map((s, i) =>
              s.points.length === 0 ? null : (
                <div key={s.key}>
                  <i style={{ background: COLORS[i % COLORS.length] }} />
                  {s.name}: <b>{(hAt(s.points, hover) * 100).toFixed(1)}%</b>
                </div>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}

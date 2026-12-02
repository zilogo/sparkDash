import type { HourPoint } from "../../display/aggregate";
import { formatNumber } from "../../display/format";

/** A point on an SVG chart, or null where the series has no data (a gap, never a 0). */
type Pt = { x: number; y: number } | null;

function scaled(values: ReadonlyArray<number | null>, max: number, width: number, height: number): Pt[] {
  const n = values.length;
  return values.map((v, i) => {
    if (v == null || !Number.isFinite(v)) return null;
    const x = n <= 1 ? width / 2 : (i / (n - 1)) * width;
    const y = height - (Math.max(0, v) / (max || 1)) * height;
    return { x, y };
  });
}

function linePath(points: Pt[]): string {
  let d = "";
  let pen = false;
  for (const p of points) {
    if (!p) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

/** Area under each contiguous run of points, closing down to the baseline. */
function areaPath(points: Pt[], height: number): string {
  let d = "";
  let run: Array<{ x: number; y: number }> = [];
  const flush = () => {
    if (run.length < 2) {
      run = [];
      return;
    }
    d += `M${run[0].x.toFixed(1)} ${height}`;
    for (const p of run) d += `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    d += `L${run[run.length - 1].x.toFixed(1)} ${height}Z`;
    run = [];
  };
  for (const p of points) {
    if (p) run.push(p);
    else flush();
  }
  flush();
  return d;
}

function maxOf(values: ReadonlyArray<number | null>): number {
  let max = 0;
  for (const v of values) if (v != null && Number.isFinite(v) && v > max) max = v;
  return max;
}

/** 72-hour mini area of hourly tokens. Missing hours break the line rather than reading as 0. */
export function SparkArea({ points, label }: { points: HourPoint[]; label: string }) {
  const W = 500;
  const H = 96;
  const values = points.map((p) => p.value);
  const max = maxOf(values);
  const pts = scaled(values, max, W, H);
  const hasData = values.some((v) => v != null);
  return (
    <svg className="display-spark" viewBox={`0 0 ${W} ${H + 16}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {hasData ? (
        <>
          <path className="display-spark__area" d={areaPath(pts, H)} />
          <path className="display-spark__line" d={linePath(pts)} />
        </>
      ) : (
        <text className="display-spark__axis" x={W / 2} y={H / 2} textAnchor="middle">
          —
        </text>
      )}
      <text className="display-spark__axis" x={0} y={H + 14}>
        -72h
      </text>
      <text className="display-spark__axis" x={W} y={H + 14} textAnchor="end">
        now
      </text>
    </svg>
  );
}

/**
 * Last 24 hours: hourly tokens as a filled gold area (left scale) and hourly mean
 * fleet power as a green dashed line (right scale). Each series is labelled with its
 * own maximum so two units never share one axis silently.
 */
export function LoadChart({ tokens, power }: { tokens: HourPoint[]; power: HourPoint[] }) {
  const W = 700;
  const H = 120;
  const tokenValues = tokens.map((p) => p.value);
  const powerValues = power.map((p) => p.value);
  const tokenMax = maxOf(tokenValues);
  const powerMax = maxOf(powerValues);
  const tokenPts = scaled(tokenValues, tokenMax, W, H);
  const powerPts = scaled(powerValues, powerMax, W, H);
  const hasTokens = tokenValues.some((v) => v != null);
  const hasPower = powerValues.some((v) => v != null);
  return (
    <>
      <svg className="display-chart" viewBox={`0 0 ${W} ${H + 18}`} preserveAspectRatio="none" role="img" aria-label="近 24 小时 Token 速率与总功率">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} className="display-chart__grid" x1={0} x2={W} y1={H * f} y2={H * f} />
        ))}
        {hasTokens && <path className="display-chart__area" d={areaPath(tokenPts, H)} />}
        {hasTokens && <path className="display-chart__line--tokens" d={linePath(tokenPts)} />}
        {hasPower && <path className="display-chart__line--power" d={linePath(powerPts)} />}
        <text className="display-chart__label" x={0} y={H + 15}>
          -24h
        </text>
        <text className="display-chart__label" x={W} y={H + 15} textAnchor="end">
          now
        </text>
        {hasTokens && (
          <text className="display-chart__label" x={0} y={10}>
            峰值/小时 {formatNumber(tokenMax)}
          </text>
        )}
        {hasPower && (
          <text className="display-chart__label" x={W} y={10} textAnchor="end">
            功率峰值 {formatNumber(Math.round(powerMax))} W
          </text>
        )}
      </svg>
      <div className="display-chart__legend">
        <span>
          <i className="display-chart__swatch" aria-hidden /> Token / 小时
        </span>
        <span>
          <i className="display-chart__swatch display-chart__swatch--power" aria-hidden /> 平均功率
        </span>
      </div>
    </>
  );
}

export interface BarItem {
  key: string;
  label: string;
  sub?: string;
  value: number;
  /** Pre-formatted value shown at the right. */
  display: string;
  tone?: "gold" | "green";
}

/** Horizontal bars (SVG widths, so no inline styles): label, bar, value. */
export function BarList({ items, label }: { items: BarItem[]; label: string }) {
  const max = items.reduce((m, i) => Math.max(m, i.value), 0);
  return (
    <div className="display-bars" role="list" aria-label={label}>
      {items.length === 0 ? (
        <p className="display-events__empty">—</p>
      ) : (
        items.map((item) => (
          <div className="display-bars__row" role="listitem" key={item.key}>
            <span className="display-bars__label">
              {item.label}
              {item.sub ? <small>{item.sub}</small> : null}
            </span>
            <svg className="display-bars__track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden>
              <rect className="display-bars__bg" x={0} y={0} width={100} height={8} rx={1.5} />
              <rect
                className={`display-bars__fill${item.tone === "green" ? " display-bars__fill--green" : ""}`}
                x={0}
                y={0}
                width={max > 0 ? Math.max(0.6, (item.value / max) * 100) : 0}
                height={8}
                rx={1.5}
              />
            </svg>
            <span className="display-bars__value">{item.display}</span>
          </div>
        ))
      )}
    </div>
  );
}

export interface RingSegment {
  key: string;
  label: string;
  value: number;
  className: string;
}

/** Cluster-state donut with its legend; counts, never estimates. */
export function StateRing({ segments, total }: { segments: RingSegment[]; total: number }) {
  const SIZE = 210;
  const R = 84;
  const STROKE = 18;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="display-ring">
      <div className="display-ring__chart">
        <svg className="display-ring__svg" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`集群总数 ${total}`}>
          <circle className="display-ring__track" cx={SIZE / 2} cy={SIZE / 2} r={R} strokeWidth={STROKE} />
          {segments.map((seg) => {
            const fraction = total > 0 ? seg.value / total : 0;
            const dash = fraction * C;
            const circle = (
              <circle
                key={seg.key}
                className={`display-ring__arc--${seg.className}`}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                fill="none"
                strokeWidth={STROKE}
                strokeDasharray={`${dash.toFixed(2)} ${(C - dash).toFixed(2)}`}
                strokeDashoffset={(-offset).toFixed(2)}
                transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                strokeLinecap="butt"
              />
            );
            offset += dash;
            return circle;
          })}
        </svg>
        <div className="display-ring__center">
          <span className="display-ring__total">{formatNumber(total)}</span>
          <span className="display-ring__caption">集群总数</span>
        </div>
      </div>
      <div className="display-ring__legend">
        {segments.map((seg) => (
          <div className="display-ring__row" key={seg.key}>
            <span>
              <i className={`display-status display-status--${seg.className}`} aria-hidden />
              {seg.label}
            </span>
            <b>{formatNumber(seg.value)}</b>
            <span className="display-ring__share">{total > 0 ? `${Math.round((seg.value / total) * 1000) / 10}%` : "—"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

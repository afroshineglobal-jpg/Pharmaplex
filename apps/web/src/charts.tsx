import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SalesReportDto } from '@pharmaplex/contracts';
import { formatDate, methodLabel, naira, nairaShort, sym } from './format';

/** Categorical slots in fixed order (validated for colour-blind separation). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#8b5cf6', '#64748b'] as const;
const GRID = '#e5e7eb';
const INK_2 = '#64748b';

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Round an axis maximum up to 1, 2 or 5 times a power of ten. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Compact money for axis ticks, from minor units as a number. */
const tick = (kobo: number) => {
  const n = kobo / 100;
  if (n >= 1_000_000) return `${sym()}${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${sym()}${Math.round(n / 1_000)}K`;
  return `${sym()}${n}`;
};

/** A bar segment with 4px rounded top corners when it is the top of its stack. */
function barPath(x: number, y: number, w: number, h: number, roundTop: boolean) {
  const r = roundTop ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ''}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + h}Z`;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function TableToggle({ children }: { children: ReactNode }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-teal-700">Show as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">{children}</div>
    </details>
  );
}

/** Daily sales, one column per day, stacked by branch. */
/** Stacked sales columns by branch, per day (or per week, with period="week"). */
export function DailySalesChart({ report, period = 'day' }: { report: Pick<SalesReportDto, 'locations' | 'days'>; period?: 'day' | 'week' }) {
  const label = period === 'week' ? 'Sales per week by branch' : 'Sales per day by branch';
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 220, left = 52, right = 8, top = 8, bottom = 24;
  const plotW = Math.max(width - left - right, 10), plotH = height - top - bottom;
  const locs = report.locations;
  const totals = report.days.map((d) => locs.reduce((t, l) => t + Number(d.salesKobo[l.id] ?? 0), 0));
  const max = niceMax(Math.max(...totals, 1));
  const band = plotW / report.days.length;
  const barW = Math.max(2, Math.min(24, band * 0.7));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const labelEvery = Math.ceil(report.days.length / Math.max(2, Math.floor(plotW / 64)));
  const h = hover !== null ? report.days[hover] : null;

  return (
    <div>
      <Legend items={locs.map((l, i) => ({ label: l.name, color: SERIES[i % SERIES.length]! }))} />
      <div ref={ref} className="relative mt-2" onPointerLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={label}>
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line x1={left} x2={width - right} y1={y(max * f)} y2={y(max * f)} stroke={GRID} strokeWidth={1} />
                <text x={left - 6} y={y(max * f)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: 'tabular-nums' }}>{tick(max * f)}</text>
              </g>
            ))}
            {report.days.map((d, i) => {
              const x = left + i * band + (band - barW) / 2;
              let base = 0;
              const present = locs.filter((l) => Number(d.salesKobo[l.id] ?? 0) > 0);
              return (
                <g key={d.date} opacity={hover === null || hover === i ? 1 : 0.55}>
                  {present.map((l, k) => {
                    const v = Number(d.salesKobo[l.id]);
                    const y0 = y(base), y1 = y(base + v);
                    base += v;
                    const gap = k > 0 ? 2 : 0; // surface gap between stacked segments
                    return <path key={l.id} d={barPath(x, y1, barW, Math.max(0, y0 - y1 - gap), k === present.length - 1)} fill={SERIES[locs.indexOf(l) % SERIES.length]} />;
                  })}
                  {i % labelEvery === 0 && (
                    <text x={left + i * band + band / 2} y={height - 6} textAnchor="middle" fontSize={11} fill={INK_2}>{formatDate(d.date).replace(/ \d{4}$/, '')}</text>
                  )}
                  <rect x={left + i * band} y={top} width={band} height={plotH} fill="transparent" onPointerMove={() => setHover(i)} />
                </g>
              );
            })}
            <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeWidth={1} />
          </svg>
        )}
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-40 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: Math.min(Math.max(left + hover * band + band / 2 - 80, 0), Math.max(width - 170, 0)) }}
          >
            <div className="text-slate-500">{period === 'week' ? `Week to ${formatDate(h.date)}` : `${formatDate(h.date)} · ${h.count} sales`}</div>
            <div className="text-sm font-semibold text-slate-900">{naira(String(totals[hover]))}</div>
            {locs.map((l, i) => (
              <div key={l.id} className="mt-0.5 flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="inline-block h-0.5 w-3" style={{ background: SERIES[i % SERIES.length] }} aria-hidden />{l.name}
                </span>
                <span className="font-medium text-slate-900">{naira(h.salesKobo[l.id] ?? '0')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <TableToggle>
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500"><tr><th className="py-1">{period === 'week' ? 'Week to' : 'Day'}</th>{locs.map((l) => <th key={l.id} className="py-1 text-right">{l.name}</th>)}<th className="py-1 text-right">Total</th></tr></thead>
          <tbody className="tabular-nums">
            {[...report.days].reverse().map((d, i) => (
              <tr key={d.date} className="border-t border-slate-100">
                <td className="py-1">{formatDate(d.date)}</td>
                {locs.map((l) => <td key={l.id} className="py-1 text-right">{naira(d.salesKobo[l.id] ?? '0')}</td>)}
                <td className="py-1 text-right font-medium">{naira(String(totals[totals.length - 1 - i]))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableToggle>
    </div>
  );
}

/** Best sellers by value: horizontal bars, value at the tip. */
export function TopProducts({ items }: { items: SalesReportDto['topProducts'] }) {
  const max = Math.max(...items.map((i) => Number(i.salesKobo)), 1);
  return (
    <ul className="space-y-2.5">
      {items.map((p) => {
        const share = Number(p.salesKobo) / max;
        return (
          <li key={p.productId} className="text-sm" title={`${p.name}: ${naira(p.salesKobo)}`}>
            <div className="mb-1 truncate text-slate-700">{p.name}</div>
            <div className="flex items-center gap-2">
              <div className="h-3.5 rounded-r" style={{ width: `${Math.max(share * 78, 1)}%`, background: SERIES[0] }} />
              <span className="whitespace-nowrap text-xs font-medium text-slate-700">{nairaShort(p.salesKobo)}</span>
            </div>
          </li>
        );
      })}
      {items.length === 0 && <li className="text-sm text-slate-500">No sales in this period.</li>}
    </ul>
  );
}


/** How customers paid: one whole split into parts. */
export function PaymentMix({ mix }: { mix: SalesReportDto['paymentMix'] }) {
  const total = mix.reduce((t, m) => t + Number(m.amountKobo), 0);
  // Tenders nobody used in the period are left out.
  const parts = mix.map((m, i) => ({ ...m, share: total ? Number(m.amountKobo) / total : 0, color: SERIES[i % SERIES.length]! })).filter((p) => p.share > 0);
  return (
    <div>
      <div className="flex h-7 gap-0.5" role="img" aria-label={parts.map((p) => `${methodLabel(p.method)} ${Math.round(p.share * 100)}%`).join(', ')}>
        {parts.filter((p) => p.share > 0).map((p) => (
          <div
            key={p.method}
            className="flex items-center rounded px-2 text-xs font-semibold"
            style={{ width: `${p.share * 100}%`, background: p.color, color: p.method === 'CASH' ? '#ffffff' : '#111827' }}
            title={`${methodLabel(p.method)}: ${naira(p.amountKobo)} (${Math.round(p.share * 100)}%)`}
          >
            {p.share >= 0.12 ? `${Math.round(p.share * 100)}%` : ''}
          </div>
        ))}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.method} className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-slate-600"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />{methodLabel(p.method)}</span>
            <span className="font-medium text-slate-800">{naira(p.amountKobo)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

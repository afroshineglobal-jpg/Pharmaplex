import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ProductInfoDto, TillProductDto } from '@pharmaplex/contracts';
import { saltKey, saltsOf } from '@pharmaplex/domain';
import { api } from './api';
import { naira, packs } from './format';

/** The till already holds the catalogue, so its cards work offline: other products with the same salts come from that list. */
export function tillInfo(p: TillProductDto, all: TillProductDto[]): ProductInfoDto {
  const key = saltKey(p.genericName);
  return {
    productId: p.productId, name: p.name, genericName: p.genericName, salts: saltsOf(p.genericName), strength: p.strength,
    dosageForm: p.dosageForm, category: p.category, manufacturer: p.manufacturer, description: p.description, uses: p.uses,
    prescriptionOnly: p.prescriptionOnly, packSize: p.packSize, unitName: p.unitName, packPriceKobo: p.packPriceKobo,
    similar: all
      .filter((o) => o.productId !== p.productId && o.onHand > 0 && saltKey(o.genericName) === key)
      .sort((a, b) => Number(b.dosageForm === p.dosageForm) - Number(a.dosageForm === p.dosageForm) || b.onHand - a.onHand)
      .slice(0, 12)
      .map((o) => ({
        productId: o.productId, name: o.name, manufacturer: o.manufacturer, strength: o.strength, dosageForm: o.dosageForm,
        packSize: o.packSize, unitName: o.unitName, packPriceKobo: o.packPriceKobo, onHand: o.onHand,
      })),
  };
}

const cache = new Map<string, Promise<ProductInfoDto>>();
/** Product info from the server, asked for once per product and location while the page is open. */
export function remoteInfo(productId: string, locationId?: string) {
  const key = `${productId}:${locationId ?? ''}`;
  let p = cache.get(key);
  if (!p) {
    p = api.productInfo(productId, locationId);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}
export const forgetInfo = () => cache.clear();

/** The description card: what it is, who makes it, its salts and uses, and other makers of the same salts in stock. */
export function InfoCard({ info, onPick, compact = false }: { info: ProductInfoDto; onPick?: (productId: string) => void; compact?: boolean }) {
  return (
    <div className="space-y-2.5 text-sm">
      {!compact && (
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold leading-snug">{info.name}</div>
            {info.prescriptionOnly && <span className="shrink-0 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">℞ Prescription</span>}
          </div>
          <div className="text-xs text-slate-500">{info.dosageForm}{info.strength ? ` · ${info.strength}` : ''} · {info.category} · {naira(info.packPriceKobo)}{info.packSize > 1 ? ` per pack of ${info.packSize}` : ''}</div>
        </div>
      )}
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1.5">
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Manufacturer</dt>
        <dd>{info.manufacturer ?? <span className="text-slate-400">Not given</span>}</dd>
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Major salts</dt>
        <dd className="flex flex-wrap gap-1">{info.salts.map((s) => <span key={s} className="rounded bg-teal-50 px-1.5 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200">{s}</span>)}{info.strength && <span className="text-xs text-slate-500">{info.strength}</span>}</dd>
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">About</dt>
        <dd>{info.description ?? <span className="text-slate-400">No description yet</span>}</dd>
        <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Major uses</dt>
        <dd>{info.uses ?? <span className="text-slate-400">Not given</span>}</dd>
      </dl>
      <div>
        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Same salts, in stock</div>
        {info.similar.length === 0 ? <p className="text-xs text-slate-500">No other product with these salts is in stock.</p> : (
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {info.similar.map((s) => {
              const row = (
                <>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block text-xs text-slate-500">{s.manufacturer ?? 'Maker not given'}{s.manufacturer && s.manufacturer === info.manufacturer ? ' (same maker)' : ''} · {s.dosageForm}{s.strength ? ` ${s.strength}` : ''}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs"><span className="block font-semibold text-teal-800">{naira(s.packPriceKobo)}</span><span className="text-slate-500">{packs(s.onHand, s.packSize, s.unitName)}</span></span>
                </>
              );
              return (
                <li key={s.productId}>
                  {onPick
                    ? <button onClick={() => onPick(s.productId)} className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-slate-50">{row}</button>
                    : <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">{row}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {!compact && <p className="text-[11px] text-slate-400">General information. Follow the leaflet and the pharmacist.</p>}
    </div>
  );
}

const WIDTH = 360;

/**
 * Shows the product card after a short hover over the children, or when the ⓘ
 * button inside them is tapped (for tablets, which have no hover). The card
 * sits beside the product and stays open while the pointer is over it.
 */
export function HoverInfo({ load, onPick, children, className }: {
  load: () => ProductInfoDto | Promise<ProductInfoDto>; onPick?: (productId: string) => void; children: (infoButton: ReactNode) => ReactNode; className?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<ProductInfoDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const show = () => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const maxTop = window.innerHeight - 420;
    if (r.right + 8 + WIDTH < window.innerWidth) setPos({ left: r.right + 8, top: Math.max(8, Math.min(r.top, maxTop)) });
    else if (r.left - 8 - WIDTH > 0) setPos({ left: r.left - 8 - WIDTH, top: Math.max(8, Math.min(r.top, maxTop)) });
    // A wide row (the stock list): open just under it, or above it near the bottom of the screen.
    else setPos({ left: Math.min(r.left + 24, window.innerWidth - WIDTH - 8), top: r.bottom + 420 < window.innerHeight ? r.bottom + 4 : Math.max(8, r.top - 424) });
    setOpen(true);
    setFailed(false);
    Promise.resolve(load()).then(setInfo).catch(() => setFailed(true));
  };
  const enter = () => { window.clearTimeout(timer.current); if (!open) timer.current = window.setTimeout(show, 350); };
  const leave = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 200); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const scroll = () => setOpen(false);
    window.addEventListener('keydown', close);
    window.addEventListener('scroll', scroll, true);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('scroll', scroll, true); };
  }, [open]);

  const button = (
    <span
      role="button" tabIndex={0} aria-label="About this product" title="About this product"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (open) setOpen(false); else show(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); show(); } }}
      className="inline-grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full bg-sky-50 text-[11px] font-bold text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100"
    >i</span>
  );

  return (
    <div ref={anchor} onMouseEnter={enter} onMouseLeave={leave} className={className}>
      {children(button)}
      {open && pos && createPortal(
        <div
          role="dialog" aria-label={info ? `About ${info.name}` : 'About this product'}
          onMouseEnter={() => window.clearTimeout(timer.current)} onMouseLeave={leave}
          style={{ left: pos.left, top: pos.top, width: WIDTH }}
          className="fixed z-40 max-h-[80vh] overflow-y-auto rounded-xl bg-white p-4 text-slate-900 shadow-2xl ring-1 ring-slate-200"
        >
          {failed ? <p className="text-sm text-slate-500">Could not load the details. Check the connection.</p>
            : info ? <InfoCard info={info} onPick={onPick ? (id) => { setOpen(false); onPick(id); } : undefined} />
              : <p className="text-sm text-slate-500">Loading…</p>}
        </div>,
        document.body,
      )}
    </div>
  );
}

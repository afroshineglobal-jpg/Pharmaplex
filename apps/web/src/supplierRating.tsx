import type { SupplierScorecard } from '@pharmaplex/contracts';
import { purchasingApi } from '@pharmaplex/api-client';
import { useEffect, useState } from 'react';
import { v1 } from './app/api';

export const purchasing = purchasingApi(v1);

/** Every supplier's rating, loaded once per page. */
export function useScorecards() {
  const [cards, setCards] = useState<SupplierScorecard[] | null>(null);
  const load = () => purchasing.scorecards().then((r) => setCards(r.data)).catch(() => setCards([]));
  useEffect(() => { load(); }, []);
  return { cards, reload: load };
}

/** 0–5 stars, with halves, and the number beside them. */
export function Stars({ score, size = 'sm' }: { score: number | null; size?: 'sm' | 'lg' }) {
  if (score === null) return <span className="text-xs text-slate-500">Not rated yet</span>;
  const cls = size === 'lg' ? 'text-xl' : 'text-sm';
  return (
    <span className="inline-flex items-center gap-1" title={`${score.toFixed(1)} out of 5`} aria-label={`Rated ${score.toFixed(1)} out of 5`}>
      <span className={`relative leading-none ${cls}`} aria-hidden>
        <span className="text-slate-300">★★★★★</span>
        <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-amber-400" style={{ width: `${(score / 5) * 100}%` }}>★★★★★</span>
      </span>
      <span className="text-xs font-semibold text-slate-700">{score.toFixed(1)}</span>
    </span>
  );
}

const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

/** The facts behind a rating, for cards and the comparison table. */
export function RatingFacts({ card }: { card: SupplierScorecard }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
      <span title="Deliveries that arrived by the expected date">On time {pct(card.onTimePercent)}</span>
      <span title="Packs delivered out of packs ordered">Complete {pct(card.fillRatePercent)}</span>
      <span title="100 means always the cheapest catalogue price">Price {card.priceIndex === null ? '—' : `${card.priceIndex}/100`}</span>
      <span>Owner {card.ownerStars === null ? '—' : `${card.ownerStars}★`}</span>
    </div>
  );
}

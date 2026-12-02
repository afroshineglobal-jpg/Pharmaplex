import { vatOn } from './money.js';

export class LooseUnitsNotAllowedError extends Error {
  constructor(public readonly packSize: number) {
    super(`This product is sold in whole packs of ${packSize} only`);
  }
}

export interface PriceInput {
  /** Base units sold */
  quantity: number;
  packSize: number;
  packPriceKobo: bigint;
  packCostKobo: bigint;
  sellLooseUnits: boolean;
  vatExempt: boolean;
  /** The company's tax rate in basis points (Settings); 7.5% if not given */
  taxBps?: number;
}

export interface LinePrice {
  packs: number;
  loose: number;
  /** Before VAT */
  amountKobo: bigint;
  vatKobo: bigint;
  costKobo: bigint;
}

/** Price of one loose unit: the pack price shared out, rounded up to the kobo. */
export function looseUnitPriceKobo(packPriceKobo: bigint, packSize: number): bigint {
  const size = BigInt(Math.max(packSize, 1));
  return (packPriceKobo + size - 1n) / size;
}

/**
 * Whole packs at the pack price, the rest at the loose unit price. VAT at
 * 7.5% on top unless the product is exempt (most medicines in Nigeria are).
 */
export function priceLine(p: PriceInput): LinePrice {
  const size = Math.max(p.packSize, 1);
  const packs = Math.floor(p.quantity / size);
  const loose = p.quantity % size;
  if (loose > 0 && !p.sellLooseUnits) throw new LooseUnitsNotAllowedError(size);
  const amountKobo = BigInt(packs) * p.packPriceKobo + BigInt(loose) * looseUnitPriceKobo(p.packPriceKobo, size);
  const costKobo = (BigInt(p.quantity) * p.packCostKobo) / BigInt(size);
  return { packs, loose, amountKobo, vatKobo: p.vatExempt ? 0n : vatOn(amountKobo, BigInt(p.taxBps ?? 750)), costKobo };
}

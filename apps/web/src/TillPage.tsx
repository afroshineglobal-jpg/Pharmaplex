import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CreateSaleRequest, PaymentMethod, SaleDto, SessionUser, ShiftDto, TillDiscountCodeDto, TillLoyaltyDto, TillProductDto } from '@pharmaplex/contracts';
import { codeDiscountKobo, DiscountCodeError, displayPhone, looseUnitPriceKobo, maxRedeemablePoints, pointsEarned, priceBasket, priceLine, type PricedBasket } from '@pharmaplex/domain';
import { api, ApiError, isTemporary } from './api';
import { pendingUnits, type OutboxEntry, type PendingPrescription } from './offline/outbox';
import { sendPrescriptions, tillCache, useTillSync } from './offline/till';
import {
  checkCode, codeRuleOf, CustomerHistory, CustomerPanel, DiscountPanel, lagosToday, PrescriptionDialog, QrScanDialog, rulesOf, rxLabel,
  type AttachedRx, type TillCustomer,
} from './TillCustomer';
import { currentCurrency, formatDateTime, methodLabel, naira, packs, paymentMethods, sym, taxBps, taxLabel, taxName } from './format';
import { useLocations } from './StockPage';
import { toneFor } from './categories';
import { ShelfChip } from './ui';
import { HoverInfo, tillInfo } from './ProductInfo';
import { Modal } from './Modal';

const ROLE_CAN_SELL = ['OWNER', 'PHARMACIST', 'CASHIER'];


interface CartLine {
  product: TillProductDto;
  /** Whole packs, or loose units */
  mode: 'pack' | 'unit';
  count: number;
}

const units = (l: CartLine) => (l.mode === 'pack' ? l.count * l.product.packSize : l.count);
const priceOf = (l: CartLine) =>
  priceLine({
    quantity: units(l), packSize: l.product.packSize, packPriceKobo: BigInt(l.product.packPriceKobo),
    packCostKobo: BigInt(l.product.packCostKobo), sellLooseUnits: l.product.sellLooseUnits, vatExempt: l.product.vatExempt, taxBps: taxBps(),
  });

/** "4,500" or "4500.50" to minor units; null if it isn't a sum of money. */
function parseNaira(text: string): bigint | null {
  const clean = text.replace(/[^\d.]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  return BigInt(whole ?? '0') * 100n + BigInt((frac + '00').slice(0, 2));
}
const toNairaInput = (kobo: bigint) => (kobo % 100n === 0n ? (kobo / 100n).toString() : (Number(kobo) / 100).toFixed(2));

export function TillPage({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const [shift, setShift] = useState<ShiftDto | null | undefined>(undefined);
  const [closedReport, setClosedReport] = useState<ShiftDto | null>(null);
  // Bumped whenever waiting sales reach the server, so the shelf counts reload.
  const [synced, setSynced] = useState(0);
  const refreshShift = useCallback(
    () =>
      api.currentShift()
        .then((s) => { setShift(s); tillCache.saveShift(user, s); })
        .catch(async (e) => setShift(isTemporary(e) ? (await tillCache.shift(user)) ?? null : null)),
    [user],
  );
  const onSent = useCallback(() => { refreshShift(); setSynced((n) => n + 1); }, [refreshShift]);
  const sync = useTillSync(user, onSent);
  useEffect(() => { refreshShift(); }, [refreshShift]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-600 text-white shadow print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15 text-lg font-black ring-1 ring-white/30" aria-hidden>℞</span>
            <span className="text-lg font-bold tracking-tight">PharmaPlex Till</span>
            {shift && <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-sm ring-1 ring-white/25">{shift.locationName}</span>}
            <ConnectionPill online={sync.online} entries={sync.entries} />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="hidden text-teal-50 sm:inline">{user.fullName}</span>
            <a href="#/customers" className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Customers</a>
            {user.role !== 'CASHIER' && <a href="#/" className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Back office</a>}
            <button onClick={onSignOut} className="rounded-md bg-white/10 px-3 py-1 ring-1 ring-white/30 hover:bg-white/20">Sign out</button>
          </div>
        </div>
      </header>
      {!ROLE_CAN_SELL.includes(user.role) ? (
        <p className="m-6 rounded-lg bg-white p-6 text-sm text-slate-600">Your role can't sell at the till. Ask the owner to make you a cashier.</p>
      ) : shift === undefined ? (
        <p className="p-6 text-sm text-slate-500">Loading…</p>
      ) : closedReport ? (
        <ShiftReport report={closedReport} onDone={() => { setClosedReport(null); refreshShift(); }} />
      ) : shift === null ? (
        <OpenShift user={user} online={sync.online} onOpened={(s) => { setShift(s); tillCache.saveShift(user, s); }} />
      ) : (
        <Till user={user} shift={shift} sync={sync} synced={synced} onSaleDone={refreshShift} onClosed={(s) => { tillCache.saveShift(user, null); setClosedReport(s); }} />
      )}
    </div>
  );
}

type TillSync = ReturnType<typeof useTillSync>;

function ConnectionPill({ online, entries }: { online: boolean; entries: OutboxEntry[] }) {
  const waiting = entries.filter((e) => e.status === 'pending').length;
  const failed = entries.length - waiting;
  const [tone, label] = !online
    ? ['bg-rose-500 ring-rose-300', waiting ? `Offline · ${waiting} waiting to send` : 'Offline · still selling']
    : waiting
      ? ['bg-amber-500 ring-amber-300', `Sending ${waiting}…`]
      : ['bg-emerald-500/80 ring-emerald-300', 'Online'];
  return (
    <span role="status" className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium text-white ring-1 ${tone}`}>
      <span className={`h-2 w-2 rounded-full bg-white ${online ? '' : 'animate-pulse'}`} />
      {label}{failed > 0 && ` · ${failed} ${failed === 1 ? 'needs' : 'need'} attention`}
    </span>
  );
}

function OpenShift({ user, online, onOpened }: { user: SessionUser; online: boolean; onOpened: (s: ShiftDto) => void }) {
  const branches = useLocations().filter((l) => l.kind === 'BRANCH');
  const [locationId, setLocationId] = useState(user.locationId ?? '');
  const [float, setFloat] = useState('20000');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!locationId && branches[0] && user.role === 'OWNER') setLocationId(branches[0].id); }, [branches.length]);

  const open = async () => {
    const kobo = parseNaira(float);
    if (kobo === null) return setError('Enter the float, for example 50');
    setBusy(true);
    setError('');
    try {
      onOpened(await api.openShift({ locationId, openingFloatKobo: kobo.toString() }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the shift');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-10 w-full max-w-md px-4">
      <div className="overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-slate-200">
        <div className="bg-gradient-to-br from-emerald-500 to-teal-600 px-6 py-5 text-white">
          <p className="text-sm text-emerald-50">Good to see you, {user.fullName.split(' ')[0]}</p>
          <h1 className="text-2xl font-bold">Open your shift</h1>
        </div>
        <div className="space-y-4 p-6">
          {user.role === 'OWNER' ? (
            <label className="block text-sm font-medium">Branch
              <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          ) : (
            <p className="text-sm text-slate-600">Branch: <b>{branches.find((b) => b.id === locationId)?.name ?? '…'}</b></p>
          )}
          <label className="block text-sm font-medium">Cash in the drawer to start (float)
            <div className="mt-1 flex items-center rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-teal-600/30">
              <span className="pl-3 text-slate-500">{sym()}</span>
              <input className="w-full rounded-lg px-2 py-2.5 text-lg outline-none" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} />
            </div>
          </label>
          {!online && <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">You're offline. A shift needs the internet to open; once it is open, the till keeps selling without it.</p>}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={busy || !locationId} onClick={open} className="w-full rounded-lg bg-gradient-to-r from-teal-700 to-emerald-600 py-3 text-base font-semibold text-white shadow hover:brightness-110 disabled:opacity-60">
            {busy ? 'Opening…' : 'Open shift'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Till({ user, shift, sync, synced, onSaleDone, onClosed }: {
  user: SessionUser; shift: ShiftDto; sync: TillSync; synced: number; onSaleDone: () => void; onClosed: (s: ShiftDto) => void;
}) {
  const [serverProducts, setServerProducts] = useState<TillProductDto[] | null>(null);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notice, setNotice] = useState('');
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<{ sale: SaleDto; pending: boolean } | null>(null);
  const [closing, setClosing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [customer, setCustomer] = useState<TillCustomer | null>(null);
  const [rxFor, setRxFor] = useState<Record<string, AttachedRx>>({});
  /** Prescription-only products sold without a prescription, with the reason given (may be empty) */
  const [bypass, setBypass] = useState<Record<string, string>>({});
  const [bypassing, setBypassing] = useState<string | null>(null);
  const [bypassReason, setBypassReason] = useState('');
  const [code, setCode] = useState<TillDiscountCodeDto | null>(null);
  const [redeem, setRedeem] = useState(0);
  const [loyalty, setLoyalty] = useState<TillLoyaltyDto | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [checkingRx, setCheckingRx] = useState(false);
  const [scanning, setScanning] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Loyalty rules and discount codes, kept on the device for offline use.
  useEffect(() => {
    api.tillLoyalty(shift.locationId)
      .then((l) => { setLoyalty(l); tillCache.saveLoyalty(user, shift.locationId, l); })
      .catch(async () => setLoyalty((await tillCache.loyalty(user, shift.locationId)) ?? null));
  }, [shift.locationId, synced]);

  const changeCustomer = (c: TillCustomer | null) => {
    setCustomer(c);
    setRedeem(0);
    // Prescriptions belong to a customer: a different customer needs their own.
    setRxFor((r) => Object.fromEntries(Object.entries(r).filter(([, x]) => !!c && x.pending?.request.customer.phone === c.phone)));
  };
  const applyCode = async (text: string) => {
    const r = await checkCode(text, loyalty, shift.locationId, customer, sync.online);
    if ('problem' in r) return r.problem;
    setCode(r.code);
    return null;
  };

  // The product list comes from the server when it can, else from the copy kept on this device.
  const loadProducts = () =>
    api.tillProducts(shift.locationId)
      .then((rows) => { setServerProducts(rows); tillCache.saveProducts(user, shift.locationId, rows); })
      .catch(async (e) => {
        if (isTemporary(e)) sync.setOnline(false);
        setServerProducts((await tillCache.products(user, shift.locationId)) ?? []);
      });
  useEffect(() => { loadProducts(); }, [shift.locationId, synced]);

  // What is on the shelf: the server's count less the sales still waiting on this device.
  const products = useMemo(() => {
    if (!serverProducts) return null;
    const waiting = pendingUnits(sync.entries, shift.locationId);
    return serverProducts.map((p) => ({ ...p, onHand: Math.max(0, p.onHand - (waiting.get(p.productId) ?? 0)) }));
  }, [serverProducts, sync.entries, shift.locationId]);
  const onHandOf = (productId: string) => products?.find((p) => p.productId === productId)?.onHand ?? 0;

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products ?? [];
    if (!q) return list.filter((p) => p.onHand > 0);
    return list.filter((p) => p.barcode === q || p.name.toLowerCase().includes(q) || p.genericName.toLowerCase().includes(q) || p.sku.toLowerCase() === q);
  }, [products, search]);

  const add = (p: TillProductDto) => {
    setNotice('');
    if (p.onHand <= 0) return setNotice(`${p.name} is out of stock here.`);
    setCart((c) => {
      const i = c.findIndex((l) => l.product.productId === p.productId);
      // Products too small for a whole pack on the shelf start as loose units.
      const mode = p.packSize > 1 && p.sellLooseUnits && p.onHand < p.packSize ? 'unit' : 'pack';
      if (i < 0) return [...c, { product: p, mode, count: 1 }];
      return c.map((l, j) => (j === i ? { ...l, count: l.count + 1 } : l));
    });
    setSearch('');
    searchRef.current?.focus();
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') setSearch('');
    if (e.key !== 'Enter') return;
    const q = search.trim();
    if (!q) return;
    const exact = (products ?? []).find((p) => p.barcode === q || p.sku.toLowerCase() === q.toLowerCase());
    if (exact) return add(exact);
    if (shown.length === 1 && shown[0]) return add(shown[0]);
    // A scanned or typed discount code (a QR code read by the scanner arrives here too).
    if (!shown.length && /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(q) && /[A-Za-z]/.test(q)) {
      applyCode(q).then((problem) => {
        if (problem) setNotice(problem);
        else { setSearch(''); setNotice(`Discount code ${q.toUpperCase()} applied.`); }
      });
      return;
    }
    setNotice(shown.length ? 'Several products match. Tap the one you want.' : `Nothing matches “${q}”.`);
  };

  const update = (i: number, change: Partial<CartLine>) => setCart((c) => c.map((l, j) => (j === i ? { ...l, ...change } : l)).filter((l) => l.count > 0));

  const priced = cart.map((l) => ({ line: l, price: priceOf(l), over: units(l) > onHandOf(l.product.productId) }));
  const rules = rulesOf(loyalty);
  const basketLines = priced.map(({ line: l, price }) => ({
    amountKobo: price.amountKobo, vatExempt: l.product.vatExempt,
    eligible: !l.product.prescriptionOnly || rules.prescriptionItemsEligible,
    codeApplies: !code || !code.productIds.length || code.productIds.includes(l.product.productId),
  }));
  let codeKobo = 0n;
  let codeError = '';
  if (code && cart.length) {
    const base = basketLines.reduce((t, b) => t + (b.eligible && b.codeApplies ? b.amountKobo : 0n), 0n);
    try { codeKobo = codeDiscountKobo(codeRuleOf(code), base); } catch (e) { codeError = e instanceof DiscountCodeError ? e.message : 'The code can’t be used'; }
  }
  const room = priceBasket(basketLines, { codeKobo, pointsKobo: 0n, taxBps: taxBps() }).pointsRoomKobo;
  const balance = customer?.known?.pointsBalance ?? null;
  const maxPoints = balance ? maxRedeemablePoints(balance, room, rules) : 0;
  const points = sync.online ? Math.min(redeem, maxPoints) : 0;
  const basket: PricedBasket = priceBasket(basketLines, { codeKobo, pointsKobo: BigInt(points) * rules.pointValueKobo, taxBps: taxBps() });
  const { subtotalKobo: subtotal, vatKobo: vat, totalKobo: total } = basket;
  const needsRx = priced.filter(({ line: l }) => l.product.prescriptionOnly && !rxFor[l.product.productId] && bypass[l.product.productId] === undefined).map(({ line: l }) => l.product);
  const blockReason = priced.some((x) => x.over) ? 'Some items are more than the shelf holds'
    : needsRx.length ? `${needsRx.map((p) => p.name).join(', ')} ${needsRx.length === 1 ? 'needs' : 'need'} a prescription: upload it, or sell without one`
      : codeError ? `${codeError}. Remove the code to go on.`
        : points > 0 && points < rules.minRedeemPoints ? `Use at least ${rules.minRedeemPoints} points, or none` : '';
  const blocked = !!blockReason;
  const onFile = (productId: string) =>
    (customer?.known?.prescriptions ?? []).find((p) => p.productIds.includes(productId) && p.validUntil >= lagosToday() && (p.kind === 'OVERRIDE' || p.hasFile));
  const extras: SaleExtras = {
    customer: customer ? { phone: customer.phone, fullName: customer.fullName } : undefined,
    customerName: customer?.fullName ?? null,
    discountCode: code && codeKobo > 0n ? code.code : undefined,
    codeLimited: !!code?.limited,
    redeemPoints: points > 0 ? points : undefined,
    prescriptionIds: Object.fromEntries(Object.entries(rxFor).map(([k, v]) => [k, v.id])),
    bypass,
    pending: [...new Map(Object.values(rxFor).filter((x) => x.pending).map((x) => [x.id, x.pending!])).values()],
    basket,
    earnEstimate: customer ? pointsEarned(basket.earnBaseKobo, rules) : 0,
  };

  const completed = (sale: SaleDto, pending: boolean) => {
    setPaying(false);
    setCart([]);
    setReceipt({ sale, pending });
    setCustomer(null); setRxFor({}); setBypass({}); setCode(null); setRedeem(0);
    if (!pending) { loadProducts(); onSaleDone(); }
  };

  return (
    <div className="grid flex-1 gap-4 p-4 lg:grid-cols-[1fr_400px] print:hidden">
      <section className="flex min-w-0 flex-col gap-3">
        <ShiftBar shift={shift} sync={sync} onClose={() => setClosing(true)} onReview={() => setReviewing(true)} />
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden>⌕</span>
          <input
            ref={searchRef}
            autoFocus
            value={search}
            onChange={(e) => { setSearch(e.target.value); setNotice(''); }}
            onKeyDown={onSearchKey}
            placeholder="Scan a barcode, or type a product name"
            aria-label="Scan or search"
            className="w-full rounded-xl border-0 bg-white py-3.5 pl-10 pr-4 text-base shadow-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        {notice && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">{notice}</p>}
        {!products ? <p className="text-sm text-slate-500">Loading products…</p> : (
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {shown.slice(0, 40).map((p) => (
              <li key={p.productId}>
                <HoverInfo
                  className="h-full"
                  load={() => tillInfo(p, products)}
                  onPick={(id) => { const alt = products.find((x) => x.productId === id); if (alt) add(alt); }}
                >{(infoButton) => (
                <button
                  onClick={() => add(p)}
                  disabled={p.onHand <= 0}
                  className="group flex h-full w-full flex-col overflow-hidden rounded-xl bg-white text-left shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md disabled:opacity-50"
                >
                  <span className={`h-1.5 w-full bg-gradient-to-r ${toneFor(p.category)}`} />
                  <span className="flex flex-1 flex-col gap-1 p-3">
                    <span className="line-clamp-2 text-sm font-semibold leading-snug">{p.name}</span>
                    <span className="flex flex-wrap items-center gap-1 text-xs text-slate-500">{p.category}{p.prescriptionOnly ? ' · Rx' : ''}{p.shelfCode && <ShelfChip code={p.shelfCode} />}<span className="ml-auto">{infoButton}</span></span>
                    <span className="mt-auto pt-1">
                      <span className="block text-base font-bold text-teal-800">{naira(p.packPriceKobo)}{p.packSize > 1 && <span className="text-xs font-normal text-slate-500"> /pack</span>}</span>
                      <span className={`block text-xs ${p.onHand <= 0 ? 'text-red-600' : 'text-slate-500'}`}>{p.onHand <= 0 ? 'Out of stock' : `${packs(p.onHand, p.packSize, p.unitName)} here`}</span>
                    </span>
                  </span>
                </button>
                )}</HoverInfo>
              </li>
            ))}
            {shown.length === 0 && <li className="col-span-full rounded-xl bg-white p-6 text-sm text-slate-500">No products to show.</li>}
          </ul>
        )}
      </section>

      <aside id="till-cart" className="mb-20 flex flex-col lg:mb-0 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 lg:sticky lg:top-4 lg:max-h-[calc(100vh-6rem)]">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold">Current sale</h2>
          {cart.length > 0 && <button className="text-sm text-slate-500 hover:text-red-600" onClick={() => setCart([])}>Clear</button>}
        </div>
        <CustomerPanel customer={customer} onChange={changeCustomer} online={sync.online} onHistory={setHistoryOf} />
        <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {priced.map(({ line: l, price, over }, i) => (
            <li key={l.product.productId} className="px-4 py-3">
              <div className="flex justify-between gap-2">
                <span className="text-sm font-medium">{l.product.name} {l.product.shelfCode && <ShelfChip code={l.product.shelfCode} />}</span>
                <span className="text-sm font-semibold">{naira(price.amountKobo + price.vatKobo)}</span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex items-center rounded-lg ring-1 ring-slate-200">
                  <button aria-label="One less" className="h-8 w-8 text-lg text-slate-600 hover:bg-slate-100" onClick={() => update(i, { count: l.count - 1 })}>−</button>
                  <span className="w-8 text-center text-sm font-semibold tabular-nums">{l.count}</span>
                  <button aria-label="One more" className="h-8 w-8 text-lg text-slate-600 hover:bg-slate-100" onClick={() => update(i, { count: l.count + 1 })}>+</button>
                </div>
                {l.product.packSize > 1 && l.product.sellLooseUnits ? (
                  <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs" role="group" aria-label="Sell as">
                    {(['pack', 'unit'] as const).map((m) => (
                      <button key={m} onClick={() => update(i, { mode: m })} className={`rounded-md px-2.5 py-1 ${l.mode === m ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-slate-600'}`}>
                        {m === 'pack' ? `Packs of ${l.product.packSize}` : `${l.product.unitName}s`}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">{l.product.packSize > 1 ? `Packs of ${l.product.packSize} only` : l.product.unitName}</span>
                )}
              </div>
              <div className={`mt-1 text-xs ${over ? 'text-red-600' : 'text-slate-500'}`}>
                {over
                  ? `Only ${packs(onHandOf(l.product.productId), l.product.packSize, l.product.unitName)} here`
                  : l.mode === 'unit'
                    ? `${naira(looseUnitPriceKobo(BigInt(l.product.packPriceKobo), l.product.packSize))} each`
                    : `${naira(l.product.packPriceKobo)} ${l.product.packSize > 1 ? 'a pack' : 'each'}`}
                {price.vatKobo > 0n && ` · plus ${taxName()}`}
              </div>
              {l.product.prescriptionOnly && (rxFor[l.product.productId] ? (
                <div className="mt-1.5 flex items-start justify-between gap-2 rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-800 ring-1 ring-emerald-200">
                  <span>℞ {rxFor[l.product.productId]!.label}</span>
                  <button className="shrink-0 underline" onClick={() => setRxFor((r) => { const { [l.product.productId]: _gone, ...rest } = r; return rest; })}>Remove</button>
                </div>
              ) : bypass[l.product.productId] !== undefined ? (
                <div className="mt-1.5 flex items-start justify-between gap-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900 ring-1 ring-amber-300">
                  <span>⚠ Selling without a prescription{bypass[l.product.productId] ? `: ${bypass[l.product.productId]}` : ''}. It will show as bypassed in the history.</span>
                  <button className="shrink-0 underline" onClick={() => setBypass((b) => { const { [l.product.productId]: _gone, ...rest } = b; return rest; })}>Undo</button>
                </div>
              ) : bypassing === l.product.productId ? (
                <div className="mt-1.5 space-y-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 ring-1 ring-amber-300">
                  <div className="font-semibold">Sell {l.product.name} without a prescription?</div>
                  <div>The sale and the customer’s history will show “prescription bypassed” with your name.</div>
                  <input autoFocus className="w-full rounded border border-amber-300 bg-white px-2 py-1" placeholder="Reason (optional), e.g. customer brings it tomorrow" maxLength={200}
                    value={bypassReason} onChange={(e) => setBypassReason(e.target.value)} />
                  <div className="flex gap-1.5">
                    <button onClick={() => { setBypass((b) => ({ ...b, [l.product.productId]: bypassReason.trim() })); setBypassing(null); setBypassReason(''); }} className="rounded bg-amber-600 px-2 py-0.5 font-semibold text-white hover:bg-amber-700">Yes, sell without</button>
                    <button onClick={() => { setBypassing(null); setBypassReason(''); }} className="rounded bg-white px-2 py-0.5 ring-1 ring-amber-300">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 space-y-1 rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-800 ring-1 ring-rose-200">
                  <div className="font-semibold">℞ Prescription required. Please upload it.</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(() => {
                      const rx = onFile(l.product.productId);
                      return rx && (
                        <button onClick={() => setRxFor((r) => ({ ...r, [l.product.productId]: { id: rx.id, label: `On file: ${rxLabel(rx)}` } }))} className="rounded bg-white px-2 py-0.5 font-medium ring-1 ring-rose-300 hover:bg-rose-100">
                          Use prescription on file ({rx.prescriber ?? 'valid'} to {rx.validUntil})
                        </button>
                      );
                    })()}
                    {customer
                      ? <button onClick={() => setCheckingRx(true)} className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700">Upload prescription</button>
                      : <span className="py-0.5">Add the customer’s phone number to upload it.</span>}
                    <button onClick={() => { setBypassing(l.product.productId); setBypassReason(''); }} className="rounded bg-white px-2 py-0.5 text-rose-700 ring-1 ring-rose-300 hover:bg-rose-100">Sell without prescription</button>
                  </div>
                </div>
              ))}
            </li>
          ))}
          {cart.length === 0 && <li className="px-4 py-10 text-center text-sm text-slate-500">Scan or tap a product to start a sale.</li>}
        </ul>
        <DiscountPanel
          code={code} codeError={codeError} onApply={applyCode} onRemove={() => setCode(null)} onScan={() => setScanning(true)}
          pointsBalance={balance} maxPoints={maxPoints} minPoints={rules.minRedeemPoints} redeem={points} setRedeem={setRedeem}
          pointValueKobo={rules.pointValueKobo} online={sync.online} hasCustomer={!!customer?.known}
        />
        <dl className="space-y-1 border-t border-slate-100 px-4 py-3 text-sm">
          {(basket.codeKobo > 0n || basket.pointsKobo > 0n) && <div className="flex justify-between text-slate-600"><dt>Items</dt><dd>{naira(basket.grossKobo)}</dd></div>}
          {basket.codeKobo > 0n && <div className="flex justify-between text-fuchsia-700"><dt>Code {code?.code}</dt><dd>−{naira(basket.codeKobo)}</dd></div>}
          {basket.pointsKobo > 0n && <div className="flex justify-between text-teal-700"><dt>{points.toLocaleString()} points</dt><dd>−{naira(basket.pointsKobo)}</dd></div>}
          <div className="flex justify-between text-slate-600"><dt>Subtotal</dt><dd>{naira(subtotal)}</dd></div>
          <div className="flex justify-between text-slate-600"><dt>{taxLabel()}</dt><dd>{naira(vat)}</dd></div>
          <div className="flex items-baseline justify-between pt-1"><dt className="font-semibold">Total</dt><dd className="text-3xl font-black tracking-tight text-teal-800">{naira(total)}</dd></div>
        </dl>
        <div className="p-4 pt-0">
          {cart.length > 0 && blockReason && <p className="mb-2 text-xs text-rose-700">{blockReason}</p>}
          {cart.length > 0 && !blocked && extras.earnEstimate > 0 && <p className="mb-2 text-xs text-teal-700">{customer?.fullName.split(' ')[0]} earns about {extras.earnEstimate.toLocaleString()} points on this sale.</p>}
          <button
            disabled={cart.length === 0 || blocked}
            onClick={() => setPaying(true)}
            className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-lg font-bold text-white shadow hover:brightness-110 disabled:opacity-50"
          >
            Take payment
          </button>
        </div>
      </aside>

      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur lg:hidden">
          <button onClick={() => document.getElementById('till-cart')?.scrollIntoView({ behavior: 'smooth' })} className="text-left">
            <span className="block text-xs text-slate-500">{cart.length} {cart.length === 1 ? 'item' : 'items'} · view sale</span>
            <span className="block text-xl font-black text-teal-800">{naira(total)}</span>
          </button>
          <button disabled={blocked} onClick={() => setPaying(true)} className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-3 font-bold text-white shadow disabled:opacity-50">Take payment</button>
        </div>
      )}
      {paying && <PayDialog shift={shift} sync={sync} cart={cart} extras={extras} onCancel={() => setPaying(false)} onDone={completed} />}
      {checkingRx && customer && (
        <PrescriptionDialog
          user={user} locationId={shift.locationId} customer={customer} products={needsRx}
          onCancel={() => setCheckingRx(false)}
          onAttached={(ids, rx) => {
            setRxFor((r) => ({ ...r, ...Object.fromEntries(ids.map((id) => [id, rx])) }));
            setBypass((b) => Object.fromEntries(Object.entries(b).filter(([id]) => !ids.includes(id))));
            setCheckingRx(false);
          }}
        />
      )}
      {historyOf && <CustomerHistory customerId={historyOf} onClose={() => setHistoryOf(null)} />}
      {scanning && <QrScanDialog onClose={() => setScanning(false)} onCode={(t) => { setScanning(false); applyCode(t).then((p) => setNotice(p ?? `Discount code ${t.toUpperCase()} applied.`)); }} />}
      {receipt && <Receipt sale={receipt.sale} pending={receipt.pending} tenantName={user.tenant.name} details={user.tenant.receipt} onNext={() => { setReceipt(null); searchRef.current?.focus(); }} />}
      {reviewing && <NeedsAttention sync={sync} products={serverProducts ?? []} onClose={() => setReviewing(false)} />}
      {closing && <CloseShift shift={shift} onCancel={() => setClosing(false)} onClosed={(s) => { setClosing(false); onClosed(s); }} />}
    </div>
  );
}

function ShiftBar({ shift, sync, onClose, onReview }: { shift: ShiftDto; sync: TillSync; onClose: () => void; onReview: () => void }) {
  const waiting = sync.entries.filter((e) => e.status === 'pending');
  const failed = sync.entries.length - waiting.length;
  const waitingKobo = waiting.reduce((t, e) => t + BigInt(e.totalKobo), 0n);
  const canClose = sync.online && sync.entries.length === 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-2.5 shadow-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-1.5 font-medium text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />Shift open</span>
        <span className="text-slate-500">since {formatDateTime(shift.openedAt)}</span>
        <span><b>{shift.salesCount}</b> <span className="text-slate-500">sales</span></span>
        <span><b>{naira(shift.salesKobo)}</b> <span className="text-slate-500">taken</span></span>
        {waiting.length > 0 && (
          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800 ring-1 ring-amber-200">
            +{waiting.length} on this device ({naira(waitingKobo)}) waiting to send
          </span>
        )}
        {failed > 0 && (
          <button onClick={onReview} className="rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
            {failed} {failed === 1 ? 'sale needs' : 'sales need'} attention
          </button>
        )}
      </div>
      <button
        onClick={onClose}
        disabled={!canClose}
        title={canClose ? undefined : 'Send every sale on this device first: the till needs the internet to close a shift'}
        className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50"
      >
        Close shift
      </button>
    </div>
  );
}

/** Sales the server refused when they were sent (usually stock another till sold first). */
function NeedsAttention({ sync, products, onClose }: { sync: TillSync; products: TillProductDto[]; onClose: () => void }) {
  const failed = sync.entries.filter((e) => e.status === 'failed');
  const [confirm, setConfirm] = useState<string | null>(null);
  const name = (id: string) => products.find((p) => p.productId === id)?.name ?? 'A product';
  useEffect(() => { if (failed.length === 0) onClose(); }, [failed.length]);
  return (
    <Modal title="Sales that need attention" onClose={onClose}>
      <div className="space-y-3 p-5">
        <p className="text-sm text-slate-600">
          These were sold while the till was offline, but the server could not record them. Fix the cause (for example, receive or count
          the stock), then send again. Discard only a sale that did not really happen.
        </p>
        {failed.map((e) => (
          <div key={e.request.id} className="rounded-xl p-3 ring-1 ring-rose-200">
            <div className="flex justify-between text-sm">
              <span className="font-medium">{formatDateTime(e.request.soldAt ?? e.queuedAt)}</span>
              <span className="font-semibold">{naira(e.totalKobo)}</span>
            </div>
            <div className="text-xs text-slate-500">{e.request.lines.map((l) => `${name(l.productId)} × ${l.quantity}`).join(', ')}</div>
            <p className="mt-1 text-sm text-rose-700">{e.error}</p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => sync.box.retry(e.request.id).then(() => sync.syncNow())} className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white">Send again</button>
              {confirm === e.request.id ? (
                <button onClick={() => sync.box.discard(e.request.id)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white">Yes, discard it</button>
              ) : (
                <button onClick={() => setConfirm(e.request.id)} className="rounded-lg px-3 py-1.5 text-sm text-rose-700 ring-1 ring-rose-200">Discard</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

type PayMode = PaymentMethod | 'SPLIT';

/** What the sale carries besides its lines: the customer, prescriptions, code and points. */
interface SaleExtras {
  customer?: { phone: string; fullName: string };
  customerName: string | null;
  discountCode?: string;
  /** The code has use limits, so only the server can accept it */
  codeLimited: boolean;
  redeemPoints?: number;
  prescriptionIds: Record<string, string>;
  /** Prescription-only products sold without one: product id to the reason given */
  bypass: Record<string, string>;
  /** Prescriptions checked while offline, sent before the sale */
  pending: PendingPrescription[];
  basket: PricedBasket;
  earnEstimate: number;
}

/** The receipt for a sale kept on the device: the server gives the receipt number and batches when it arrives. */
function localSale(
  shift: ShiftDto, cart: CartLine[], x: SaleExtras,
  r: { id: string; soldAt: string; payments: { method: PaymentMethod; amountKobo: string; reference?: string }[] },
): SaleDto {
  const b = x.basket;
  const paid = r.payments.reduce((t, p) => t + BigInt(p.amountKobo), 0n);
  return {
    id: r.id, number: `OFFLINE-${r.id.slice(0, 8).toUpperCase()}`, shiftId: shift.id, madeOffline: true, source: 'POS',
    locationId: shift.locationId, locationName: shift.locationName, cashierName: shift.cashierName, soldAt: r.soldAt,
    itemCount: cart.length, totalKobo: b.totalKobo.toString(), methods: [...new Set(r.payments.map((p) => p.method))],
    customer: x.customer ? { id: '', phone: x.customer.phone, fullName: x.customer.fullName } : null,
    subtotalKobo: b.subtotalKobo.toString(), vatKobo: b.vatKobo.toString(), changeKobo: (paid - b.totalKobo).toString(),
    lines: cart.map((l, i) => ({
      productId: l.product.productId, productName: l.product.name, unitName: l.product.unitName, packSize: l.product.packSize,
      batchId: null, batchNumber: null, expiryDate: null, quantity: units(l),
      amountKobo: b.lines[i]!.amountKobo.toString(), vatKobo: b.lines[i]!.vatKobo.toString(), discountKobo: b.lines[i]!.discountKobo.toString(),
      prescriptionId: x.prescriptionIds[l.product.productId] ?? null,
      prescriptionBypassed: x.bypass[l.product.productId] !== undefined,
      bypassReason: x.bypass[l.product.productId] || null,
    })),
    payments: r.payments.map((p) => ({ method: p.method, amountKobo: p.amountKobo, reference: p.reference ?? null })),
    grossKobo: b.grossKobo.toString(), discountCode: x.discountCode ?? null, discountKobo: b.codeKobo.toString(),
    pointsRedeemed: 0, pointsKobo: '0', pointsEarned: 0, pointsBalance: null,
  };
}

function PayDialog({ shift, sync, cart, extras, onCancel, onDone }: {
  shift: ShiftDto; sync: TillSync; cart: CartLine[]; extras: SaleExtras; onCancel: () => void; onDone: (s: SaleDto, pending: boolean) => void;
}) {
  const total = extras.basket.totalKobo;
  const free = total === 0n;
  // The tenders switched on in Settings, in order; Split needs cash and one other.
  const tenders = paymentMethods().map((m) => m.method as PaymentMethod);
  const others = tenders.filter((m) => m !== 'CASH');
  const modes: PayMode[] = [...tenders, ...(tenders.includes('CASH') && others.length ? (['SPLIT'] as const) : [])];
  const [mode, setMode] = useState<PayMode>(modes[0] ?? 'CASH');
  const [tendered, setTendered] = useState(toNairaInput(total));
  const [reference, setReference] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitOther, setSplitOther] = useState<PaymentMethod>(others[0] ?? 'TRANSFER');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per sale: pressing Complete again after a network failure can't charge twice.
  const saleId = useRef(crypto.randomUUID());
  const soldAt = useRef<string | null>(null);

  // Quick cash buttons: the next round amounts in the company's banknotes.
  const bills = currentCurrency() === 'NGN' ? [100000n, 200000n, 500000n, 1000000n] : [500n, 1000n, 2000n, 5000n];
  const notes = [...new Set([total, ...bills.map((n) => ((total + n - 1n) / n) * n)])].slice(0, 4);
  const tenderedKobo = parseNaira(tendered);
  const splitCashKobo = parseNaira(splitCash || '0');

  let payments: { method: PaymentMethod; amountKobo: string; reference?: string }[] = [];
  let problem = '';
  if (free) {
    payments = [];
  } else if (mode === 'CASH') {
    if (tenderedKobo === null || tenderedKobo < total) problem = 'Cash received must cover the total';
    else payments = [{ method: 'CASH', amountKobo: tenderedKobo.toString() }];
  } else if (mode === 'SPLIT') {
    if (splitCashKobo === null || splitCashKobo <= 0n || splitCashKobo >= total) problem = 'Enter a cash part smaller than the total';
    else payments = [
      { method: 'CASH', amountKobo: splitCashKobo.toString() },
      { method: splitOther, amountKobo: (total - splitCashKobo).toString(), ...(reference.trim() ? { reference: reference.trim() } : {}) },
    ];
  } else {
    payments = [{ method: mode, amountKobo: total.toString(), ...(reference.trim() ? { reference: reference.trim() } : {}) }];
  }
  const change = mode === 'CASH' && tenderedKobo !== null && tenderedKobo > total ? tenderedKobo - total : 0n;

  const complete = async () => {
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    soldAt.current ??= new Date().toISOString();
    const request: CreateSaleRequest = {
      id: saleId.current, locationId: shift.locationId, shiftId: shift.id, soldAt: soldAt.current,
      lines: cart.map((l) => ({
        productId: l.product.productId, quantity: units(l),
        ...(extras.prescriptionIds[l.product.productId] ? { prescriptionId: extras.prescriptionIds[l.product.productId] } : {}),
        ...(l.product.prescriptionOnly && extras.bypass[l.product.productId] !== undefined && !extras.prescriptionIds[l.product.productId]
          ? { bypassPrescription: true, ...(extras.bypass[l.product.productId] ? { bypassReason: extras.bypass[l.product.productId] } : {}) } : {}),
      })),
      payments,
      ...(extras.customer ? { customer: extras.customer } : {}),
      ...(extras.discountCode ? { discountCode: extras.discountCode } : {}),
      ...(extras.redeemPoints ? { redeemPoints: extras.redeemPoints } : {}),
    };
    try {
      await sendPrescriptions(extras.pending);
      onDone(await api.createSale(request), false);
    } catch (e) {
      if (isTemporary(e)) {
        sync.setOnline(false);
        // Points and limited codes are checked by the server, so they can't be used offline.
        if (extras.redeemPoints || (extras.discountCode && extras.codeLimited)) {
          setError('The connection dropped. Points and limited codes need the internet: take them off to finish the sale offline.');
          setBusy(false);
          return;
        }
        // No connection: keep the sale on this device and send it when the till is back online.
        await sync.box.add({ ...request, offline: true }, total.toString(), extras.pending);
        onDone(localSale(shift, cart, extras, { ...request, soldAt: soldAt.current }), true);
        return;
      }
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'The sale did not go through');
      setBusy(false);
    }
  };

  return (
    <Modal title="Take payment" onClose={busy ? undefined : onCancel}>
      <div className="space-y-4 p-5">
        <div className="rounded-xl bg-gradient-to-br from-teal-700 to-emerald-600 px-4 py-3 text-white">
          <div className="text-sm text-teal-50">To pay{extras.customerName ? ` · ${extras.customerName}` : ''}</div>
          <div className="text-3xl font-black">{naira(total)}</div>
          {(extras.basket.codeKobo > 0n || extras.basket.pointsKobo > 0n) && (
            <div className="text-xs text-teal-50">{naira(extras.basket.grossKobo)} less {naira(extras.basket.codeKobo + extras.basket.pointsKobo)} off</div>
          )}
        </div>
        {free && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">Points cover the whole sale. Nothing to pay.</p>}
        {!free && <div className="grid gap-1 rounded-xl bg-slate-100 p-1 text-sm" style={{ gridTemplateColumns: `repeat(${Math.min(modes.length, 6)}, minmax(0, 1fr))` }} role="group" aria-label="Payment method">
          {modes.map((m) => (
            <button key={m} onClick={() => { setMode(m); setError(''); }} className={`rounded-lg py-2 ${mode === m ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-slate-600'}`}>
              {m === 'SPLIT' ? 'Split' : methodLabel(m)}
            </button>
          ))}
        </div>}

        {!free && mode === 'CASH' && (
          <>
            <label className="block text-sm font-medium">Cash received
              <div className="mt-1 flex items-center rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-teal-600/30">
                <span className="pl-3 text-slate-500">{sym()}</span>
                <input autoFocus className="w-full rounded-lg px-2 py-2.5 text-xl outline-none" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && complete()} />
              </div>
            </label>
            <div className="flex flex-wrap gap-2">
              {notes.map((n) => (
                <button key={n.toString()} onClick={() => setTendered(toNairaInput(n))} className="rounded-full bg-sky-50 px-3 py-1.5 text-sm font-medium text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100">
                  {n === total ? 'Exact' : naira(n)}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-lg bg-amber-50 px-4 py-2.5 ring-1 ring-amber-200">
              <span className="text-sm font-medium text-amber-900">Change to give</span>
              <span className="text-xl font-bold text-amber-900">{naira(change)}</span>
            </div>
          </>
        )}
        {!free && mode !== 'CASH' && mode !== 'SPLIT' && (
          <label className="block text-sm font-medium">{mode === 'TRANSFER' ? 'Transfer reference (optional)' : mode === 'CARD' ? 'Card slip or terminal reference (optional)' : mode === 'INSURANCE' ? 'Insurer and claim or member number (optional)' : `${methodLabel(mode)} reference (optional)`}
            <input autoFocus className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
          </label>
        )}
        {!free && mode === 'SPLIT' && (
          <div className="space-y-3">
            <label className="block text-sm font-medium">Cash part
              <div className="mt-1 flex items-center rounded-lg border border-slate-300">
                <span className="pl-3 text-slate-500">{sym()}</span>
                <input autoFocus className="w-full rounded-lg px-2 py-2.5 text-lg outline-none" inputMode="decimal" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} />
              </div>
            </label>
            <div className="flex items-center justify-between gap-2 text-sm">
              <select className="rounded-lg border border-slate-300 px-3 py-2" value={splitOther} onChange={(e) => setSplitOther(e.target.value as PaymentMethod)} aria-label="Rest paid by">
                {others.map((m) => <option key={m} value={m}>Rest by {methodLabel(m).toLowerCase()}</option>)}
              </select>
              <span className="font-semibold">{splitCashKobo !== null && splitCashKobo < total ? naira(total - splitCashKobo) : '—'}</span>
            </div>
            <input className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button disabled={busy} onClick={complete} className="w-full rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 py-3.5 text-lg font-bold text-white shadow hover:brightness-110 disabled:opacity-60">
          {busy ? 'Saving…' : 'Complete sale'}
        </button>
      </div>
    </Modal>
  );
}

/** 80 mm thermal receipt. Printing shows only the receipt, sized for the roll. */
function Receipt({ sale, pending, tenantName, details, onNext }: { sale: SaleDto; pending: boolean; tenantName: string; details?: SessionUser['tenant']['receipt']; onNext: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') onNext(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNext]);
  return (
    <Modal title={pending ? 'Sale saved on this device' : 'Sale complete'} onClose={onNext}>
      <style>{'@media print { @page { size: 80mm auto; margin: 3mm; } body * { visibility: hidden; } .receipt-80, .receipt-80 * { visibility: visible; } .receipt-80 { position: absolute; left: 0; top: 0; width: 74mm; } }'}</style>
      {pending && (
        <p className="mx-5 mt-4 rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200 print:hidden">
          The till is offline, so this sale is kept here and sent as soon as the connection returns. The stock is already taken off this till's count.
        </p>
      )}
      {BigInt(sale.changeKobo) > 0n && (
        <div className="mx-5 mt-4 flex items-center justify-between rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200 print:hidden">
          <span className="font-medium text-amber-900">Give change</span>
          <span className="text-2xl font-black text-amber-900">{naira(sale.changeKobo)}</span>
        </div>
      )}
      <div className="receipt-80 mx-auto my-4 w-[302px] bg-white px-3 py-4 font-mono text-[12px] leading-snug text-black ring-1 ring-slate-200 print:ring-0">
        <div className="text-center">
          <div className="text-[14px] font-bold">{tenantName}</div>
          {details?.header && <div className="whitespace-pre-line">{details.header}</div>}
          {details?.address && <div>{details.address}</div>}
          {details?.phone && <div>Tel {details.phone}</div>}
          {details?.taxNumber && <div>{details.taxNumber}</div>}
          <div>{sale.locationName}</div>
          <div>{formatDateTime(sale.soldAt)}</div>
          <div>{pending ? `Ref ${sale.number}` : `Receipt ${sale.number}`} · {sale.cashierName}</div>
          {pending && <div>(offline sale)</div>}
          {sale.customer && <div>Customer: {sale.customer.fullName} · {displayPhone(sale.customer.phone)}</div>}
        </div>
        <div className="my-2 border-t border-dashed border-black" />
        {sale.lines.map((l, i) => (
          <div key={i} className="mb-1">
            <div>{l.productName}</div>
            <div className="flex justify-between pl-2">
              <span>{packs(l.quantity, l.packSize, l.unitName)}{l.batchNumber ? ` · ${l.batchNumber}` : ''}{l.prescriptionId ? ' · Rx' : ''}</span>
              <span>{naira((BigInt(l.amountKobo) + BigInt(l.discountKobo) + BigInt(l.vatKobo)).toString())}</span>
            </div>
          </div>
        ))}
        <div className="my-2 border-t border-dashed border-black" />
        {BigInt(sale.discountKobo) > 0n && <div className="flex justify-between"><span>Code {sale.discountCode}</span><span>-{naira(sale.discountKobo)}</span></div>}
        {BigInt(sale.pointsKobo) > 0n && <div className="flex justify-between"><span>{sale.pointsRedeemed} points</span><span>-{naira(sale.pointsKobo)}</span></div>}
        <div className="flex justify-between"><span>Subtotal</span><span>{naira(sale.subtotalKobo)}</span></div>
        <div className="flex justify-between"><span>{taxLabel()}</span><span>{naira(sale.vatKobo)}</span></div>
        <div className="flex justify-between text-[14px] font-bold"><span>TOTAL</span><span>{naira(sale.totalKobo)}</span></div>
        {sale.payments.map((p, i) => (
          <div key={i} className="flex justify-between"><span>{methodLabel(p.method)}{p.reference ? ` ${p.reference}` : ''}</span><span>{naira(p.amountKobo)}</span></div>
        ))}
        {BigInt(sale.changeKobo) > 0n && <div className="flex justify-between"><span>Change</span><span>{naira(sale.changeKobo)}</span></div>}
        {sale.customer && (
          <>
            <div className="my-2 border-t border-dashed border-black" />
            {pending ? <div>Points are added when this sale reaches the server.</div> : (
              <>
                <div className="flex justify-between"><span>Points earned</span><span>{sale.pointsEarned}</span></div>
                {sale.pointsBalance !== null && <div className="flex justify-between font-bold"><span>Points balance</span><span>{sale.pointsBalance}</span></div>}
              </>
            )}
          </>
        )}
        <div className="my-2 border-t border-dashed border-black" />
        <div className="whitespace-pre-line text-center">{details?.footer ?? 'Thank you. Get well soon!\nKeep this receipt for returns.'}</div>
      </div>
      <div className="grid grid-cols-2 gap-2 px-5 pb-5 print:hidden">
        <button onClick={() => window.print()} className="rounded-xl py-3 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Print receipt</button>
        <button autoFocus onClick={onNext} className="rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 py-3 font-bold text-white shadow hover:brightness-110">Next customer</button>
      </div>
    </Modal>
  );
}

function CloseShift({ shift, onCancel, onClosed }: { shift: ShiftDto; onCancel: () => void; onClosed: (s: ShiftDto) => void }) {
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const countedKobo = parseNaira(counted);
  const diff = countedKobo !== null ? countedKobo - BigInt(shift.expectedCashKobo) : null;

  const close = async () => {
    if (countedKobo === null) return setError('Count the cash in the drawer and enter the amount');
    setBusy(true);
    try {
      onClosed(await api.closeShift(shift.id, { countedCashKobo: countedKobo.toString(), ...(note.trim() ? { note: note.trim() } : {}) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not close the shift');
      setBusy(false);
    }
  };

  return (
    <Modal title="Close shift" onClose={busy ? undefined : onCancel}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-slate-600">Count all the cash in the drawer, including the {naira(shift.openingFloatKobo)} float.</p>
        <label className="block text-sm font-medium">Cash counted
          <div className="mt-1 flex items-center rounded-lg border border-slate-300 focus-within:ring-2 focus-within:ring-teal-600/30">
            <span className="pl-3 text-slate-500">{sym()}</span>
            <input autoFocus className="w-full rounded-lg px-2 py-2.5 text-xl outline-none" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
          </div>
        </label>
        {diff !== null && (
          <p className={`rounded-lg px-3 py-2 text-sm ring-1 ${diff === 0n ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : diff < 0n ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
            {diff === 0n ? '✓ The drawer balances.' : diff < 0n ? `▼ ${naira(-diff)} short of what the till expects.` : `▲ ${naira(diff)} more than the till expects.`}
          </p>
        )}
        <label className="block text-sm font-medium">Note (optional)
          <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={`For example, ${sym()}20 paid out for fuel`} />
        </label>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button disabled={busy} onClick={close} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 py-3 text-base font-bold text-white shadow hover:brightness-110 disabled:opacity-60">
          {busy ? 'Closing…' : 'Close shift and see report'}
        </button>
      </div>
    </Modal>
  );
}

export function ShiftReport({ report: r, onDone }: { report: ShiftDto; onDone?: () => void }) {
  const diff = r.differenceKobo !== null ? BigInt(r.differenceKobo) : null;
  const tone = diff === null || diff === 0n ? 'from-emerald-500 to-teal-600' : diff < 0n ? 'from-rose-500 to-red-600' : 'from-amber-500 to-orange-500';
  return (
    <div className="mx-auto mt-8 w-full max-w-lg px-4 pb-8">
      <div className="overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-slate-200">
        <div className={`bg-gradient-to-br ${tone} px-6 py-5 text-white`}>
          <p className="text-sm opacity-90">{r.locationName} · {r.cashierName}</p>
          <h1 className="text-2xl font-bold">Shift report</h1>
          <p className="text-sm opacity-90">{formatDateTime(r.openedAt)} to {r.closedAt ? formatDateTime(r.closedAt) : 'now'}</p>
        </div>
        <div className="grid grid-cols-2 gap-px bg-slate-100">
          <div className="bg-white px-5 py-4"><div className="text-xs uppercase tracking-wide text-slate-500">Sales</div><div className="text-2xl font-bold">{r.salesCount}</div></div>
          <div className="bg-white px-5 py-4"><div className="text-xs uppercase tracking-wide text-slate-500">Taken</div><div className="text-2xl font-bold">{naira(r.salesKobo)}</div></div>
        </div>
        <dl className="space-y-1.5 px-6 py-4 text-sm">
          {r.byMethod.map((m) => (
            <div key={m.method} className="flex justify-between"><dt className="text-slate-600">{methodLabel(m.method)}{m.method === 'CASH' ? ' (after change)' : ''}</dt><dd className="font-medium">{naira(m.amountKobo)}</dd></div>
          ))}
          <div className="my-2 border-t border-slate-100" />
          <div className="flex justify-between"><dt className="text-slate-600">Opening float</dt><dd>{naira(r.openingFloatKobo)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">Cash expected in drawer</dt><dd className="font-medium">{naira(r.expectedCashKobo)}</dd></div>
          {r.countedCashKobo !== null && <div className="flex justify-between"><dt className="text-slate-600">Cash counted</dt><dd className="font-medium">{naira(r.countedCashKobo)}</dd></div>}
          {diff !== null && (
            <div className={`flex justify-between text-base font-bold ${diff === 0n ? 'text-emerald-700' : diff < 0n ? 'text-red-700' : 'text-amber-700'}`}>
              <dt>{diff === 0n ? '✓ Balanced' : diff < 0n ? '▼ Short' : '▲ Over'}</dt><dd>{naira(diff < 0n ? -diff : diff)}</dd>
            </div>
          )}
          {r.note && <p className="pt-2 text-slate-600">Note: {r.note}</p>}
        </dl>
        <div className="flex gap-2 px-6 pb-6 print:hidden">
          <button onClick={() => window.print()} className="flex-1 rounded-xl py-3 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Print</button>
          {onDone && <button onClick={onDone} className="flex-1 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 py-3 font-bold text-white shadow">Done</button>}
        </div>
      </div>
    </div>
  );
}

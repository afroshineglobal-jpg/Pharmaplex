import { useEffect, useRef, useState } from 'react';
import type {
  CreatePrescriptionRequest, CustomerDetailDto, CustomerLookupDto, PharmacistDto, PrescriptionDto, SessionUser, TillDiscountCodeDto,
  TillLoyaltyDto, TillProductDto,
} from '@pharmaplex/contracts';
import { PRESCRIPTION_MAX_BYTES } from '@pharmaplex/contracts';
import { codeProblem, displayPhone, normalisePhone, type DiscountCodeRule, type LoyaltyRules } from '@pharmaplex/domain';
import { api, isTemporary } from './api';
import { formatDate, formatDateTime, naira, packs } from './format';
import { Modal } from './Modal';
import type { PendingPrescription } from './offline/outbox';
import { tillCache } from './offline/till';

/** The customer on the current sale, by phone number. `known` is what the server had on file (null if new, or offline). */
export interface TillCustomer {
  phone: string;
  fullName: string;
  known: CustomerLookupDto | null;
  /** Looked up while offline: not checked against the server */
  unchecked?: boolean;
}

/** A prescription attached to one prescription-only line. */
export interface AttachedRx {
  id: string;
  label: string;
  /** Checked at this till while offline: sent before the sale */
  pending?: PendingPrescription;
}

export const lagosToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const rulesOf = (l: TillLoyaltyDto | null): LoyaltyRules => ({
  earnEveryKobo: BigInt(l?.earnEveryKobo ?? '10000'), pointValueKobo: BigInt(l?.pointValueKobo ?? '100'),
  minRedeemPoints: l?.minRedeemPoints ?? 500, prescriptionItemsEligible: l?.prescriptionItemsEligible ?? true,
});

export const codeRuleOf = (c: TillDiscountCodeDto): DiscountCodeRule => ({
  code: c.code, kind: c.kind, percentBps: c.percentBps, amountKobo: c.amountKobo ? BigInt(c.amountKobo) : null,
  maxDiscountKobo: c.maxDiscountKobo ? BigInt(c.maxDiscountKobo) : null, minSpendKobo: BigInt(c.minSpendKobo),
  startsOn: c.startsOn, endsOn: c.endsOn, locationIds: c.locationIds, productIds: c.productIds,
});

export const rxLabel = (p: Pick<PrescriptionDto, 'kind' | 'prescriber' | 'facility' | 'validUntil'>) =>
  p.kind === 'OVERRIDE' ? 'Sold without a prescription (pharmacist’s reason on file)'
    : `${p.prescriber || 'Prescription'}${p.facility ? `, ${p.facility}` : ''} · valid to ${formatDate(p.validUntil)}`;

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30';

/** Phone number lookup at the top of the sale: finds the customer, or signs up a first-timer. */
export function CustomerPanel({ customer, onChange, online, onHistory }: {
  customer: TillCustomer | null; onChange: (c: TillCustomer | null) => void; online: boolean; onHistory: (id: string) => void;
}) {
  const [phone, setPhone] = useState('');
  const [state, setState] = useState<'idle' | 'looking' | 'new' | 'offline'>('idle');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!customer) { setPhone(''); setState('idle'); setName(''); setError(''); } }, [customer]);
  useEffect(() => { if (state === 'new' || state === 'offline') nameRef.current?.focus(); }, [state]);

  const find = async () => {
    setError('');
    const normal = normalisePhone(phone);
    if (!normal) return setError('Write the number like 0803 123 4567');
    setState('looking');
    try {
      const found = await api.lookupCustomer(normal);
      if (found) { onChange({ phone: found.phone, fullName: found.fullName, known: found }); setState('idle'); }
      else setState('new');
    } catch (e) {
      if (isTemporary(e)) setState('offline');
      else { setError(e instanceof Error ? e.message : 'Could not look up the number'); setState('idle'); }
    }
  };

  const signUp = async () => {
    const normal = normalisePhone(phone)!;
    if (name.trim().length < 2) return setError('Enter the customer’s name');
    setError('');
    if (state === 'offline') return onChange({ phone: normal, fullName: name.trim(), known: null, unchecked: true });
    try {
      const made = await api.createCustomer({ phone: normal, fullName: name.trim() });
      onChange({ phone: made.phone, fullName: made.fullName, known: { ...made, prescriptions: [] } });
    } catch (e) {
      // Lost the connection between the lookup and the sign-up: the sale signs them up when it is sent.
      if (isTemporary(e)) onChange({ phone: normal, fullName: name.trim(), known: null, unchecked: true });
      else setError(e instanceof Error ? e.message : 'Could not sign up the customer');
    }
  };

  if (customer) {
    const k = customer.known;
    return (
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-teal-50/60 px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{customer.fullName}</div>
          <div className="text-xs text-slate-600">
            {displayPhone(customer.phone)}
            {k ? <> · <b className="text-teal-800">{k.pointsBalance.toLocaleString()} points</b>{k.visits ? ` · ${k.visits} visits` : ' · first visit'}</> : customer.unchecked ? ' · not checked (offline)' : ''}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          {k && <button onClick={() => onHistory(k.id)} disabled={!online} className="rounded-md px-2 py-1 text-xs font-medium text-teal-800 ring-1 ring-teal-300 hover:bg-white disabled:opacity-50">History</button>}
          <button aria-label="Remove customer" onClick={() => onChange(null)} className="rounded-md px-2 py-1 text-xs text-slate-500 ring-1 ring-slate-300 hover:bg-white">Change</button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2 border-b border-slate-100 px-4 py-2.5">
      <div className="flex gap-2">
        <input
          className={input} inputMode="tel" placeholder="Customer phone (optional)" aria-label="Customer phone number"
          value={phone} onChange={(e) => { setPhone(e.target.value); setState('idle'); setError(''); }}
          onKeyDown={(e) => e.key === 'Enter' && find()}
        />
        <button onClick={find} disabled={state === 'looking' || !phone.trim()} className="rounded-lg bg-teal-700 px-3 text-sm font-semibold text-white disabled:opacity-50">
          {state === 'looking' ? '…' : 'Find'}
        </button>
      </div>
      {(state === 'new' || state === 'offline') && (
        <div className="space-y-1.5 rounded-lg bg-sky-50 p-2.5 ring-1 ring-sky-200">
          <p className="text-xs text-sky-900">
            {state === 'new' ? 'First time here. Add their name to sign them up and start earning points.' : 'Offline, so the number can’t be checked. Enter the name; if they are already a customer, the name on file is kept.'}
          </p>
          <div className="flex gap-2">
            <input ref={nameRef} className={input} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && signUp()} maxLength={120} />
            <button onClick={signUp} className="rounded-lg bg-sky-700 px-3 text-sm font-semibold text-white">{state === 'new' ? 'Sign up' : 'Use'}</button>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Discount code and points for the sale. */
export function DiscountPanel({ code, codeError, onApply, onRemove, onScan, pointsBalance, maxPoints, minPoints, redeem, setRedeem, pointValueKobo, online, hasCustomer }: {
  code: TillDiscountCodeDto | null; codeError: string; onApply: (text: string) => Promise<string | null>; onRemove: () => void; onScan: () => void;
  pointsBalance: number | null; maxPoints: number; minPoints: number; redeem: number; setRedeem: (n: number) => void; pointValueKobo: bigint; online: boolean; hasCustomer: boolean;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const problem = await onApply(text);
    setBusy(false);
    setError(problem ?? '');
    if (!problem) setText('');
  };
  return (
    <div className="space-y-2 border-t border-slate-100 px-4 py-2.5 text-sm">
      {code ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-fuchsia-50 px-3 py-1.5 ring-1 ring-fuchsia-200">
          <span className="min-w-0 truncate"><b className="font-mono text-fuchsia-800">{code.code}</b> <span className="text-xs text-fuchsia-900">{code.description}</span></span>
          <button onClick={onRemove} className="text-xs text-fuchsia-700 underline">Remove</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input className={`${input} uppercase`} placeholder="Discount code" aria-label="Discount code" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} onKeyDown={(e) => e.key === 'Enter' && apply()} maxLength={32} />
          <button onClick={apply} disabled={busy || !text.trim()} className="rounded-lg px-3 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50">Apply</button>
          <button onClick={onScan} title="Scan a QR code with the camera" className="rounded-lg px-2.5 text-sm ring-1 ring-slate-300 hover:bg-slate-50" aria-label="Scan QR code">▦</button>
        </div>
      )}
      {(error || codeError) && <p className="text-xs text-red-600">{error || codeError}</p>}
      {hasCustomer && pointsBalance !== null && pointsBalance > 0 && (
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2">
            <input
              type="checkbox" checked={redeem > 0} disabled={!online || maxPoints === 0}
              onChange={(e) => setRedeem(e.target.checked ? maxPoints : 0)}
            />
            <span>
              Use points{' '}
              <span className="text-xs text-slate-500">
                {!online ? '(needs the internet)' : maxPoints === 0 ? `(at least ${minPoints.toLocaleString()} needed)` : `(up to ${maxPoints.toLocaleString()} = ${naira(BigInt(maxPoints) * pointValueKobo)})`}
              </span>
            </span>
          </label>
          {redeem > 0 && (
            <input
              type="number" min={minPoints} max={maxPoints} value={redeem} aria-label="Points to use"
              onChange={(e) => setRedeem(Math.max(0, Math.min(maxPoints, Math.floor(Number(e.target.value) || 0))))}
              className="w-24 rounded-md border border-slate-300 px-2 py-1 text-right text-sm"
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Is a code usable now? Checks the till's copy, and asks the server about codes with limits. */
export async function checkCode(
  text: string, loyalty: TillLoyaltyDto | null, locationId: string, customer: TillCustomer | null, online: boolean,
): Promise<{ code: TillDiscountCodeDto } | { problem: string }> {
  const wanted = text.trim().toUpperCase();
  let c = loyalty?.codes.find((x) => x.code === wanted) ?? null;
  if (!c || c.limited) {
    try {
      const r = await api.checkDiscount(wanted, locationId, customer?.phone);
      if (!r.ok || !r.code) return { problem: r.problem ?? `${wanted} can't be used` };
      c = r.code;
    } catch (e) {
      if (!isTemporary(e)) return { problem: e instanceof Error ? e.message : 'Could not check the code' };
      if (!c) return { problem: online ? `${wanted} is not a code we know` : `${wanted} is not on this till. Try again when the internet is back.` };
      return { problem: `${wanted} has a use limit, so the till needs the internet to check it` };
    }
  }
  const problem = codeProblem(codeRuleOf(c), { date: lagosToday(), locationId });
  return problem ? { problem } : { code: c };
}

/** Make a big photo small enough to send quickly: longest side 2000 px, JPEG. */
async function shrink(file: File): Promise<{ mime: string; data: ArrayBuffer; preview: string }> {
  if (file.type === 'application/pdf' || file.size < 1_500_000) {
    return { mime: file.type, data: await file.arrayBuffer(), preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : '' };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('Could not read the photo'))), 'image/jpeg', 0.85));
  return { mime: 'image/jpeg', data: await blob.arrayBuffer(), preview: URL.createObjectURL(blob) };
}

/**
 * A pharmacist checks the prescription for the prescription-only items in the
 * sale: a photo or PDF of it, or a written reason to sell without one (today only).
 */
export function PrescriptionDialog({ user, locationId, customer, products, onCancel, onAttached }: {
  user: SessionUser; locationId: string; customer: TillCustomer; products: TillProductDto[];
  onCancel: () => void; onAttached: (productIds: string[], rx: AttachedRx) => void;
}) {
  const isPharmacist = user.role === 'PHARMACIST';
  const [covers, setCovers] = useState(() => products.map((p) => p.productId));
  const [kind, setKind] = useState<'UPLOAD' | 'OVERRIDE'>('UPLOAD');
  const [file, setFile] = useState<{ mime: string; data: ArrayBuffer; preview: string; name: string } | null>(null);
  const [prescriber, setPrescriber] = useState('');
  const [facility, setFacility] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [validDays, setValidDays] = useState(30);
  const [reason, setReason] = useState('');
  const [pharmacists, setPharmacists] = useState<PharmacistDto[]>([]);
  const [pharmacistId, setPharmacistId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useRef(crypto.randomUUID());

  useEffect(() => {
    if (isPharmacist) return;
    api.pharmacists()
      .then((rows) => { setPharmacists(rows); tillCache.savePharmacists(user, rows); })
      .catch(async () => setPharmacists((await tillCache.pharmacists(user)) ?? []));
  }, []);
  useEffect(() => { if (!pharmacistId && pharmacists[0]) setPharmacistId(pharmacists[0].id); }, [pharmacists]);

  const pick = async (f: File | undefined) => {
    setError('');
    if (!f) return;
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) return setError('Use a photo (JPG, PNG) or a PDF');
    try {
      const small = await shrink(f);
      if (small.data.byteLength > PRESCRIPTION_MAX_BYTES) return setError('The file is larger than 10 MB');
      setFile({ ...small, name: f.name });
    } catch {
      setError('Could not read that file');
    }
  };

  const save = async () => {
    setError('');
    if (!covers.length) return setError('Tick the products it covers');
    if (kind === 'UPLOAD' && !file) return setError('Take a photo of the prescription, or choose the file');
    if (kind === 'OVERRIDE' && reason.trim().length < 10) return setError('Write why the sale goes ahead without a prescription');
    if (!isPharmacist && (!pharmacistId || !password)) return setError('The pharmacist chooses their name and types their password');
    const today = lagosToday();
    const request: CreatePrescriptionRequest = {
      id: id.current, locationId, customer: { phone: customer.phone, fullName: customer.fullName }, kind, productIds: covers,
      validUntil: kind === 'OVERRIDE' ? today : addDays(today, validDays),
      ...(kind === 'UPLOAD' ? { prescriber: prescriber.trim() || undefined, facility: facility.trim() || undefined, issuedOn: issuedOn || undefined } : { overrideReason: reason.trim() }),
      ...(!isPharmacist ? { approval: { pharmacistId, password } } : {}),
    };
    const pendingFile = file ? { mime: file.mime, data: file.data } : undefined;
    const label = rxLabel({ kind, prescriber: prescriber.trim() || null, facility: facility.trim() || null, validUntil: request.validUntil });
    setBusy(true);
    try {
      await api.createPrescription(request);
      if (pendingFile) await api.uploadPrescriptionFile(request.id, pendingFile);
      onAttached(covers, { id: request.id, label });
    } catch (e) {
      if (isTemporary(e) && isPharmacist) {
        // Offline at a pharmacist's till: keep it with the sale, and send it first when the connection returns.
        onAttached(covers, { id: request.id, label: `${label} · sends when back online`, pending: { request, file: pendingFile } });
        return;
      }
      setError(isTemporary(e)
        ? 'A pharmacist’s password can only be checked online. Ask the pharmacist to sell this at their own till, or wait for the connection.'
        : e instanceof Error ? e.message : 'Could not save the prescription');
      setBusy(false);
    }
  };

  return (
    <Modal title="Prescription check" onClose={busy ? undefined : onCancel}>
      <div className="space-y-4 p-5 text-sm">
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-rose-800 ring-1 ring-rose-200">
          For <b>{customer.fullName}</b> ({displayPhone(customer.phone)}). A pharmacist must check every prescription-only item.
        </p>
        <fieldset className="space-y-1">
          <legend className="font-medium">It covers</legend>
          {products.map((p) => (
            <label key={p.productId} className="flex items-center gap-2">
              <input type="checkbox" checked={covers.includes(p.productId)} onChange={(e) => setCovers((c) => (e.target.checked ? [...c, p.productId] : c.filter((x) => x !== p.productId)))} />
              {p.name}
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Prescription">
          {(['UPLOAD', 'OVERRIDE'] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-lg py-2 ${kind === k ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-slate-600'}`}>
              {k === 'UPLOAD' ? 'Prescription seen' : 'Sell without one'}
            </button>
          ))}
        </div>
        {kind === 'UPLOAD' ? (
          <div className="space-y-3">
            <label className="block font-medium">Photo or PDF of the prescription
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="mt-1 block w-full text-sm" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {file && (file.preview
              ? <img src={file.preview} alt="Prescription" className="max-h-48 rounded-lg ring-1 ring-slate-200" />
              : <p className="text-xs text-slate-600">PDF: {file.name} ({Math.round(file.data.byteLength / 1024)} KB)</p>)}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">Prescriber<input className={input} value={prescriber} onChange={(e) => setPrescriber(e.target.value)} placeholder="Dr …" maxLength={120} /></label>
              <label className="block">Hospital or clinic<input className={input} value={facility} onChange={(e) => setFacility(e.target.value)} maxLength={160} /></label>
              <label className="block">Date written<input type="date" className={input} value={issuedOn} max={lagosToday()} onChange={(e) => setIssuedOn(e.target.value)} /></label>
              <label className="block">Use for repeats
                <select className={input} value={validDays} onChange={(e) => setValidDays(Number(e.target.value))}>
                  <option value={0}>This sale only</option>
                  <option value={30}>30 days</option>
                  <option value={90}>90 days</option>
                  <option value={180}>6 months</option>
                </select>
              </label>
            </div>
          </div>
        ) : (
          <label className="block font-medium">Why the sale goes ahead without a prescription
            <textarea className={`${input} mt-1`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="For example: known patient, repeat of last month’s course, doctor called the pharmacy" />
            <span className="text-xs font-normal text-slate-500">Covers today only, and is kept in the audit trail.</span>
          </label>
        )}
        {isPharmacist ? (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800 ring-1 ring-emerald-200">Checked by you, {user.fullName}.</p>
        ) : (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200">
            <p className="font-medium text-amber-900">Pharmacist’s approval</p>
            {pharmacists.length === 0 ? <p className="text-xs text-amber-900">No pharmacists found.</p> : (
              <select className={input} value={pharmacistId} onChange={(e) => setPharmacistId(e.target.value)} aria-label="Pharmacist">
                {pharmacists.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.locationName ? ` · ${p.locationName}` : ''}</option>)}
              </select>
            )}
            <input type="password" className={input} placeholder="Pharmacist’s password" aria-label="Pharmacist’s password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
          </div>
        )}
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}
        <button disabled={busy} onClick={save} className="w-full rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 py-3 text-base font-bold text-white shadow hover:brightness-110 disabled:opacity-60">
          {busy ? 'Saving…' : 'Approve and attach'}
        </button>
      </div>
    </Modal>
  );
}

/** A customer's purchases, prescriptions and points, opened from the till. */
export function CustomerHistory({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const [c, setC] = useState<CustomerDetailDto | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.customer(customerId).then(setC).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the history')); }, [customerId]);
  return (
    <Modal title={c ? c.fullName : 'Customer history'} onClose={onClose}>
      <div className="space-y-4 p-5 text-sm">
        {error && <p className="text-red-600">{error}</p>}
        {!c && !error && <p className="text-slate-500">Loading…</p>}
        {c && <CustomerSummary c={c} />}
        {c && (
          <>
            <section>
              <h3 className="mb-1 font-semibold">Recent purchases</h3>
              {c.sales.length === 0 ? <p className="text-slate-500">No purchases yet.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
                  {c.sales.slice(0, 12).map((s) => (
                    <li key={s.id} className="px-3 py-2">
                      <div className="flex justify-between"><span className="font-medium">{formatDateTime(s.soldAt)} · {s.locationName}</span><span className="font-semibold">{naira(s.totalKobo)}</span></div>
                      <div className="text-xs text-slate-500">{s.lines.map((l) => `${l.productName} (${packs(l.quantity, l.packSize, l.unitName)})${l.prescriptionOnly ? ' ℞' : ''}`).join(', ')}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <PrescriptionList items={c.prescriptions} canView={false} />
          </>
        )}
      </div>
    </Modal>
  );
}

export function CustomerSummary({ c }: { c: CustomerDetailDto }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg bg-teal-50 p-2"><div className="text-xs text-slate-500">Points</div><div className="text-lg font-bold text-teal-800">{c.pointsBalance.toLocaleString()}</div></div>
      <div className="rounded-lg bg-sky-50 p-2"><div className="text-xs text-slate-500">Visits</div><div className="text-lg font-bold text-sky-800">{c.visits}</div></div>
      <div className="rounded-lg bg-violet-50 p-2"><div className="text-xs text-slate-500">Spent</div><div className="text-lg font-bold text-violet-800">{naira(c.spentKobo)}</div></div>
    </div>
  );
}

export function PrescriptionList({ items, canView }: { items: PrescriptionDto[]; canView: boolean }) {
  const today = lagosToday();
  const [viewing, setViewing] = useState<PrescriptionDto | null>(null);
  return (
    <section>
      <h3 className="mb-1 font-semibold">Prescriptions</h3>
      {items.length === 0 ? <p className="text-sm text-slate-500">None on file.</p> : (
        <ul className="divide-y divide-slate-100 rounded-lg text-sm ring-1 ring-slate-200">
          {items.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-3 py-2">
              <div>
                <div className="font-medium">{p.productNames.join(', ')}</div>
                <div className="text-xs text-slate-500">
                  {p.kind === 'OVERRIDE' ? `Without a prescription: ${p.overrideReason}` : `${p.prescriber ?? 'Prescriber not given'}${p.facility ? `, ${p.facility}` : ''}`}
                  {' · '}checked by {p.approvedByName} at {p.locationName}, {formatDateTime(p.createdAt)}
                </div>
                <div className={`text-xs ${p.validUntil >= today ? 'text-emerald-700' : 'text-slate-400'}`}>{p.validUntil >= today ? `Valid to ${formatDate(p.validUntil)}` : `Ran out ${formatDate(p.validUntil)}`}</div>
              </div>
              {canView && p.hasFile && <button onClick={() => setViewing(p)} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-teal-800 ring-1 ring-teal-300 hover:bg-teal-50">View</button>}
            </li>
          ))}
        </ul>
      )}
      {viewing && <PrescriptionViewer rx={viewing} onClose={() => setViewing(null)} />}
    </section>
  );
}

/** The prescription image or PDF, fetched with the signed-in token and shown on the page; never a public link. */
function PrescriptionViewer({ rx, onClose }: { rx: PrescriptionDto; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let made: string | null = null;
    api.prescriptionFile(rx.id)
      .then((blob) => { made = URL.createObjectURL(blob); setUrl(made); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not open the prescription'));
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [rx.id]);
  const ext = rx.fileMime === 'application/pdf' ? 'pdf' : (rx.fileMime ?? 'image/jpeg').split('/')[1];
  return (
    <Modal title={`Prescription · ${rx.productNames.join(', ')}`} onClose={onClose}>
      <div className="space-y-3 p-4">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!url && !error && <p className="text-sm text-slate-500">Loading…</p>}
        {url && (rx.fileMime === 'application/pdf'
          ? <object data={url} type="application/pdf" className="h-[60vh] w-full rounded-lg ring-1 ring-slate-200" aria-label="Prescription PDF"><p className="text-sm">This device can’t show PDFs here. Use Download.</p></object>
          : <img src={url} alt="Prescription" className="w-full rounded-lg ring-1 ring-slate-200" />)}
        {url && <a href={url} download={`prescription-${rx.id.slice(0, 8)}.${ext}`} className="inline-block text-sm text-teal-700 underline">Download</a>}
      </div>
    </Modal>
  );
}

interface Detector { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (opts: { formats: string[] }) => Detector } }

/**
 * Scan a discount QR code with the device camera, where the browser can
 * (Chrome on Android and most tablets). A handheld scanner types the code into
 * the search box instead, which works everywhere.
 */
export function QrScanDialog({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(() => (window.BarcodeDetector ? '' : 'This browser can’t read QR codes from the camera. Use the scanner, or type the code.'));
  useEffect(() => {
    if (!window.BarcodeDetector) return;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        stream = s;
        if (stopped || !video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) { onCode(found[0].rawValue); return; }
          } catch { /* keep looking */ }
          timer = window.setTimeout(tick, 250);
        };
        tick();
      })
      .catch(() => setError('The camera could not be opened. Allow camera access, or type the code.'));
    return () => { stopped = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan discount QR code" onClose={onClose}>
      <div className="space-y-3 p-5">
        {error ? <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{error}</p> : (
          <video ref={video} className="aspect-square w-full rounded-xl bg-black object-cover" muted playsInline />
        )}
        <p className="text-xs text-slate-500">Hold the code inside the frame. It is applied as soon as it is read.</p>
      </div>
    </Modal>
  );
}

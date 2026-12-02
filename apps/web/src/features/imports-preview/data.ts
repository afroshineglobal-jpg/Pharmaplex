/**
 * The imports preview: a clickable walk-through of import orders (phases P9
 * IMP-1 and P10 IMP-2) with sample data kept in this browser tab. Nothing here
 * calls the API or changes real stock. On only in the staging build
 * (VITE_ADMIN_PREVIEW=true, set in infra/docker/gateway/Dockerfile).
 */
export const IMPORTS_PREVIEW = import.meta.env.VITE_ADMIN_PREVIEW === 'true';

/** Suppliers invoice in US dollars, the pharmacy's own currency, so no conversion is needed (1.0). */
export const FX_RATE = 1;

export interface Supplier {
  id: string;
  name: string;
  country: string;
  flag: string;
}

export const SUPPLIERS: Supplier[] = [
  { id: 'mumbai', name: 'Westcoast Generics Pvt Ltd', country: 'India', flag: '🇮🇳' },
  { id: 'shanghai', name: 'Huaxin Medical Supplies Co.', country: 'China', flag: '🇨🇳' },
  { id: 'hamburg', name: 'Nordmed Diagnostics GmbH', country: 'Germany', flag: '🇩🇪' },
];

export interface ImportProduct {
  id: string;
  name: string;
  pack: string;
  /** NAFDAC registration number; null or expired blocks the import. */
  nafdac: string;
  nafdacExpires: string;
  /** Usual supplier price per pack, USD. */
  unitUsd: number;
  /** Current retail price per pack, US dollars. */
  sellPrice: number;
}

export const IMPORT_PRODUCTS: ImportProduct[] = [
  {
    id: 'amoxicillin-500',
    name: 'Amoxicillin 500 mg capsules',
    pack: '21 caps',
    nafdac: 'A4-1234',
    nafdacExpires: '2029-03-31',
    unitUsd: 0.95,
    sellPrice: 1.95,
  },
  {
    id: 'metformin-500',
    name: 'Metformin 500 mg tablets',
    pack: '56 tabs',
    nafdac: 'A4-2210',
    nafdacExpires: '2028-11-30',
    unitUsd: 0.8,
    sellPrice: 1.75,
  },
  {
    id: 'ciprofloxacin-500',
    name: 'Ciprofloxacin 500 mg tablets',
    pack: '10 tabs',
    nafdac: 'A4-3307',
    nafdacExpires: '2028-06-30',
    unitUsd: 0.7,
    sellPrice: 1.6,
  },
  {
    id: 'artemether-lumefantrine',
    name: 'Artemether/Lumefantrine 20/120 mg',
    pack: '24 tabs',
    nafdac: 'A4-0981',
    nafdacExpires: '2029-08-31',
    unitUsd: 1.1,
    sellPrice: 2.4,
  },
  {
    id: 'gloves',
    name: 'Nitrile examination gloves, medium',
    pack: 'box of 100',
    nafdac: '03-5521',
    nafdacExpires: '2028-02-28',
    unitUsd: 2.1,
    sellPrice: 5,
  },
  {
    id: 'syringes-5ml',
    name: 'Syringes 5 ml with needle',
    pack: 'box of 100',
    nafdac: '03-6010',
    nafdacExpires: '2029-01-31',
    unitUsd: 2.4,
    sellPrice: 5.5,
  },
  {
    id: 'face-masks',
    name: '3-ply surgical face masks',
    pack: 'box of 50',
    nafdac: '03-6630',
    nafdacExpires: '2028-09-30',
    unitUsd: 0.75,
    sellPrice: 2,
  },
  {
    id: 'bp-monitor',
    name: 'Digital blood pressure monitor',
    pack: '1 unit',
    nafdac: '03-7702',
    nafdacExpires: '2028-12-31',
    unitUsd: 9.5,
    sellPrice: 19,
  },
  {
    id: 'glucose-strips',
    name: 'Blood glucose test strips',
    pack: '50 strips',
    nafdac: '03-7790',
    nafdacExpires: '2028-10-31',
    unitUsd: 3.1,
    sellPrice: 6.4,
  },
  {
    id: 'ibuprofen-400',
    name: 'Ibuprofen 400 mg tablets',
    pack: '24 tabs',
    nafdac: 'A4-1180',
    nafdacExpires: '2026-10-31',
    unitUsd: 0.55,
    sellPrice: 1.2,
  },
];

export const productById = (id: string) => IMPORT_PRODUCTS.find((p) => p.id === id);
export const supplierById = (id: string) => SUPPLIERS.find((s) => s.id === id);

/** Registration is valid on the given day. */
export const registrationValid = (p: ImportProduct, today = new Date()) => new Date(p.nafdacExpires) >= today;

export const STAGES = [
  'Requisition raised',
  'Approved',
  'PO sent, proforma received',
  'Form M and NAFDAC permit',
  'Shipped',
  'Arrived at port',
  'Customs and NAFDAC cleared',
  'Received into stock',
] as const;

/** Documents needed to move from stage i to stage i + 1. */
export const DOCS_TO_LEAVE: Record<number, string[]> = {
  1: ['Proforma invoice'],
  2: ['Form M (bank)', 'NAFDAC import permit'],
  3: ['Commercial invoice', 'Packing list', 'Bill of lading / air waybill', 'Certificate of analysis'],
  4: [],
  5: ['PAAR (Nigeria Customs)', 'Duty payment receipt', 'NAFDAC port release'],
};

export const APPROVERS = [
  { role: 'Superintendent pharmacist', name: 'Thomas Bennett', checks: 'Registrations and product suitability' },
  { role: 'Owner', name: 'Elizabeth Carter', checks: 'Budget and supplier terms' },
] as const;

export interface ImportLine {
  productId: string;
  qty: number;
  unitUsd: number;
}

export interface Milestone {
  stage: number;
  at: string;
  note?: string;
}

export interface ReceivedBatch {
  productId: string;
  batch: string;
  expiry: string;
  qty: number;
}

export interface ImportOrder {
  id: string;
  supplierId: string;
  mode: 'Sea' | 'Air';
  incoterm: 'FOB' | 'CIF';
  lines: ImportLine[];
  stage: number;
  approvals: Record<string, string | undefined>;
  documents: string[];
  milestones: Milestone[];
  shipment?: { ref: string; container?: string; vessel?: string; etd: string; eta: string; port: string };
  received?: ReceivedBatch[];
  raisedBy: string;
}

export const fobUsd = (o: Pick<ImportOrder, 'lines'>) => o.lines.reduce((s, l) => s + l.qty * l.unitUsd, 0);

export interface Charge {
  name: string;
  amount: number;
  /** Stage from which the charge is known; before it, it is an estimate. */
  knownFrom: number;
}

/** Freight, insurance, duty, levies and local costs for an order, in US dollars. */
export function chargesFor(o: ImportOrder): Charge[] {
  const fob = fobUsd(o) * FX_RATE;
  const freight = (o.mode === 'Sea' ? 2_400 : 3_800) * FX_RATE;
  const insurance = Math.round(fob * 0.005 * 100) / 100;
  const cif = fob + freight + insurance;
  const list: Charge[] = [
    {
      name: o.incoterm === 'CIF' ? 'Freight (in supplier price)' : 'Freight',
      amount: o.incoterm === 'CIF' ? 0 : freight,
      knownFrom: 4,
    },
    { name: 'Marine / cargo insurance', amount: o.incoterm === 'CIF' ? 0 : insurance, knownFrom: 4 },
    { name: 'Import duty (10% of CIF)', amount: Math.round(cif * 0.1 * 100) / 100, knownFrom: 5 },
    { name: 'CISS and ETLS levies', amount: Math.round((fob * 0.01 + cif * 0.005) * 100) / 100, knownFrom: 5 },
    { name: 'NAFDAC inspection', amount: 100, knownFrom: 5 },
    { name: 'Port and terminal charges', amount: o.mode === 'Sea' ? 430 : 190, knownFrom: 6 },
    { name: 'Clearing agent', amount: 300, knownFrom: 6 },
    { name: 'Haulage to warehouse', amount: o.mode === 'Sea' ? 170 : 80, knownFrom: 7 },
  ];
  return list;
}

export interface LandedLine {
  productId: string;
  qty: number;
  fobHome: number;
  allocated: number;
  landedUnit: number;
  sellPrice: number;
  margin: number;
}

/** Allocates all charges to the lines by their share of the goods value. */
export function landedCost(o: ImportOrder): { lines: LandedLine[]; totalCharges: number; totalLanded: number } {
  const charges = chargesFor(o).reduce((s, c) => s + c.amount, 0);
  const fobTotal = fobUsd(o) * FX_RATE;
  let allocatedSoFar = 0;
  const lines = o.lines.map((l, i) => {
    const fobHome = l.qty * l.unitUsd * FX_RATE;
    // The last line takes the rounding remainder, so allocations add up exactly to the charges.
    const allocated =
      i === o.lines.length - 1 ? charges - allocatedSoFar : Math.round(((charges * fobHome) / fobTotal) * 100) / 100;
    allocatedSoFar += allocated;
    const landedUnit = (fobHome + allocated) / l.qty;
    const sellPrice = productById(l.productId)?.sellPrice ?? 0;
    return {
      productId: l.productId,
      qty: l.qty,
      fobHome,
      allocated,
      landedUnit,
      sellPrice,
      margin: sellPrice ? (sellPrice - landedUnit) / sellPrice : 0,
    };
  });
  return { lines, totalCharges: charges, totalLanded: fobTotal + charges };
}

/** An amount in the pharmacy's currency. */
export const naira = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const usd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const d = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString();

const allDocsUpTo = (stage: number) =>
  Object.entries(DOCS_TO_LEAVE).flatMap(([s, docs]) => (Number(s) < stage ? docs : []));

const milestonesUpTo = (stage: number, startDaysAgo: number) =>
  Array.from({ length: stage + 1 }, (_, i) => ({ stage: i, at: d(-startDaysAgo + i * 6) }));

const BOTH_APPROVED = { 'Superintendent pharmacist': d(-40), Owner: d(-39) };

export const SAMPLE_ORDERS: ImportOrder[] = [
  {
    id: 'IMP-2026-016',
    supplierId: 'hamburg',
    mode: 'Air',
    incoterm: 'FOB',
    lines: [
      { productId: 'bp-monitor', qty: 1_200, unitUsd: 9.5 },
      { productId: 'glucose-strips', qty: 3_000, unitUsd: 3.1 },
    ],
    stage: 0,
    approvals: {},
    documents: [],
    milestones: [{ stage: 0, at: d(-1) }],
    raisedBy: 'Daniel Brooks (import officer)',
  },
  {
    id: 'IMP-2026-015',
    supplierId: 'shanghai',
    mode: 'Sea',
    incoterm: 'FOB',
    lines: [
      { productId: 'gloves', qty: 4_000, unitUsd: 2.1 },
      { productId: 'syringes-5ml', qty: 3_000, unitUsd: 2.4 },
      { productId: 'face-masks', qty: 8_000, unitUsd: 0.75 },
    ],
    stage: 6,
    approvals: BOTH_APPROVED,
    documents: allDocsUpTo(6),
    milestones: milestonesUpTo(6, 45),
    shipment: {
      ref: 'B/L SHA-APP-778120',
      container: 'TGHU 482931-0 (40 ft)',
      vessel: 'MSC Lagos Star',
      etd: d(-21),
      eta: d(-3),
      port: 'Apapa, Lagos',
    },
    raisedBy: 'Daniel Brooks (import officer)',
  },
  {
    id: 'IMP-2026-014',
    supplierId: 'mumbai',
    mode: 'Sea',
    incoterm: 'FOB',
    lines: [
      { productId: 'amoxicillin-500', qty: 20_000, unitUsd: 0.95 },
      { productId: 'metformin-500', qty: 15_000, unitUsd: 0.8 },
      { productId: 'ciprofloxacin-500', qty: 10_000, unitUsd: 0.7 },
    ],
    stage: 4,
    approvals: BOTH_APPROVED,
    documents: allDocsUpTo(4),
    milestones: milestonesUpTo(4, 30),
    shipment: {
      ref: 'B/L NSA-APP-551902',
      container: 'MSKU 730114-6 (20 ft)',
      vessel: 'Maersk Kwame',
      etd: d(-6),
      eta: d(12),
      port: 'Apapa, Lagos',
    },
    raisedBy: 'Daniel Brooks (import officer)',
  },
  {
    id: 'IMP-2026-012',
    supplierId: 'mumbai',
    mode: 'Sea',
    incoterm: 'FOB',
    lines: [{ productId: 'artemether-lumefantrine', qty: 25_000, unitUsd: 1.1 }],
    stage: 7,
    approvals: BOTH_APPROVED,
    documents: allDocsUpTo(7),
    milestones: milestonesUpTo(7, 75),
    shipment: {
      ref: 'B/L NSA-APP-540017',
      container: 'MSKU 702285-1 (20 ft)',
      vessel: 'Maersk Kwame',
      etd: d(-50),
      eta: d(-32),
      port: 'Apapa, Lagos',
    },
    received: [{ productId: 'artemether-lumefantrine', batch: 'AL26-0917', expiry: '2028-08-31', qty: 25_000 }],
    raisedBy: 'Daniel Brooks (import officer)',
  },
];

// Sample data for the storefront preview. Prices are in US dollars and illustrative only.

export type Category =
  'Pain and fever' | 'Antibiotics' | 'Chronic care' | 'Vitamins' | 'First aid' | 'Medical supplies';

export interface Product {
  id: string;
  name: string;
  pack: string;
  category: Category;
  /** Retail price per pack. */
  price: number;
  /** Prescription-only: a pharmacist checks a prescription before it is dispensed. */
  rx: boolean;
  stock: 'In stock' | 'Low stock';
  description: string;
  /** B2B: packs per case and the smallest order. */
  casePack: number;
  moq: number;
}

export const CATEGORIES: Category[] = [
  'Pain and fever',
  'Antibiotics',
  'Chronic care',
  'Vitamins',
  'First aid',
  'Medical supplies',
];

export const PRODUCTS: Product[] = [
  {
    id: 'paracetamol-500',
    name: 'Paracetamol 500 mg tablets',
    pack: '96 tablets',
    category: 'Pain and fever',
    price: 2.5,
    rx: false,
    stock: 'In stock',
    description:
      'For mild to moderate pain and fever. Adults: 1–2 tablets every 4–6 hours, no more than 8 in 24 hours.',
    casePack: 50,
    moq: 10,
  },
  {
    id: 'ibuprofen-400',
    name: 'Ibuprofen 400 mg tablets',
    pack: '24 tablets',
    category: 'Pain and fever',
    price: 3.75,
    rx: false,
    stock: 'In stock',
    description: 'Anti-inflammatory pain relief. Take with food. Not suitable for everyone; ask the pharmacist.',
    casePack: 40,
    moq: 10,
  },
  {
    id: 'artemether-lumefantrine',
    name: 'Artemether/Lumefantrine 20/120 mg',
    pack: '24 tablets',
    category: 'Pain and fever',
    price: 7.3,
    rx: false,
    stock: 'In stock',
    description: 'Treatment of uncomplicated malaria. A full 3-day course; complete every dose.',
    casePack: 30,
    moq: 10,
  },
  {
    id: 'amoxicillin-500',
    name: 'Amoxicillin 500 mg capsules',
    pack: '21 capsules',
    category: 'Antibiotics',
    price: 6.05,
    rx: true,
    stock: 'In stock',
    description:
      'Antibiotic. Prescription only: upload your prescription and a pharmacist checks it before dispensing.',
    casePack: 50,
    moq: 10,
  },
  {
    id: 'ciprofloxacin-500',
    name: 'Ciprofloxacin 500 mg tablets',
    pack: '10 tablets',
    category: 'Antibiotics',
    price: 5.0,
    rx: true,
    stock: 'Low stock',
    description: 'Antibiotic. Prescription only.',
    casePack: 50,
    moq: 10,
  },
  {
    id: 'metformin-500',
    name: 'Metformin 500 mg tablets',
    pack: '56 tablets',
    category: 'Chronic care',
    price: 5.4,
    rx: true,
    stock: 'In stock',
    description: 'For type 2 diabetes. Prescription only; refill reminders available on your account.',
    casePack: 40,
    moq: 10,
  },
  {
    id: 'amlodipine-5',
    name: 'Amlodipine 5 mg tablets',
    pack: '28 tablets',
    category: 'Chronic care',
    price: 4.6,
    rx: true,
    stock: 'In stock',
    description: 'For high blood pressure. Prescription only.',
    casePack: 40,
    moq: 10,
  },
  {
    id: 'glucose-strips',
    name: 'Blood glucose test strips',
    pack: '50 strips',
    category: 'Chronic care',
    price: 19.8,
    rx: false,
    stock: 'In stock',
    description: 'Compatible with most common meters. Check the meter model on the box.',
    casePack: 20,
    moq: 5,
  },
  {
    id: 'vitamin-c-1000',
    name: 'Vitamin C 1000 mg effervescent',
    pack: '20 tablets',
    category: 'Vitamins',
    price: 5.85,
    rx: false,
    stock: 'In stock',
    description: 'Dissolve one tablet in water once a day.',
    casePack: 48,
    moq: 12,
  },
  {
    id: 'multivitamin',
    name: 'Adult multivitamin and minerals',
    pack: '30 tablets',
    category: 'Vitamins',
    price: 9.4,
    rx: false,
    stock: 'In stock',
    description: 'One tablet a day with food.',
    casePack: 36,
    moq: 12,
  },
  {
    id: 'ors',
    name: 'Oral rehydration salts (ORS)',
    pack: '10 sachets',
    category: 'First aid',
    price: 3.1,
    rx: false,
    stock: 'In stock',
    description: 'For dehydration from diarrhoea or vomiting. Mix each sachet with clean water as directed.',
    casePack: 50,
    moq: 10,
  },
  {
    id: 'plasters',
    name: 'Fabric plasters, assorted',
    pack: '40 plasters',
    category: 'First aid',
    price: 2.7,
    rx: false,
    stock: 'In stock',
    description: 'Breathable fabric plasters in assorted sizes.',
    casePack: 60,
    moq: 12,
  },
  {
    id: 'gloves',
    name: 'Nitrile examination gloves, medium',
    pack: 'Box of 100',
    category: 'Medical supplies',
    price: 15.6,
    rx: false,
    stock: 'In stock',
    description: 'Powder-free, non-sterile examination gloves.',
    casePack: 10,
    moq: 10,
  },
  {
    id: 'syringes-5ml',
    name: 'Syringes 5 ml with needle',
    pack: 'Box of 100',
    category: 'Medical supplies',
    price: 17.1,
    rx: false,
    stock: 'In stock',
    description: 'Single-use sterile syringes, 23G needle.',
    casePack: 10,
    moq: 5,
  },
  {
    id: 'face-masks',
    name: '3-ply surgical face masks',
    pack: 'Box of 50',
    category: 'Medical supplies',
    price: 6.25,
    rx: false,
    stock: 'In stock',
    description: 'Type IIR fluid-resistant masks.',
    casePack: 40,
    moq: 10,
  },
  {
    id: 'bp-monitor',
    name: 'Digital blood pressure monitor',
    pack: '1 unit',
    category: 'Medical supplies',
    price: 58.35,
    rx: false,
    stock: 'Low stock',
    description: 'Upper-arm cuff, memory for two users.',
    casePack: 10,
    moq: 2,
  },
];

export const productById = (id: string) => PRODUCTS.find((p) => p.id === id);

export const BRANCHES = ['Lekki Phase 1', 'Ikeja GRA', 'Yaba', 'Wuse II, Abuja'] as const;

export const DELIVERY_FEE = 3;
export const FREE_DELIVERY_FROM = 40;

/** B2B price groups: a discount off the retail price. */
export const PRICE_GROUPS = {
  Hospital: 0.2,
  Clinic: 0.15,
  Pharmacy: 0.22,
} as const;
export type PriceGroup = keyof typeof PRICE_GROUPS;

export const ORG_TYPES = ['Hospital', 'Clinic', 'Pharmacy'] as const satisfies readonly PriceGroup[];

export const wholesalePrice = (p: Product, group: PriceGroup) =>
  Math.round((p.price * (1 - PRICE_GROUPS[group])) / 10) * 10;

export const money = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* eslint-disable react-refresh/only-export-components -- the preview state: its provider plus hooks and helpers in one module */
import { createContext, type ReactNode, useContext, useEffect, useReducer } from 'react';
import { DELIVERY_FEE, FREE_DELIVERY_FROM, type PriceGroup, productById, wholesalePrice } from './data';

// The preview's state lives in this browser tab only (sessionStorage), so each
// visitor starts clean and nothing reaches the server.

export interface Line {
  productId: string;
  qty: number;
}

export interface OrderLine {
  productId: string;
  name: string;
  qty: number;
  unit: number;
}

export interface Order {
  id: string;
  kind: 'retail' | 'b2b';
  placedAt: string;
  lines: OrderLine[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  fulfilment: 'delivery' | 'pickup';
  branch: string;
  address?: string;
  payment: string;
  needsRx: boolean;
  prescriptionFile?: string;
  po?: string;
  site?: string;
  /** Index into the order's steps (see orderSteps). */
  step: number;
  /** B2B: the invoice has been paid. */
  paid?: boolean;
}

export interface BusinessApplication {
  orgName: string;
  orgType: PriceGroup;
  cac: string;
  pcn: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  sites: string[];
  documents: string[];
  requestedTerms: string;
  submittedAt: string;
}

export interface Business {
  status: 'pending' | 'approved';
  application: BusinessApplication;
  /** Review steps done so far while pending (0..3). */
  review: number;
  creditLimit: number;
  terms: string;
}

export interface PreviewState {
  cart: Line[];
  customer: { phone: string; name: string } | null;
  orders: Order[];
  business: Business | null;
  /** The visitor is looking at the shop as their approved business. */
  shopAsBusiness: boolean;
}

const EMPTY: PreviewState = { cart: [], customer: null, orders: [], business: null, shopAsBusiness: false };

type Action =
  | { type: 'cart.add'; productId: string; qty: number }
  | { type: 'cart.set'; productId: string; qty: number }
  | { type: 'cart.clear' }
  | { type: 'signIn'; phone: string; name: string }
  | { type: 'signOut' }
  | { type: 'order.place'; order: Order }
  | { type: 'order.advance'; id: string }
  | { type: 'order.pay'; id: string }
  | { type: 'business.apply'; application: BusinessApplication }
  | { type: 'business.reviewStep' }
  | { type: 'business.approve' }
  | { type: 'shopAsBusiness'; on: boolean }
  | { type: 'reset' };

export const orderSteps = (o: Pick<Order, 'kind' | 'fulfilment' | 'needsRx'>): string[] =>
  o.kind === 'b2b'
    ? ['Order received', 'Credit check passed', 'Picking and packing', 'Dispatched', 'Delivered', 'Invoiced']
    : [
        'Order placed',
        ...(o.needsRx ? ['Prescription checked by pharmacist'] : []),
        'Payment confirmed',
        'Picking and packing',
        o.fulfilment === 'delivery' ? 'Out for delivery' : 'Ready for pick-up',
        o.fulfilment === 'delivery' ? 'Delivered' : 'Collected',
      ];

function reducer(state: PreviewState, action: Action): PreviewState {
  switch (action.type) {
    case 'cart.add': {
      const found = state.cart.find((l) => l.productId === action.productId);
      const cart = found
        ? state.cart.map((l) => (l.productId === action.productId ? { ...l, qty: l.qty + action.qty } : l))
        : [...state.cart, { productId: action.productId, qty: action.qty }];
      return { ...state, cart };
    }
    case 'cart.set':
      return {
        ...state,
        cart:
          action.qty <= 0
            ? state.cart.filter((l) => l.productId !== action.productId)
            : state.cart.map((l) => (l.productId === action.productId ? { ...l, qty: action.qty } : l)),
      };
    case 'cart.clear':
      return { ...state, cart: [] };
    case 'signIn':
      return { ...state, customer: { phone: action.phone, name: action.name } };
    case 'signOut':
      return { ...state, customer: null, shopAsBusiness: false };
    case 'order.place':
      return { ...state, orders: [action.order, ...state.orders], cart: [] };
    case 'order.advance':
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.id ? { ...o, step: Math.min(o.step + 1, orderSteps(o).length - 1) } : o,
        ),
      };
    case 'order.pay':
      return { ...state, orders: state.orders.map((o) => (o.id === action.id ? { ...o, paid: true } : o)) };
    case 'business.apply':
      return {
        ...state,
        business: { status: 'pending', application: action.application, review: 0, creditLimit: 0, terms: '' },
      };
    case 'business.reviewStep':
      return state.business && state.business.status === 'pending'
        ? { ...state, business: { ...state.business, review: Math.min(state.business.review + 1, 3) } }
        : state;
    case 'business.approve':
      return state.business
        ? {
            ...state,
            business: { ...state.business, status: 'approved', review: 3, creditLimit: 5_000_000, terms: '30 days' },
            shopAsBusiness: true,
          }
        : state;
    case 'shopAsBusiness':
      return { ...state, shopAsBusiness: action.on && state.business?.status === 'approved' };
    case 'reset':
      return EMPTY;
  }
}

const KEY = 'pharmaplex.preview.v1';

function load(): PreviewState {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as PreviewState) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

const Ctx = createContext<{ state: PreviewState; dispatch: (a: Action) => void } | null>(null);

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Storage can be unavailable (private mode); the preview still works for this page view.
    }
  }, [state]);
  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>;
}

export function usePreview() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePreview needs PreviewProvider');
  return ctx;
}

/** Prices the visitor sees: wholesale when shopping as an approved business. */
export function usePricing() {
  const { state } = usePreview();
  const group =
    state.shopAsBusiness && state.business?.status === 'approved' ? state.business.application.orgType : null;
  return {
    group,
    unitPrice: (productId: string) => {
      const p = productById(productId);
      if (!p) return 0;
      return group ? wholesalePrice(p, group) : p.price;
    },
  };
}

export function cartTotals(cart: Line[], unitPrice: (id: string) => number, fulfilment: 'delivery' | 'pickup') {
  const subtotal = cart.reduce((sum, l) => sum + unitPrice(l.productId) * l.qty, 0);
  const deliveryFee = fulfilment === 'delivery' && subtotal > 0 && subtotal < FREE_DELIVERY_FROM ? DELIVERY_FEE : 0;
  return { subtotal, deliveryFee, total: subtotal + deliveryFee };
}

export const creditUsed = (orders: Order[]) =>
  orders.filter((o) => o.kind === 'b2b' && !o.paid).reduce((sum, o) => sum + o.total, 0);

let counter = 0;
export const newOrderId = (kind: Order['kind']) => {
  counter += 1;
  const n = (Date.now() % 100_000) + counter;
  return `${kind === 'b2b' ? 'B2B' : 'ORD'}-${String(n).padStart(6, '0')}`;
};

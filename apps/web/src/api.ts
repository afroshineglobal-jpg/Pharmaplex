import type {
  AdjustStockRequest, BatchHistoryDto, DashboardSummary, ExpiringBatchDto, LocationDto, LoginRequest, LoginResponse,
  ProductStockDto, ReceiveStockRequest, SessionUser, StockRowDto, TransferResultDto, TransferStockRequest,
  CreatePurchaseOrderRequest, CreateSupplierRequest, OrdersFromSuggestionsRequest, PurchaseOrderDto,
  PurchaseOrderSummaryDto, ReceiveGoodsRequest, ReorderSuggestionDto, SupplierDto, UpdatePurchaseOrderRequest,
  CloseShiftRequest, OpenShiftRequest, ShiftDto, TillProductDto,
  InvestorOverviewDto, CreateShelfRequest, SetPlacementRequest, ShelfDetailDto, ShelfDto,
  CreateSaleRequest, LiveEvent, SaleDto, SaleSummaryDto, SalesReportDto,
  AdjustPointsRequest, BulkDiscountCodesRequest, CreateCustomerRequest, CreateDiscountCodeRequest, CreatePrescriptionRequest,
  CustomerDetailDto, CustomerDto, CustomerLookupDto, DiscountCheckDto, DiscountCodeDto, LoyaltySettingsDto, PharmacistDto,
  PrescriptionDto, TillLoyaltyDto, UpdateCustomerRequest, UpdateDiscountCodeRequest,
  CreateProductRequest, ProductCreatedDto, StockImportRequest, StockImportResultDto, ProductInfoDto, UpdateProductInfoRequest,
} from '@pharmaplex/contracts';
import { useEffect, useRef, useState } from 'react';

const TOKEN_KEY = 'pharmaplex.token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable: stay signed in for this page only */
  }
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/** The server could not be reached: no connection, or the request never got an answer. */
export class NetworkError extends Error {
  constructor() {
    super('No connection to the server');
  }
}

/** True for errors worth trying again later: no connection, or the server is down or busy. */
export const isTemporary = (e: unknown) =>
  e instanceof NetworkError || (e instanceof ApiError && (e.status >= 500 || e.status === 408 || e.status === 429 || e.status === 401));

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new NetworkError();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const issue = Array.isArray(body.issues) && body.issues[0]?.message;
    throw new ApiError(res.status, issue || (typeof body.message === 'string' ? body.message : `Request failed (${res.status})`));
  }
  return res;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await send(path, init)).json() as Promise<T>;
}

const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const qs = (params: Record<string, string | number | undefined>) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][];
  return entries.length ? `?${new URLSearchParams(entries)}` : '';
};

export const api = {
  login: (body: LoginRequest) => post<LoginResponse>('/auth/login', body),
  me: () => request<SessionUser>('/auth/me'),
  dashboard: () => request<DashboardSummary>('/dashboard/summary'),
  locations: () => request<LocationDto[]>('/locations'),
  stock: (locationId?: string, search?: string) => request<StockRowDto[]>(`/stock${qs({ locationId, search })}`),
  productStock: (productId: string) => request<ProductStockDto>(`/stock/products/${productId}`),
  batchHistory: (batchId: string) => request<BatchHistoryDto>(`/stock/batches/${batchId}/history`),
  expiring: (days: number, locationId?: string) => request<ExpiringBatchDto[]>(`/stock/expiring${qs({ days, locationId })}`),
  receive: (body: ReceiveStockRequest) => post<{ batchId: string }>('/stock/receipts', body),
  adjust: (body: AdjustStockRequest) => post<{ ok: true }>('/stock/adjustments', body),
  transfer: (body: TransferStockRequest) => post<TransferResultDto>('/stock/transfers', body),
  createProduct: (body: CreateProductRequest) => post<ProductCreatedDto>('/products', body),
  productInfo: (id: string, locationId?: string) => request<ProductInfoDto>(`/products/${id}/info${qs({ locationId })}`),
  updateProductInfo: (id: string, body: UpdateProductInfoRequest) => patch<ProductInfoDto>(`/products/${id}/info`, body),
  importStock: (body: StockImportRequest) => post<StockImportResultDto>('/stock/import', body),

  suppliers: () => request<SupplierDto[]>('/suppliers'),
  createSupplier: (body: CreateSupplierRequest) => post<SupplierDto>('/suppliers', body),
  orders: (f: { status?: string; locationId?: string; supplierId?: string } = {}) =>
    request<PurchaseOrderSummaryDto[]>(`/purchase-orders${qs(f)}`),
  order: (id: string) => request<PurchaseOrderDto>(`/purchase-orders/${id}`),
  createOrder: (body: CreatePurchaseOrderRequest) => post<PurchaseOrderDto>('/purchase-orders', body),
  updateOrder: (id: string, body: UpdatePurchaseOrderRequest) => patch<PurchaseOrderDto>(`/purchase-orders/${id}`, body),
  sendOrder: (id: string) => post<PurchaseOrderDto>(`/purchase-orders/${id}/send`),
  cancelOrder: (id: string) => post<PurchaseOrderDto>(`/purchase-orders/${id}/cancel`),
  receiveGoods: (id: string, body: ReceiveGoodsRequest) => post<PurchaseOrderDto>(`/purchase-orders/${id}/receipts`, body),
  suggestions: (locationId: string) => request<ReorderSuggestionDto[]>(`/reorder-suggestions${qs({ locationId })}`),
  ordersFromSuggestions: (body: OrdersFromSuggestionsRequest) => post<PurchaseOrderSummaryDto[]>('/reorder-suggestions/orders', body),

  createSale: (body: CreateSaleRequest) => post<SaleDto>('/sales', body),
  sales: (f: { locationId?: string; date?: string } = {}) => request<SaleSummaryDto[]>(`/sales${qs(f)}`),
  sale: (id: string) => request<SaleDto>(`/sales/${id}`),
  tillProducts: (locationId: string) => request<TillProductDto[]>(`/till/products${qs({ locationId })}`),
  currentShift: () => request<ShiftDto | null>('/shifts/current'),
  shifts: (locationId?: string) => request<ShiftDto[]>(`/shifts${qs({ locationId })}`),
  shift: (id: string) => request<ShiftDto>(`/shifts/${id}`),
  openShift: (body: OpenShiftRequest) => post<ShiftDto>('/shifts', body),
  closeShift: (id: string, body: CloseShiftRequest) => post<ShiftDto>(`/shifts/${id}/close`, body),
  shelves: (locationId: string) => request<ShelfDto[]>(`/shelves${qs({ locationId })}`),
  shelf: (id: string) => request<ShelfDetailDto>(`/shelves/${id}`),
  createShelf: (body: CreateShelfRequest) => post<ShelfDto>('/shelves', body),
  setPlacement: (productId: string, body: SetPlacementRequest) =>
    request<{ shelfCode: string | null }>(`/products/${productId}/placement`, { method: 'PUT', body: JSON.stringify(body) }),
  investorOverview: () => request<InvestorOverviewDto>('/investor/overview'),
  resetDemo: () => post<{ ok: true }>('/demo/reset', { confirm: 'RESET' }),
  salesReport: (days: number, locationId?: string) => request<SalesReportDto>(`/reports/sales${qs({ days, locationId })}`),

  customers: (search?: string) => request<CustomerDto[]>(`/customers${qs({ search })}`),
  lookupCustomer: (phone: string) => request<CustomerLookupDto | null>(`/customers/lookup${qs({ phone })}`),
  createCustomer: (body: CreateCustomerRequest) => post<CustomerDto>('/customers', body),
  customer: (id: string) => request<CustomerDetailDto>(`/customers/${id}`),
  updateCustomer: (id: string, body: UpdateCustomerRequest) => patch<CustomerDto>(`/customers/${id}`, body),
  adjustPoints: (id: string, body: AdjustPointsRequest) => post<{ pointsBalance: number }>(`/customers/${id}/points`, body),
  loyaltySettings: () => request<LoyaltySettingsDto>('/loyalty/settings'),
  saveLoyaltySettings: (body: LoyaltySettingsDto) => request<LoyaltySettingsDto>('/loyalty/settings', { method: 'PUT', body: JSON.stringify(body) }),
  tillLoyalty: (locationId: string) => request<TillLoyaltyDto>(`/till/loyalty${qs({ locationId })}`),
  pharmacists: () => request<PharmacistDto[]>('/till/pharmacists'),
  createPrescription: (body: CreatePrescriptionRequest) => post<PrescriptionDto>('/prescriptions', body),
  uploadPrescriptionFile: (id: string, file: { mime: string; data: ArrayBuffer }) =>
    request<{ ok: true }>(`/prescriptions/${id}/file`, { method: 'PUT', body: file.data, headers: { 'content-type': file.mime } }),
  /** The prescription image or PDF, as a blob the page can show (only for pharmacists and the owner). */
  prescriptionFile: async (id: string) => (await send(`/prescriptions/${id}/file`)).blob(),
  discountCodes: () => request<DiscountCodeDto[]>('/discount-codes'),
  createDiscountCode: (body: CreateDiscountCodeRequest) => post<DiscountCodeDto>('/discount-codes', body),
  bulkDiscountCodes: (body: BulkDiscountCodesRequest) => post<{ created: number }>('/discount-codes/bulk', body),
  updateDiscountCode: (id: string, body: UpdateDiscountCodeRequest) => patch<DiscountCodeDto>(`/discount-codes/${id}`, body),
  checkDiscount: (code: string, locationId: string, phone?: string) => request<DiscountCheckDto>(`/discount-codes/check${qs({ code, locationId, phone })}`),
};

/**
 * Listen to the server's live events while the page is open. Uses a streamed
 * fetch (so the sign-in token goes in a header, not the URL) and reconnects
 * after a drop. Returns whether the stream is connected.
 */
export function useLiveEvents(onEvent: (e: LiveEvent) => void): boolean {
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    const stop = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      try {
        const token = getToken();
        const res = await fetch('/api/events', {
          headers: token ? { authorization: `Bearer ${token}` } : {},
          signal: stop.signal,
        });
        if (!res.ok || !res.body) throw new Error(String(res.status));
        setLive(true);
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const part of parts) {
            const data = part.split('\n').find((l) => l.startsWith('data: '));
            if (data) handler.current(JSON.parse(data.slice(6)) as LiveEvent);
          }
        }
      } catch {
        /* dropped or refused: try again below */
      }
      setLive(false);
      if (!stop.signal.aborted) retry = setTimeout(connect, 5000);
    };
    connect();
    return () => {
      stop.abort();
      clearTimeout(retry);
    };
  }, []);
  return live;
}

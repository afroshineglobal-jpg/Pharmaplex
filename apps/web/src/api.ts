import type {
  AdjustStockRequest, BatchHistoryDto, DashboardSummary, ExpiringBatchDto, LocationDto, LoginRequest, LoginResponse,
  ProductStockDto, ReceiveStockRequest, SessionUser, StockRowDto, TransferResultDto, TransferStockRequest,
  CreatePurchaseOrderRequest, CreateSupplierRequest, OrdersFromSuggestionsRequest, PurchaseOrderDto,
  PurchaseOrderSummaryDto, ReceiveGoodsRequest, ReorderSuggestionDto, SupplierDto, UpdatePurchaseOrderRequest,
} from '@pharmaplex/contracts';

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

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const issue = Array.isArray(body.issues) && body.issues[0]?.message;
    throw new ApiError(res.status, issue || (typeof body.message === 'string' ? body.message : `Request failed (${res.status})`));
  }
  return res.json() as Promise<T>;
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
};

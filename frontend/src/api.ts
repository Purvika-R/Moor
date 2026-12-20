import type {
  Category,
  Centre,
  ClaimResponse,
  HarbourSnapshot,
  RuntimeSettings,
  Shelter,
  Size,
  StockBatch,
  Volunteer,
} from './types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export class ApiError extends Error {
  status: number;
  detail: string;
  remaining_qty?: number;

  constructor(status: number, detail: string, remaining_qty?: number) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.remaining_qty = remaining_qty;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const detail = data?.detail || data?.error || `HTTP ${res.status}`;
    const remaining_qty = typeof data?.remaining_qty === 'number' ? data.remaining_qty : undefined;
    throw new ApiError(res.status, detail, remaining_qty);
  }
  return data as T;
}

export function generateIdempotencyKey(prefix = 'moor'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const api = {
  getHarbour: () => request<HarbourSnapshot>('/api/harbour'),

  // Settings
  updateSettings: (payload: Partial<RuntimeSettings>) =>
    request<RuntimeSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSettings: () => request<{ deleted: boolean }>('/api/settings', { method: 'DELETE' }),

  // Categories
  createCategory: (payload: { name: string; unit?: string; description?: string }) =>
    request<Category>('/api/categories', { method: 'POST', body: JSON.stringify(payload) }),
  updateCategory: (id: string, payload: { name?: string; unit?: string; description?: string }) =>
    request<Category>(`/api/categories/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCategory: (id: string) =>
    request<{ deleted: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),

  // Sizes
  createSize: (payload: { name: string; label?: string; sort_order?: number }) =>
    request<Size>('/api/sizes', { method: 'POST', body: JSON.stringify(payload) }),
  updateSize: (id: string, payload: { name?: string; label?: string; sort_order?: number }) =>
    request<Size>(`/api/sizes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSize: (id: string) =>
    request<{ deleted: boolean }>(`/api/sizes/${id}`, { method: 'DELETE' }),

  // Centres
  createCentre: (payload: { name: string; location?: string; pier_code?: string; notes?: string }) =>
    request<Centre>('/api/centres', { method: 'POST', body: JSON.stringify(payload) }),
  updateCentre: (
    id: string,
    payload: { name?: string; location?: string; pier_code?: string; notes?: string }
  ) => request<Centre>(`/api/centres/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCentre: (id: string) =>
    request<{ deleted: boolean }>(`/api/centres/${id}`, { method: 'DELETE' }),

  // Shelters
  createShelter: (payload: {
    name: string;
    location?: string;
    berth_code?: string;
    capacity?: number;
    thresholds: Record<string, number>;
    stock: Record<string, number>;
  }) => request<Shelter>('/api/shelters', { method: 'POST', body: JSON.stringify(payload) }),
  updateShelter: (
    id: string,
    payload: {
      name?: string;
      location?: string;
      berth_code?: string;
      capacity?: number;
      thresholds?: Record<string, number>;
      stock?: Record<string, number>;
    }
  ) => request<Shelter>(`/api/shelters/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteShelter: (id: string) =>
    request<{ deleted: boolean }>(`/api/shelters/${id}`, { method: 'DELETE' }),
  adjustShelterStock: (
    shelterId: string,
    payload: { category_id: string; size_id: string; delta: number; reason?: string }
  ) =>
    request<{ shelter: Shelter; alerts_triggered: unknown[] }>(`/api/shelters/${shelterId}/stock`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Volunteers
  createVolunteer: (payload: {
    name: string;
    call_sign?: string;
    contact?: string;
    sns_protocol?: string;
    subscribe_sns?: boolean;
    active?: boolean;
  }) => request<Volunteer>('/api/volunteers', { method: 'POST', body: JSON.stringify(payload) }),
  updateVolunteer: (
    id: string,
    payload: {
      name?: string;
      call_sign?: string;
      contact?: string;
      sns_protocol?: string;
      subscribe_sns?: boolean;
      active?: boolean;
    }
  ) => request<Volunteer>(`/api/volunteers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteVolunteer: (id: string) =>
    request<{ deleted: boolean }>(`/api/volunteers/${id}`, { method: 'DELETE' }),

  // Stock Batches (Boats)
  createBatch: (payload: {
    centre_id: string;
    category_id: string;
    size_id: string;
    boat_name: string;
    item_label?: string;
    quantity: number;
  }) => request<StockBatch>('/api/batches', { method: 'POST', body: JSON.stringify(payload) }),
  updateBatch: (
    id: string,
    payload: {
      boat_name?: string;
      item_label?: string;
      centre_id?: string;
      category_id?: string;
      size_id?: string;
      total_qty?: number;
    }
  ) => request<StockBatch>(`/api/batches/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteBatch: (id: string) =>
    request<{ deleted: boolean }>(`/api/batches/${id}`, { method: 'DELETE' }),

  // Claims & Deliveries
  createClaim: (payload: {
    batch_id: string;
    shelter_id: string;
    volunteer_id: string;
    quantity: number;
    idempotency_key: string;
    expiry_seconds?: number;
  }) => request<ClaimResponse>('/api/claims', { method: 'POST', body: JSON.stringify(payload) }),
  transitionClaim: (
    claimId: string,
    action: 'assign' | 'pick_up' | 'in_transit' | 'depart' | 'deliver' | 'cancel'
  ) =>
    request<{ claim: ClaimResponse['claim'] }>(`/api/claims/${claimId}/transition`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  sweepExpired: () =>
    request<{ expired_count: number; expired_claim_ids: string[] }>('/api/claims/sweep-expired', {
      method: 'POST',
    }),
};

export interface RuntimeSettings {
  configured: boolean;
  harbour_name: string | null;
  reservation_expiry_seconds: number | null;
  sns_topic_arn: string | null;
  updated_at_ms?: number;
}

export interface Category {
  id: string;
  name: string;
  unit?: string | null;
  description?: string | null;
  created_at_ms?: number;
}

export interface Size {
  id: string;
  name: string;
  label?: string | null;
  sort_order?: number | null;
  created_at_ms?: number;
}

export interface Centre {
  id: string;
  name: string;
  location?: string | null;
  pier_code?: string | null;
  notes?: string | null;
  created_at_ms?: number;
}

export interface Shelter {
  id: string;
  name: string;
  location?: string | null;
  berth_code?: string | null;
  capacity?: number | null;
  thresholds: Record<string, number>;
  stock: Record<string, number>;
  created_at_ms?: number;
}

export interface Volunteer {
  id: string;
  name: string;
  call_sign?: string | null;
  contact?: string | null;
  sns_protocol?: string | null;
  sns_subscription_arn?: string | null;
  active: boolean;
  created_at_ms?: number;
}

export interface StockBatch {
  id: string;
  centre_id: string;
  category_id: string;
  size_id: string;
  boat_name: string;
  item_label?: string | null;
  total_qty: number;
  available_qty: number;
  reserved_qty: number;
  in_transit_qty: number;
  delivered_qty: number;
  created_at_ms?: number;
}

export type ClaimStatus =
  | 'pending'
  | 'reserved'
  | 'assigned'
  | 'picked_up'
  | 'in_transit'
  | 'delivered'
  | 'cancelled';

export interface ClaimStageEntry {
  stage: ClaimStatus;
  timestamp_ms: number;
  reason?: string;
}

export interface Claim {
  id: string;
  batch_id: string;
  centre_id: string;
  shelter_id: string;
  volunteer_id: string;
  category_id: string;
  size_id: string;
  quantity: number;
  status: ClaimStatus;
  cancel_reason?: string | null;
  is_expired?: boolean;
  idempotency_key: string;
  stage_history?: ClaimStageEntry[];
  created_at_ms: number;
  expires_at_ms: number;
  assigned_at_ms?: number;
  picked_up_at_ms?: number;
  in_transit_at_ms?: number;
  departed_at_ms?: number;
  delivered_at_ms?: number;
  cancelled_at_ms?: number;
  updated_at_ms?: number;
}

export interface InventoryReportTotals {
  donated: number;
  remaining: number;
  reserved: number;
  in_transit: number;
  distributed: number;
  conserved: boolean;
}

export interface CrateReportRow {
  batch_id: string;
  crate_name: string;
  centre_id: string;
  category_id: string;
  size_id: string;
  donated: number;
  remaining: number;
  reserved: number;
  in_transit: number;
  distributed: number;
  conserved: boolean;
}

export interface InventoryReport {
  totals: InventoryReportTotals;
  by_crate: CrateReportRow[];
}

export interface SnsAlert {
  id: string;
  shelter_id: string;
  shelter_name: string;
  category_id: string;
  category_name: string;
  size_id: string;
  size_name: string;
  current_stock: number;
  threshold: number;
  deficit: number;
  sns_topic_arn?: string | null;
  sns_message_id?: string | null;
  status: string;
  created_at_ms: number;
}

export interface HarbourSnapshot {
  settings: RuntimeSettings;
  categories: Category[];
  sizes: Size[];
  centres: Centre[];
  shelters: Shelter[];
  volunteers: Volunteer[];
  batches: StockBatch[];
  claims: Claim[];
  alerts: SnsAlert[];
  report?: InventoryReport;
  expired_swept: number;
  server_time_ms: number;
}

export interface ClaimResponse {
  claim: Claim;
  idempotent_replay: boolean;
}

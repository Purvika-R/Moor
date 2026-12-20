import type { Category, Centre, Claim, HarbourSnapshot, Shelter, StockBatch, Volunteer } from '../types';

export type NavPage =
  | 'home'
  | 'donations'
  | 'inventory'
  | 'requests'
  | 'volunteers'
  | 'deliveries'
  | 'locations'
  | 'reports';

export const ACTIVE_CLAIM_STATUSES = new Set<Claim['status']>([
  'pending',
  'reserved',
  'assigned',
  'picked_up',
  'in_transit',
]);

export function classifyCategory(category?: Category): 'blanket' | 'jacket' | 'other' {
  if (!category) return 'other';
  const label = `${category.name} ${category.unit ?? ''}`.toLowerCase();
  if (label.includes('blanket')) return 'blanket';
  if (label.includes('jacket') || label.includes('coat') || label.includes('parka')) return 'jacket';
  return 'other';
}

export function isSameLocalDay(tsMs: number | undefined, refMs: number): boolean {
  if (!tsMs) return false;
  const d = new Date(tsMs);
  const r = new Date(refMs);
  return (
    d.getFullYear() === r.getFullYear() &&
    d.getMonth() === r.getMonth() &&
    d.getDate() === r.getDate()
  );
}

export function formatTimeShort(tsMs?: number): string {
  if (!tsMs) return '—';
  return new Date(tsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTimeShort(tsMs?: number): string {
  if (!tsMs) return '—';
  return new Date(tsMs).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatClaimStatus(status: Claim['status'], isExpired?: boolean): string {
  if (isExpired) return 'Expired';
  switch (status) {
    case 'pending':
    case 'reserved':
      return 'Pending';
    case 'assigned':
      return 'Assigned';
    case 'picked_up':
      return 'Collected';
    case 'in_transit':
      return 'Out for Delivery';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function getClaimStatusTone(
  status: Claim['status'],
  isExpired?: boolean
): 'pine' | 'amber' | 'neutral' | 'muted' {
  if (isExpired || status === 'cancelled') return 'muted';
  if (status === 'delivered') return 'pine';
  if (status === 'in_transit' || status === 'picked_up' || status === 'assigned') return 'amber';
  return 'neutral';
}

export function getNextStageAction(
  status: Claim['status']
): { action: 'assign' | 'pick_up' | 'in_transit' | 'deliver'; label: string } | null {
  switch (status) {
    case 'pending':
    case 'reserved':
      return { action: 'assign', label: 'Assign' };
    case 'assigned':
      return { action: 'pick_up', label: 'Mark Collected' };
    case 'picked_up':
      return { action: 'in_transit', label: 'Out for Delivery' };
    case 'in_transit':
      return { action: 'deliver', label: 'Mark Delivered' };
    default:
      return null;
  }
}

export interface CentreSummary {
  centre: Centre;
  batchCount: number;
  blankets: number;
  jackets: number;
  other: number;
  available: number;
  donated: number;
  reserved: number;
  inTransit: number;
  delivered: number;
}

export interface ShelterRequestRow {
  shelter: Shelter;
  blanketsNeeded: number;
  jacketsNeeded: number;
  otherNeeded: number;
  totalNeeded: number;
  blanketsStock: number;
  jacketsStock: number;
  totalStock: number;
  totalThreshold: number;
  status: 'Pending' | 'Approved';
  statusReason: string;
  activeClaimsCount: number;
  deliveredClaimsCount: number;
  items: Array<{
    key: string;
    categoryId: string;
    categoryName: string;
    sizeId: string;
    sizeName: string;
    threshold: number;
    stock: number;
    needed: number;
  }>;
}

export interface VolunteerActivityRow {
  volunteer: Volunteer;
  activeClaims: number;
  deliveredClaims: number;
  cancelledClaims: number;
  totalItemsDelivered: number;
  totalItemsActive: number;
}

export interface DashboardMetrics {
  centresCount: number;
  sheltersCount: number;
  itemsInStock: number;
  activeVolunteersCount: number;
  deliveriesToday: number;

  // Live Inventory (available stock — matches sum of centre counts)
  blanketsAvailable: number;
  jacketsAvailable: number;
  otherAvailable: number;
  centreCountsSum: number;
  totalsMatch: boolean;

  // Conservation totals across all batches
  donatedTotal: number;
  reservedTotal: number;
  inTransitTotal: number;
  deliveredTotal: number;
  conserved: boolean;

  // Breakdowns
  centreSummaries: CentreSummary[];
  shelterRequests: ShelterRequestRow[];
  volunteerActivity: VolunteerActivityRow[];

  // Delivery tracking counts
  pendingCount: number;
  assignedCount: number;
  collectedCount: number;
  outForDeliveryCount: number;
  deliveredCount: number;
  cancelledCount: number;
  expiredCount: number;

  // Timeline latest timestamps
  latestCollectedAtMs?: number;
  latestOutForDeliveryAtMs?: number;
  latestDeliveredAtMs?: number;

  // Request summary counts
  pendingRequestsCount: number;
  approvedRequestsCount: number;
  totalItemsNeeded: number;

  // Lookup maps
  catMap: Map<string, Category>;
  sizeMap: Map<string, { id: string; name: string; label?: string | null }>;
  centreMap: Map<string, Centre>;
  shelterMap: Map<string, Shelter>;
  volMap: Map<string, Volunteer>;
  batchMap: Map<string, StockBatch>;
}

export function computeDashboardMetrics(snapshot: HarbourSnapshot, nowMs: number): DashboardMetrics {
  const catMap = new Map(snapshot.categories.map((c) => [c.id, c]));
  const sizeMap = new Map(snapshot.sizes.map((s) => [s.id, s]));
  const centreMap = new Map(snapshot.centres.map((c) => [c.id, c]));
  const shelterMap = new Map(snapshot.shelters.map((s) => [s.id, s]));
  const volMap = new Map(snapshot.volunteers.map((v) => [v.id, v]));
  const batchMap = new Map(snapshot.batches.map((b) => [b.id, b]));

  let blanketsAvailable = 0;
  let jacketsAvailable = 0;
  let otherAvailable = 0;
  let donatedTotal = 0;
  let reservedTotal = 0;
  let inTransitTotal = 0;
  let deliveredTotal = 0;
  let itemsInStock = 0;

  const centreAgg = new Map<string, CentreSummary>();
  for (const centre of snapshot.centres) {
    centreAgg.set(centre.id, {
      centre,
      batchCount: 0,
      blankets: 0,
      jackets: 0,
      other: 0,
      available: 0,
      donated: 0,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
    });
  }

  for (const b of snapshot.batches) {
    const kind = classifyCategory(catMap.get(b.category_id));
    const avail = Number(b.available_qty) || 0;
    const donated = Number(b.total_qty) || 0;
    const res = Number(b.reserved_qty) || 0;
    const transit = Number(b.in_transit_qty) || 0;
    const deliv = Number(b.delivered_qty) || 0;

    itemsInStock += avail;
    donatedTotal += donated;
    reservedTotal += res;
    inTransitTotal += transit;
    deliveredTotal += deliv;

    if (kind === 'blanket') blanketsAvailable += avail;
    else if (kind === 'jacket') jacketsAvailable += avail;
    else otherAvailable += avail;

    const cs = centreAgg.get(b.centre_id);
    if (cs) {
      cs.batchCount += 1;
      cs.available += avail;
      cs.donated += donated;
      cs.reserved += res;
      cs.inTransit += transit;
      cs.delivered += deliv;
      if (kind === 'blanket') cs.blankets += avail;
      else if (kind === 'jacket') cs.jackets += avail;
      else cs.other += avail;
    }
  }

  const centreSummaries = snapshot.centres.map((c) => centreAgg.get(c.id)!);
  const centreCountsSum = centreSummaries.reduce((acc, s) => acc + s.available, 0);
  const totalsMatch = blanketsAvailable + jacketsAvailable + otherAvailable === centreCountsSum;
  const conserved = donatedTotal === itemsInStock + reservedTotal + inTransitTotal + deliveredTotal;

  // Claim counts & timestamps
  let pendingCount = 0;
  let assignedCount = 0;
  let collectedCount = 0;
  let outForDeliveryCount = 0;
  let deliveredCount = 0;
  let cancelledCount = 0;
  let expiredCount = 0;
  let deliveriesToday = 0;

  let latestCollectedAtMs: number | undefined;
  let latestOutForDeliveryAtMs: number | undefined;
  let latestDeliveredAtMs: number | undefined;

  const claimsByShelter = new Map<string, Claim[]>();
  const claimsByVolunteer = new Map<string, Claim[]>();

  for (const c of snapshot.claims) {
    const sList = claimsByShelter.get(c.shelter_id) || [];
    sList.push(c);
    claimsByShelter.set(c.shelter_id, sList);

    const vList = claimsByVolunteer.get(c.volunteer_id) || [];
    vList.push(c);
    claimsByVolunteer.set(c.volunteer_id, vList);

    if (c.status === 'pending' || c.status === 'reserved') pendingCount += 1;
    else if (c.status === 'assigned') assignedCount += 1;
    else if (c.status === 'picked_up') collectedCount += 1;
    else if (c.status === 'in_transit') outForDeliveryCount += 1;
    else if (c.status === 'delivered') {
      deliveredCount += 1;
      const deliveredTs = c.delivered_at_ms ?? c.updated_at_ms;
      if (isSameLocalDay(deliveredTs, nowMs)) {
        deliveriesToday += 1;
      }
      if (deliveredTs && (!latestDeliveredAtMs || deliveredTs > latestDeliveredAtMs)) {
        latestDeliveredAtMs = deliveredTs;
      }
    } else if (c.status === 'cancelled') {
      cancelledCount += 1;
      if (c.is_expired) expiredCount += 1;
    }

    const pickedTs = c.picked_up_at_ms ?? (c.status === 'picked_up' ? c.updated_at_ms : undefined);
    if (pickedTs && (!latestCollectedAtMs || pickedTs > latestCollectedAtMs)) {
      latestCollectedAtMs = pickedTs;
    }
    const transitTs =
      c.in_transit_at_ms ?? c.departed_at_ms ?? (c.status === 'in_transit' ? c.updated_at_ms : undefined);
    if (transitTs && (!latestOutForDeliveryAtMs || transitTs > latestOutForDeliveryAtMs)) {
      latestOutForDeliveryAtMs = transitTs;
    }
  }

  // Shelter Requests
  let pendingRequestsCount = 0;
  let approvedRequestsCount = 0;
  let totalItemsNeeded = 0;

  const shelterRequests: ShelterRequestRow[] = snapshot.shelters.map((shelter) => {
    const thresholds = shelter.thresholds || {};
    const stock = shelter.stock || {};
    const keys = new Set([...Object.keys(thresholds), ...Object.keys(stock)]);

    let blanketsNeeded = 0;
    let jacketsNeeded = 0;
    let otherNeeded = 0;
    let blanketsStock = 0;
    let jacketsStock = 0;
    let totalStock = 0;
    let totalThreshold = 0;
    const items: ShelterRequestRow['items'] = [];

    for (const key of keys) {
      const [categoryId, sizeId] = key.split('::');
      const cat = catMap.get(categoryId);
      const size = sizeMap.get(sizeId);
      const kind = classifyCategory(cat);
      const thr = Number(thresholds[key] ?? 0);
      const stk = Number(stock[key] ?? 0);
      const needed = Math.max(0, thr - stk);

      totalThreshold += thr;
      totalStock += stk;

      if (kind === 'blanket') {
        blanketsNeeded += needed;
        blanketsStock += stk;
      } else if (kind === 'jacket') {
        jacketsNeeded += needed;
        jacketsStock += stk;
      } else {
        otherNeeded += needed;
      }

      items.push({
        key,
        categoryId,
        categoryName: cat?.name || categoryId,
        sizeId,
        sizeName: size?.name || sizeId,
        threshold: thr,
        stock: stk,
        needed,
      });
    }

    const totalNeeded = blanketsNeeded + jacketsNeeded + otherNeeded;
    totalItemsNeeded += totalNeeded;

    const sClaims = claimsByShelter.get(shelter.id) || [];
    const activeClaims = sClaims.filter((c) => ACTIVE_CLAIM_STATUSES.has(c.status));
    const deliveredClaims = sClaims.filter((c) => c.status === 'delivered');
    const approvedClaimActive = sClaims.some(
      (c) =>
        c.status === 'assigned' ||
        c.status === 'picked_up' ||
        c.status === 'in_transit' ||
        c.status === 'delivered'
    );

    let status: 'Pending' | 'Approved' = 'Pending';
    let statusReason = 'Awaiting allocation';
    if (totalNeeded === 0) {
      status = 'Approved';
      statusReason = totalThreshold > 0 ? 'Stock met' : 'No deficit';
    } else if (approvedClaimActive) {
      status = 'Approved';
      statusReason = 'Allocation active';
    } else if (activeClaims.length > 0) {
      status = 'Pending';
      statusReason = 'Claim pending';
    }

    if (status === 'Approved') approvedRequestsCount += 1;
    else pendingRequestsCount += 1;

    return {
      shelter,
      blanketsNeeded,
      jacketsNeeded,
      otherNeeded,
      totalNeeded,
      blanketsStock,
      jacketsStock,
      totalStock,
      totalThreshold,
      status,
      statusReason,
      activeClaimsCount: activeClaims.length,
      deliveredClaimsCount: deliveredClaims.length,
      items,
    };
  });

  // Volunteer Activity
  const volunteerActivity: VolunteerActivityRow[] = snapshot.volunteers.map((vol) => {
    const vClaims = claimsByVolunteer.get(vol.id) || [];
    let activeClaims = 0;
    let deliveredClaims = 0;
    let cancelledClaims = 0;
    let totalItemsDelivered = 0;
    let totalItemsActive = 0;

    for (const c of vClaims) {
      if (ACTIVE_CLAIM_STATUSES.has(c.status)) {
        activeClaims += 1;
        totalItemsActive += Number(c.quantity) || 0;
      } else if (c.status === 'delivered') {
        deliveredClaims += 1;
        totalItemsDelivered += Number(c.quantity) || 0;
      } else if (c.status === 'cancelled') {
        cancelledClaims += 1;
      }
    }

    return {
      volunteer: vol,
      activeClaims,
      deliveredClaims,
      cancelledClaims,
      totalItemsDelivered,
      totalItemsActive,
    };
  });

  return {
    centresCount: snapshot.centres.length,
    sheltersCount: snapshot.shelters.length,
    itemsInStock,
    activeVolunteersCount: snapshot.volunteers.filter((v) => v.active).length,
    deliveriesToday,

    blanketsAvailable,
    jacketsAvailable,
    otherAvailable,
    centreCountsSum,
    totalsMatch,

    donatedTotal,
    reservedTotal,
    inTransitTotal,
    deliveredTotal,
    conserved,

    centreSummaries,
    shelterRequests,
    volunteerActivity,

    pendingCount,
    assignedCount,
    collectedCount,
    outForDeliveryCount,
    deliveredCount,
    cancelledCount,
    expiredCount,

    latestCollectedAtMs,
    latestOutForDeliveryAtMs,
    latestDeliveredAtMs,

    pendingRequestsCount,
    approvedRequestsCount,
    totalItemsNeeded,

    catMap,
    sizeMap,
    centreMap,
    shelterMap,
    volMap,
    batchMap,
  };
}

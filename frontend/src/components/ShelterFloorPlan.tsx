import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, generateIdempotencyKey } from '../api';
import type { Claim, HarbourSnapshot, Shelter, StockBatch } from '../types';

interface ShelterFloorPlanProps {
  snapshot: HarbourSnapshot;
  nowMs: number;
  onRefresh: () => Promise<void>;
  onOpenLogbook: (section?: string) => void;
  onTransitionClaim: (
    claimId: string,
    action: 'assign' | 'pick_up' | 'in_transit' | 'depart' | 'deliver' | 'cancel'
  ) => Promise<void>;
  onAdjustShelterStock: (shelterId: string, categoryId: string, sizeId: string, delta: number) => Promise<void>;
  onWhisper: (msg: string) => void;
}

interface RaceResultTag {
  volunteerId: string;
  volunteerName: string;
  won: boolean;
  claimId?: string;
  quantity: number;
  note: string;
}

interface RaceMoment {
  batchId: string;
  tags: RaceResultTag[];
  createdAtMs: number;
}

interface FadingClaim {
  claim: Claim;
  startedAtMs: number;
}

type PopoverState =
  | { kind: 'claim'; claim: Claim; x: number; y: number }
  | { kind: 'shelter'; shelter: Shelter; x: number; y: number }
  | null;

interface StoreroomLayout {
  centreId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  doorY: number;
  slotSize: number;
  slots: Array<{
    batch: StockBatch;
    x: number;
    y: number;
    shelfY: number;
    pegX: number;
    pegY: number;
  }>;
  shelfYs: number[];
}

interface ShelterRoomLayout {
  shelter: Shelter;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
  lanternX: number;
  lanternY: number;
}

const EXPIRE_FADE_MS = 1650;
const RACE_DISPLAY_MS = 3200;

function getShelterNeed(shelter: Shelter) {
  const thresholds = shelter.thresholds || {};
  const stock = shelter.stock || {};
  let maxItemRatio = 0;
  let totalStock = 0;
  let totalThreshold = 0;
  let totalDeficit = 0;
  let urgent = false;

  for (const [k, rawThr] of Object.entries(thresholds)) {
    const thr = Number(rawThr) || 0;
    const stk = Number(stock[k] ?? 0);
    totalStock += stk;
    totalThreshold += thr;
    if (thr > 0 && stk < thr) {
      urgent = true;
      const deficit = thr - stk;
      totalDeficit += deficit;
      maxItemRatio = Math.max(maxItemRatio, deficit / thr);
    }
  }

  const overallRatio = totalThreshold > 0 ? totalDeficit / totalThreshold : 0;
  const ratio = urgent ? Math.min(1, Math.max(overallRatio, maxItemRatio * 0.85)) : 0;
  return { urgent, ratio, totalStock, totalThreshold, totalDeficit };
}

const ACTIVE_CLAIM_STATUSES = new Set(['pending', 'reserved', 'assigned', 'picked_up', 'in_transit']);

function formatStageLabel(status: Claim['status'], isExpired?: boolean): string {
  if (isExpired) return 'Expired';
  switch (status) {
    case 'pending':
    case 'reserved':
      return 'Pending';
    case 'assigned':
      return 'Assigned';
    case 'picked_up':
      return 'Picked Up';
    case 'in_transit':
      return 'In Transit';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
  }
}

function formatTimeShort(tsMs?: number): string {
  if (!tsMs) return '';
  const d = new Date(tsMs);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getNextStageAction(
  status: Claim['status']
): { action: 'assign' | 'pick_up' | 'in_transit' | 'deliver'; label: string } | null {
  switch (status) {
    case 'pending':
    case 'reserved':
      return { action: 'assign', label: 'Assign' };
    case 'assigned':
      return { action: 'pick_up', label: 'Mark Picked Up' };
    case 'picked_up':
      return { action: 'in_transit', label: 'Start Transit' };
    case 'in_transit':
      return { action: 'deliver', label: 'Mark Delivered' };
    default:
      return null;
  }
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

export function ShelterFloorPlan({
  snapshot,
  nowMs,
  onRefresh,
  onOpenLogbook,
  onTransitionClaim,
  onAdjustShelterStock,
  onWhisper,
}: ShelterFloorPlanProps) {
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [selectedShelterId, setSelectedShelterId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [volA, setVolA] = useState<string>('');
  const [volB, setVolB] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [raceMoment, setRaceMoment] = useState<RaceMoment | null>(null);
  const [fadingClaims, setFadingClaims] = useState<Map<string, FadingClaim>>(() => new Map());
  const [lastClaimPayload, setLastClaimPayload] = useState<{
    batch_id: string;
    shelter_id: string;
    volunteer_id: string;
    quantity: number;
    idempotency_key: string;
  } | null>(null);
  const [popover, setPopover] = useState<PopoverState>(null);

  const prevReservedRef = useRef<Map<string, Claim>>(new Map());

  const batches = snapshot.batches;
  const centres = snapshot.centres;
  const shelters = snapshot.shelters;
  const volunteers = snapshot.volunteers.filter((v) => v.active);

  const catMap = useMemo(() => new Map(snapshot.categories.map((c) => [c.id, c])), [snapshot.categories]);
  const sizeMap = useMemo(() => new Map(snapshot.sizes.map((s) => [s.id, s])), [snapshot.sizes]);
  const volMap = useMemo(() => new Map(snapshot.volunteers.map((v) => [v.id, v])), [snapshot.volunteers]);
  const batchMap = useMemo(() => new Map(snapshot.batches.map((b) => [b.id, b])), [snapshot.batches]);

  // Default selections when data loads
  useEffect(() => {
    if ((!selectedBatchId || !batchMap.has(selectedBatchId)) && batches.length > 0) {
      const avail = batches.find((b) => b.available_qty > 0) || batches[0];
      setSelectedBatchId(avail.id);
      setQuantity(Math.max(1, avail.available_qty));
    }
  }, [batches, selectedBatchId, batchMap]);

  useEffect(() => {
    if ((!selectedShelterId || !shelters.some((s) => s.id === selectedShelterId)) && shelters.length > 0) {
      setSelectedShelterId(shelters[0].id);
    }
  }, [shelters, selectedShelterId]);

  useEffect(() => {
    if ((!volA || !volunteers.some((v) => v.id === volA)) && volunteers.length > 0) {
      setVolA(volunteers[0].id);
    }
    if ((!volB || !volunteers.some((v) => v.id === volB)) && volunteers.length > 1) {
      setVolB(volunteers[1].id);
    } else if (!volB && volunteers.length === 1) {
      setVolB(volunteers[0].id);
    }
  }, [volunteers, volA, volB]);

  // Deterministic local snow flakes per shelter room (only rendered when urgent)
  const roomSnowflakes = useMemo(() => {
    return Array.from({ length: 18 }, (_, i) => {
      const sA = ((i * 53 + 17) % 100) / 100;
      const sB = ((i * 37 + 11) % 100) / 100;
      return {
        id: i,
        xPct: 0.04 + sA * 0.92,
        r: 1.4 + sB * 1.8,
        dur: 6.5 + sA * 5.5,
        delay: -(sB * 9),
      };
    });
  }, []);

  // Active claims indexed by batch_id so held crates turn pine green and show holder info
  const activeClaimsByBatch = useMemo(() => {
    const map = new Map<string, Claim[]>();
    for (const c of snapshot.claims) {
      if (ACTIVE_CLAIM_STATUSES.has(c.status)) {
        const list = map.get(c.batch_id) || [];
        list.push(c);
        map.set(c.batch_id, list);
      }
    }
    return map;
  }, [snapshot.claims]);

  // Recent claim log for visible timestamped feed
  const recentClaims = useMemo(() => snapshot.claims.slice(0, 6), [snapshot.claims]);

  const supplyUnitLabel = (categoryId: string, qty: number): string => {
    const cat = catMap.get(categoryId);
    if (!cat) return 'items';
    if (cat.unit && cat.unit.trim()) return cat.unit.trim().toLowerCase();
    const base = cat.name.trim().toLowerCase();
    if (qty === 1 || base.endsWith('s')) return base;
    return `${base}s`;
  };

  // Track expired claims so they smoothly fade out and then get removed from the slot
  useEffect(() => {
    const now = Date.now();
    const newlyExpired: Claim[] = [];
    const currentReserved = new Map<string, Claim>();

    for (const c of snapshot.claims) {
      if (c.status === 'pending' || c.status === 'reserved') {
        if (c.expires_at_ms <= now) {
          newlyExpired.push(c);
        } else {
          currentReserved.set(c.id, c);
        }
      } else if (c.status === 'cancelled' && c.is_expired) {
        const wasReserved = prevReservedRef.current.has(c.id);
        const justExpired = c.cancelled_at_ms !== undefined && now - c.cancelled_at_ms < EXPIRE_FADE_MS;
        if (wasReserved || justExpired) {
          newlyExpired.push(c);
        }
      }
    }

    prevReservedRef.current = currentReserved;

    if (newlyExpired.length > 0) {
      setFadingClaims((prev) => {
        const next = new Map(prev);
        let changed = false;
        for (const c of newlyExpired) {
          if (!next.has(c.id)) {
            next.set(c.id, { claim: c, startedAtMs: now });
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [snapshot.claims, nowMs]);

  // Remove expired tags once fade animation finishes
  useEffect(() => {
    if (fadingClaims.size === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setFadingClaims((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [id, item] of next.entries()) {
          if (now - item.startedAtMs >= EXPIRE_FADE_MS) {
            next.delete(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [fadingClaims.size]);

  // Auto-settle race moment into normal held tag after animation completes
  useEffect(() => {
    if (!raceMoment) return;
    const timer = window.setTimeout(() => {
      setRaceMoment(null);
    }, RACE_DISPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [raceMoment]);

  // Layout left storerooms (donation centres) & square slots on shelves
  const storerooms = useMemo<StoreroomLayout[]>(() => {
    if (centres.length === 0) return [];
    const topY = 114;
    const bottomY = 670;
    const gap = 16;
    const roomX = 48;
    const roomW = 452;
    const totalAvailH = bottomY - topY - gap * Math.max(0, centres.length - 1);

    const batchesByCentre = new Map<string, StockBatch[]>();
    for (const b of batches) {
      const arr = batchesByCentre.get(b.centre_id) || [];
      arr.push(b);
      batchesByCentre.set(b.centre_id, arr);
    }

    const rowCounts = centres.map((c) => {
      const count = (batchesByCentre.get(c.id) || []).length;
      return Math.max(1, Math.ceil(count / 3));
    });
    const totalRows = rowCounts.reduce((acc, r) => acc + r, 0);

    let cursorY = topY;
    return centres.map((centre, idx) => {
      const rows = rowCounts[idx];
      const proportionalH = (totalAvailH * rows) / Math.max(1, totalRows);
      const h = Math.max(142, proportionalH);
      const y = cursorY;
      cursorY += h + gap;

      const centreBatches = batchesByCentre.get(centre.id) || [];
      const headerH = 44;
      const bodyH = Math.max(82, h - headerH - 14);
      const rowH = bodyH / rows;
      const slotSize = Math.max(40, Math.min(56, rowH - 36));
      const cols = Math.min(3, Math.max(1, centreBatches.length));
      const colSpan = roomW - 64;
      const colStep = cols === 1 ? 0 : Math.min(134, colSpan / cols);

      const shelfYs: number[] = [];
      for (let r = 0; r < rows; r++) {
        const shelfBaseY = y + headerH + r * rowH + slotSize + 4;
        shelfYs.push(shelfBaseY);
      }

      const slots = centreBatches.map((batch, bIdx) => {
        const r = Math.floor(bIdx / 3);
        const c = bIdx % 3;
        const slotX = roomX + 30 + c * (colStep || 134);
        const shelfY = shelfYs[r] ?? y + headerH + slotSize + 4;
        const slotY = shelfY - slotSize;
        return {
          batch,
          x: slotX,
          y: slotY,
          shelfY,
          pegX: slotX + slotSize + 3,
          pegY: slotY + slotSize * 0.5,
        };
      });

      return {
        centreId: centre.id,
        x: roomX,
        y,
        w: roomW,
        h,
        doorY: y + h * 0.5,
        slotSize,
        slots,
        shelfYs,
      };
    });
  }, [centres, batches]);

  const slotCoordMap = useMemo(() => {
    const map = new Map<string, StoreroomLayout['slots'][number]>();
    for (const room of storerooms) {
      for (const slot of room.slots) {
        map.set(slot.batch.id, slot);
      }
    }
    return map;
  }, [storerooms]);

  // Layout right shelter rooms
  const shelterRooms = useMemo<ShelterRoomLayout[]>(() => {
    if (shelters.length === 0) return [];
    const topY = 114;
    const bottomY = 670;
    const gap = 16;
    const roomX = 936;
    const roomW = 456;
    const totalAvailH = bottomY - topY - gap * Math.max(0, shelters.length - 1);
    const eachH = totalAvailH / shelters.length;

    return shelters.map((shelter, idx) => {
      const y = topY + idx * (eachH + gap);
      return {
        shelter,
        x: roomX,
        y,
        w: roomW,
        h: eachH,
        doorX: roomX,
        doorY: y + eachH * 0.5,
        lanternX: roomX + roomW - 66,
        lanternY: y + Math.min(eachH * 0.48, 96),
      };
    });
  }, [shelters]);

  const shelterRoomMap = useMemo(() => {
    const map = new Map<string, ShelterRoomLayout>();
    for (const r of shelterRooms) {
      map.set(r.shelter.id, r);
    }
    return map;
  }, [shelterRooms]);

  const selectSlot = (b: StockBatch) => {
    setSelectedBatchId(b.id);
    if (b.available_qty > 0) setQuantity(b.available_qty);
    setPopover(null);
  };

  const handleRace = async () => {
    if (!selectedBatchId || !selectedShelterId || !volA || !volB) return;
    setBusy(true);
    setPopover(null);
    const keyA = generateIdempotencyKey('race-a');
    const keyB = generateIdempotencyKey('race-b');
    const reqQty = Number(quantity);

    const attempt = async (volunteerId: string, key: string): Promise<RaceResultTag> => {
      const volunteerName = volMap.get(volunteerId)?.name || 'Volunteer';
      try {
        const res = await api.createClaim({
          batch_id: selectedBatchId,
          shelter_id: selectedShelterId,
          volunteer_id: volunteerId,
          quantity: reqQty,
          idempotency_key: key,
        });
        return {
          volunteerId,
          volunteerName,
          won: true,
          claimId: res.claim.id,
          quantity: reqQty,
          note: 'Held',
        };
      } catch (err) {
        const apiErr = err as ApiError;
        const msg = (apiErr.detail || '').toLowerCase();
        const alreadyHeld =
          apiErr.status === 409 ||
          msg.includes('already moored') ||
          msg.includes('already held') ||
          msg.includes('insufficient');
        const rem =
          apiErr.remaining_qty !== undefined
            ? apiErr.remaining_qty
            : batchMap.get(selectedBatchId)?.available_qty ?? 0;
        return {
          volunteerId,
          volunteerName,
          won: false,
          quantity: reqQty,
          note: alreadyHeld ? `Already held · ${rem} left` : apiErr.detail || `Already held · ${rem} left`,
        };
      }
    };

    try {
      const [r1, r2] = await Promise.all([attempt(volA, keyA), attempt(volB, keyB)]);
      // Put winner first so it sits cleanly at the upper peg slot while loser slides off below
      const ordered = [r1, r2].sort((a, b) => Number(b.won) - Number(a.won));
      setRaceMoment({
        batchId: selectedBatchId,
        tags: ordered,
        createdAtMs: Date.now(),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSingleClaim = async () => {
    if (!selectedBatchId || !selectedShelterId || !volA) return;
    setBusy(true);
    setRaceMoment(null);
    const payload = {
      batch_id: selectedBatchId,
      shelter_id: selectedShelterId,
      volunteer_id: volA,
      quantity: Number(quantity),
      idempotency_key: generateIdempotencyKey('tag'),
    };
    try {
      await api.createClaim(payload);
      setLastClaimPayload(payload);
      onWhisper('Paper tag attached to slot');
      await onRefresh();
    } catch (err) {
      const apiErr = err as ApiError;
      const msg = (apiErr.detail || '').toLowerCase();
      const rem =
        apiErr.remaining_qty !== undefined
          ? apiErr.remaining_qty
          : batchMap.get(selectedBatchId)?.available_qty ?? 0;
      onWhisper(
        apiErr.status === 409 || msg.includes('already moored') || msg.includes('already held')
          ? `Already held · ${rem} remaining`
          : apiErr.detail
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRetryIdempotent = async () => {
    if (!lastClaimPayload) return;
    setBusy(true);
    try {
      const res = await api.createClaim(lastClaimPayload);
      onWhisper(res.idempotent_replay ? 'Same key — tag already held, no duplicate' : 'Paper tag attached');
      await onRefresh();
    } catch (err) {
      const apiErr = err as ApiError;
      onWhisper(apiErr.detail);
    } finally {
      setBusy(false);
    }
  };

  // Visible tags: active claims (reserved / in_transit) + claims currently fading out on expiry
  const suppressedRaceClaimIds = useMemo(() => {
    const ids = new Set<string>();
    if (raceMoment) {
      for (const t of raceMoment.tags) {
        if (t.won && t.claimId) ids.add(t.claimId);
      }
    }
    return ids;
  }, [raceMoment]);

  const visibleTags = useMemo(() => {
    const list: Array<{ claim: Claim; expiring: boolean }> = [];
    const seen = new Set<string>();

    for (const c of snapshot.claims) {
      if (suppressedRaceClaimIds.has(c.id)) continue;
      if (ACTIVE_CLAIM_STATUSES.has(c.status)) {
        const isFading =
          fadingClaims.has(c.id) ||
          ((c.status === 'pending' || c.status === 'reserved') && c.expires_at_ms <= nowMs);
        list.push({ claim: c, expiring: isFading });
        seen.add(c.id);
      }
    }

    for (const [id, entry] of fadingClaims.entries()) {
      if (!seen.has(id) && !suppressedRaceClaimIds.has(id)) {
        list.push({ claim: entry.claim, expiring: true });
      }
    }

    return list;
  }, [snapshot.claims, fadingClaims, nowMs, suppressedRaceClaimIds]);

  // Compute paper tag positions in central corridor without vertical pileups
  const tagPlacements = useMemo(() => {
    const usedRects: Array<{ x: number; y: number }> = [];
    const bySlotCount = new Map<string, number>();

    return visibleTags.map(({ claim, expiring }) => {
      const slot = slotCoordMap.get(claim.batch_id);
      if (!slot) return null;

      const idxOnSlot = bySlotCount.get(claim.batch_id) || 0;
      bySlotCount.set(claim.batch_id, idxOnSlot + 1);

      const col = idxOnSlot % 2;
      let tagX = 532 + col * 168;
      let tagY = Math.max(88, Math.min(686, slot.pegY + Math.floor(idxOnSlot / 2) * 44 - 14));

      // Nudge vertically if overlapping an existing tag in the same corridor column
      let tries = 0;
      while (
        tries < 8 &&
        usedRects.some((r) => Math.abs(r.x - tagX) < 140 && Math.abs(r.y - tagY) < 42)
      ) {
        tagY = tagY + 42 > 686 ? Math.max(88, tagY - 42) : tagY + 42;
        tries++;
      }

      usedRects.push({ x: tagX, y: tagY });
      return { claim, expiring, slot, tagX, tagY };
    });
  }, [visibleTags, slotCoordMap]);

  const canAct =
    Boolean(selectedBatchId && selectedShelterId && volA && quantity > 0) &&
    Boolean(snapshot.settings.reservation_expiry_seconds);

  const isEmpty = centres.length === 0 && shelters.length === 0 && batches.length === 0;

  return (
    <div className="floorplan-viewport" onClick={() => setPopover(null)}>
      {/* Subtle linen paper weave */}
      <svg className="linen-grain" width="100%" height="100%" aria-hidden="true">
        <filter id="linen-noise">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#linen-noise)" opacity="0.2" />
      </svg>

      {/* Top corners: Header tagline, 3-step guide, legend & Logbook trigger */}
      <div className="plan-corner-tl">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h1>Moor</h1>
          <span className="plan-tagline">Blankets and jackets, claimed once. Never double-booked.</span>
        </div>
        <div className="plan-sub-strip">
          <span className="plan-steps">
            <strong>1.</strong> Crate offers stock &nbsp;→&nbsp; <strong>2.</strong> Volunteer claims it &nbsp;→&nbsp;{' '}
            <strong>3.</strong> Delivery moves it to the shelter
          </span>
          <span className="plan-legend" aria-label="Color legend">
            <span>
              <i className="legend-dot legend-green" /> Held
            </span>
            <span>
              <i className="legend-dot legend-amber" /> Needs stock
            </span>
            <span>
              <i className="legend-dot legend-faded" /> Expired
            </span>
          </span>
        </div>
      </div>

      <div className="plan-corner-tr" onClick={(e) => e.stopPropagation()}>
        {!snapshot.settings.reservation_expiry_seconds && (
          <button
            type="button"
            className="ink-btn ink-btn-amber"
            onClick={() => onOpenLogbook('settings')}
          >
            Set hold window
          </button>
        )}
        <button type="button" className="ink-btn ink-btn-quiet" onClick={() => onOpenLogbook('reports')}>
          Reports
        </button>
        <button type="button" className="ink-btn ink-btn-quiet" onClick={() => onRefresh()}>
          Refresh
        </button>
        <button type="button" className="ink-btn" onClick={() => onOpenLogbook()}>
          Logbook
        </button>
      </div>

      {/* Main Architectural Shelter Floor Plan SVG */}
      <svg
        viewBox="0 0 1440 820"
        preserveAspectRatio="xMidYMid meet"
        style={{ width: '100%', height: '100%', display: 'block', position: 'relative', zIndex: 4 }}
        aria-label="Shelter Floor Plan"
      >
        <defs>
          <radialGradient id="lantern-amber-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e49a2e" stopOpacity="0.72" />
            <stop offset="45%" stopColor="#d4821a" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#d4821a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="lantern-amber-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffcf75" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#d4821a" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Quiet architectural zone labels */}
        <text
          x="52"
          y="102"
          className="sans"
          fontSize="10.5"
          fontWeight="600"
          letterSpacing="1.6"
          fill="#57524a"
          opacity="0.78"
        >
          DONATION CENTRES · STOREROOMS
        </text>
        <text
          x="718"
          y="102"
          textAnchor="middle"
          className="sans"
          fontSize="10.5"
          fontWeight="600"
          letterSpacing="1.6"
          fill="#8c857a"
          opacity="0.75"
        >
          CENTRAL CORRIDOR · CLAIM TAGS
        </text>
        <text
          x="940"
          y="102"
          className="sans"
          fontSize="10.5"
          fontWeight="600"
          letterSpacing="1.6"
          fill="#57524a"
          opacity="0.78"
        >
          SHELTERS · ROOMS
        </text>

        {/* Subtle corridor boundary lines */}
        <line x1="518" y1="114" x2="518" y2="670" stroke="#262420" strokeOpacity="0.09" strokeDasharray="4 6" />
        <line x1="918" y1="114" x2="918" y2="670" stroke="#262420" strokeOpacity="0.09" strokeDasharray="4 6" />

        {/* Empty floor plan invitation */}
        {isEmpty && (
          <g transform="translate(720, 390)" textAnchor="middle">
            <text y="-10" className="serif" fontSize="30" fontWeight="500" fill="#262420">
              Floor plan is empty
            </text>
            <text
              y="22"
              className="sans"
              fontSize="15"
              fill="#2a5c43"
              style={{ cursor: 'pointer', textDecoration: 'underline' }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenLogbook();
              }}
            >
              Open Logbook to add storerooms, shelf stock, and shelter rooms
            </text>
          </g>
        )}

        {/* LEFT ZONE: DONATION CENTRES AS STOREROOMS WITH SHELVES & SQUARE SLOTS */}
        {storerooms.map((room) => {
          const centre = centres.find((c) => c.id === room.centreId);
          if (!centre) return null;
          const doorHalf = 19;
          const doorTop = room.doorY - doorHalf;
          const doorBottom = room.doorY + doorHalf;

          return (
            <g key={room.centreId}>
              {/* Room floor */}
              <rect
                x={room.x}
                y={room.y}
                width={room.w}
                height={room.h}
                fill="rgba(251, 248, 241, 0.78)"
              />

              {/* Architectural outer wall with doorway opening on right wall */}
              <path
                d={`M ${room.x + room.w} ${doorTop} L ${room.x + room.w} ${room.y} L ${room.x} ${room.y} L ${room.x} ${room.y + room.h} L ${room.x + room.w} ${room.y + room.h} L ${room.x + room.w} ${doorBottom}`}
                fill="none"
                stroke="#262420"
                strokeWidth="2.4"
                strokeLinejoin="miter"
              />
              {/* Inner wall architectural line */}
              <path
                d={`M ${room.x + room.w - 4} ${doorTop} L ${room.x + room.w - 4} ${room.y + 4} L ${room.x + 4} ${room.y + 4} L ${room.x + 4} ${room.y + room.h - 4} L ${room.x + room.w - 4} ${room.y + room.h - 4} L ${room.x + room.w - 4} ${doorBottom}`}
                fill="none"
                stroke="#262420"
                strokeWidth="0.7"
                strokeOpacity="0.45"
              />

              {/* Architectural door leaf & swing arc opening into corridor */}
              <line
                x1={room.x + room.w}
                y1={doorTop}
                x2={room.x + room.w + 30}
                y2={doorTop}
                stroke="#262420"
                strokeWidth="1.4"
              />
              <path
                d={`M ${room.x + room.w + 30} ${doorTop} A 30 30 0 0 1 ${room.x + room.w} ${doorTop + 30}`}
                fill="none"
                stroke="#8c857a"
                strokeWidth="1"
                strokeDasharray="3 3"
              />

              {/* Room header */}
              <text x={room.x + 18} y={room.y + 27} className="serif" fontSize="19" fontWeight="600" fill="#262420">
                {centre.name}
              </text>
              {(centre.pier_code || centre.location) && (
                <text
                  x={room.x + room.w - 16}
                  y={room.y + 26}
                  textAnchor="end"
                  className="sans"
                  fontSize="11"
                  fill="#57524a"
                >
                  {[centre.pier_code, centre.location].filter(Boolean).join(' · ')}
                </text>
              )}

              {/* Shelf rails */}
              {room.shelfYs.map((sy, sIdx) => (
                <g key={sIdx}>
                  <line
                    x1={room.x + 20}
                    y1={sy}
                    x2={room.x + room.w - 22}
                    y2={sy}
                    stroke="#262420"
                    strokeWidth="2"
                  />
                  <line
                    x1={room.x + 20}
                    y1={sy + 3}
                    x2={room.x + room.w - 22}
                    y2={sy + 3}
                    stroke="#dfd6c3"
                    strokeWidth="2.5"
                  />
                </g>
              ))}

              {/* Empty storeroom hint */}
              {room.slots.length === 0 && (
                <text
                  x={room.x + room.w / 2}
                  y={room.y + room.h / 2 + 4}
                  textAnchor="middle"
                  className="sans"
                  fontSize="12"
                  fill="#8c857a"
                >
                  No shelf stock yet — add stock in Logbook
                </text>
              )}

              {/* Square slots on shelves */}
              {room.slots.map((slot) => {
                const { batch } = slot;
                const isSelected = batch.id === selectedBatchId;
                const isEmptySlot = batch.available_qty === 0;
                const activeClaims = activeClaimsByBatch.get(batch.id) || [];
                const isHeld = activeClaims.length > 0;
                const primaryClaim = activeClaims[0];
                const holderName = primaryClaim ? volMap.get(primaryClaim.volunteer_id)?.name || 'Volunteer' : '';
                const heldLabel = primaryClaim
                  ? `Held by ${truncateText(holderName, 10)} · ${primaryClaim.quantity} ${supplyUnitLabel(primaryClaim.category_id, primaryClaim.quantity)}`
                  : '';
                const catName = catMap.get(batch.category_id)?.name || 'Supplies';
                const sizeName = sizeMap.get(batch.size_id)?.name || '';
                const s = room.slotSize;

                return (
                  <g
                    key={batch.id}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectSlot(batch);
                    }}
                  >
                    {/* Square crate box (turns pine green when held) */}
                    <rect
                      x={slot.x}
                      y={slot.y}
                      width={s}
                      height={s}
                      rx="2"
                      fill={isHeld ? '#dcebe2' : isSelected ? '#ebf3ee' : isEmptySlot ? '#ede5d4' : '#fbf8f1'}
                      stroke={isHeld || isSelected ? '#2a5c43' : '#262420'}
                      strokeWidth={isHeld || isSelected ? 2.4 : 1.5}
                      strokeDasharray={isEmptySlot && !isSelected && !isHeld ? '3 3' : undefined}
                    />

                    {/* Slot tag peg on right edge */}
                    <circle
                      cx={slot.pegX}
                      cy={slot.pegY}
                      r="3"
                      fill={isHeld || isSelected ? '#2a5c43' : '#262420'}
                    />

                    {/* Count inside square slot (tabular sans) */}
                    <text
                      x={slot.x + s / 2}
                      y={slot.y + (batch.available_qty !== batch.total_qty ? s * 0.48 : s * 0.57)}
                      textAnchor="middle"
                      className="tabular"
                      fontSize={s >= 50 ? '19' : '16'}
                      fontWeight="600"
                      fill={isHeld ? '#2a5c43' : isEmptySlot ? '#8c857a' : isSelected ? '#2a5c43' : '#262420'}
                    >
                      {batch.available_qty}
                    </text>

                    {batch.available_qty !== batch.total_qty && (
                      <text
                        x={slot.x + s / 2}
                        y={slot.y + s * 0.77}
                        textAnchor="middle"
                        className="tabular"
                        fontSize="10"
                        fill={isHeld ? '#2a5c43' : '#57524a'}
                      >
                        of {batch.total_qty}
                      </text>
                    )}

                    {/* Slot label below shelf */}
                    <text
                      x={slot.x}
                      y={slot.shelfY + 16}
                      className="sans"
                      fontSize="11"
                      fontWeight="600"
                      fill={isHeld ? '#2a5c43' : '#262420'}
                    >
                      {truncateText(batch.boat_name, 16)}
                    </text>
                    <text
                      x={slot.x}
                      y={slot.shelfY + 29}
                      className="sans"
                      fontSize="9.8"
                      fontWeight={isHeld ? '600' : '400'}
                      fill={isHeld ? '#2a5c43' : '#57524a'}
                    >
                      {isHeld ? truncateText(heldLabel, 26) : truncateText(`${catName}${sizeName ? ` · ${sizeName}` : ''}`, 20)}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* RIGHT ZONE: SHELTERS AS ROOMS WITH GLOWING LANTERNS */}
        {shelterRooms.map((room) => {
          const { shelter } = room;
          const { urgent, ratio, totalStock, totalThreshold } = getShelterNeed(shelter);
          const isSelected = shelter.id === selectedShelterId;
          const doorHalf = 20;
          const doorTop = room.doorY - doorHalf;
          const doorBottom = room.doorY + doorHalf;

          // Lantern glow scales visibly with shelter need (0..1)
          const haloRadius = urgent ? 38 + ratio * 84 : 0;
          const coreRadius = urgent ? 16 + ratio * 30 : 0;
          const haloOpacity = urgent ? 0.32 + ratio * 0.58 : 0;
          const flameScale = urgent ? 0.65 + ratio * 0.75 : 0;

          const thresholdEntries = Object.entries(shelter.thresholds || {});

          return (
            <g
              key={shelter.id}
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedShelterId(shelter.id);
                setPopover({
                  kind: 'shelter',
                  shelter,
                  x: Math.min(window.innerWidth - 250, Math.max(20, ((room.x + 140) / 1440) * window.innerWidth)),
                  y: Math.max(76, Math.min(window.innerHeight - 230, (room.y / 820) * window.innerHeight + 24)),
                });
              }}
            >
              {/* Room floor with warm amber wash when urgent */}
              <rect
                x={room.x}
                y={room.y}
                width={room.w}
                height={room.h}
                fill={urgent ? `rgba(248, 232, 205, ${0.42 + ratio * 0.34})` : 'rgba(251, 248, 241, 0.8)'}
              />

              {/* Local snowfall ONLY in shelter rooms that still need stock */}
              {urgent && (
                <g pointerEvents="none">
                  <clipPath id={`snow-clip-${shelter.id}`}>
                    <rect x={room.x + 5} y={room.y + 5} width={room.w - 10} height={room.h - 10} />
                  </clipPath>
                  <g clipPath={`url(#snow-clip-${shelter.id})`}>
                    {roomSnowflakes.map((f) => {
                      const cx = room.x + 8 + f.xPct * (room.w - 16);
                      return (
                        <circle
                          key={f.id}
                          cx={cx}
                          cy={room.y - 6}
                          r={f.r}
                          fill="#ffffff"
                          opacity={0.78}
                          className="room-snowflake"
                          style={
                            {
                              animationDuration: `${f.dur}s`,
                              animationDelay: `${f.delay}s`,
                              '--fall-dist': `${room.h + 24}px`,
                            } as React.CSSProperties
                          }
                        />
                      );
                    })}
                  </g>
                </g>
              )}

              {/* Architectural outer wall with doorway on left facing corridor */}
              <path
                d={`M ${room.x} ${doorTop} L ${room.x} ${room.y} L ${room.x + room.w} ${room.y} L ${room.x + room.w} ${room.y + room.h} L ${room.x} ${room.y + room.h} L ${room.x} ${doorBottom}`}
                fill="none"
                stroke={isSelected ? '#2a5c43' : '#262420'}
                strokeWidth={isSelected ? 2.6 : 2.4}
              />
              {/* Inner wall architectural line */}
              <path
                d={`M ${room.x + 4} ${doorTop} L ${room.x + 4} ${room.y + 4} L ${room.x + room.w - 4} ${room.y + 4} L ${room.x + room.w - 4} ${room.y + room.h - 4} L ${room.x + 4} ${room.y + room.h - 4} L ${room.x + 4} ${doorBottom}`}
                fill="none"
                stroke={isSelected ? '#2a5c43' : '#262420'}
                strokeWidth="0.7"
                strokeOpacity="0.45"
              />

              {/* Door leaf & swing arc into shelter room */}
              <line x1={room.x} y1={doorTop} x2={room.x + 30} y2={doorTop} stroke="#262420" strokeWidth="1.4" />
              <path
                d={`M ${room.x + 30} ${doorTop} A 30 30 0 0 1 ${room.x} ${doorTop + 30}`}
                fill="none"
                stroke="#8c857a"
                strokeWidth="1"
                strokeDasharray="3 3"
              />

              {/* Shelter room serif title & quiet subtitle */}
              <text x={room.x + 20} y={room.y + 28} className="serif" fontSize="19" fontWeight="600" fill="#262420">
                {shelter.name}
              </text>
              <text x={room.x + 20} y={room.y + 44} className="sans" fontSize="11" fill="#57524a">
                {[
                  shelter.berth_code || shelter.location,
                  shelter.capacity ? `Cap. ${shelter.capacity}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Click room to adjust stock'}
              </text>

              {/* Shelter need rows inside room */}
              {thresholdEntries.length === 0 ? (
                <text x={room.x + 20} y={room.y + 74} className="sans" fontSize="11.5" fill="#8c857a">
                  No thresholds set — configure in Logbook
                </text>
              ) : (
                thresholdEntries.slice(0, 4).map(([key, rawThr], idx) => {
                  const [cId, sId] = key.split('::');
                  const thr = Number(rawThr) || 0;
                  const stk = Number(shelter.stock?.[key] ?? 0);
                  const rowUrgent = thr > 0 && stk < thr;
                  const ry = room.y + 68 + idx * 24;
                  const barW = 110;
                  const fillW = thr > 0 ? Math.min(barW, (stk / thr) * barW) : barW;

                  return (
                    <g key={key}>
                      <text x={room.x + 20} y={ry} className="sans" fontSize="11.5" fontWeight="500" fill="#262420">
                        {truncateText(`${catMap.get(cId)?.name || 'Supply'} · ${sizeMap.get(sId)?.name || ''}`, 24)}
                      </text>
                      {/* Clean miniature stock bar (charcoal/pine when met, amber when short) */}
                      <rect
                        x={room.x + 178}
                        y={ry - 9}
                        width={barW}
                        height={8}
                        rx="1"
                        fill="#ede5d4"
                        stroke="#262420"
                        strokeOpacity="0.28"
                        strokeWidth="0.8"
                      />
                      <rect
                        x={room.x + 178}
                        y={ry - 9}
                        width={fillW}
                        height={8}
                        rx="1"
                        fill={rowUrgent ? '#d4821a' : '#2a5c43'}
                      />
                      <text
                        x={room.x + 296}
                        y={ry}
                        className="tabular"
                        fontSize="11.5"
                        fontWeight="600"
                        fill={rowUrgent ? '#9e5908' : '#2a5c43'}
                      >
                        {stk}/{thr}
                      </text>
                    </g>
                  );
                })
              )}

              {/* LANTERN whose glow grows as need increases */}
              <g transform={`translate(${room.lanternX}, ${room.lanternY})`}>
                {urgent && (
                  <g className="lantern-halo" opacity={haloOpacity}>
                    <circle cx="0" cy="-2" r={haloRadius} fill="url(#lantern-amber-halo)" />
                    <circle cx="0" cy="-2" r={coreRadius} fill="url(#lantern-amber-core)" />
                    {/* Radiating light strokes grow with ratio */}
                    <g stroke="#d4821a" strokeWidth="1.3" strokeOpacity={0.4 + ratio * 0.45}>
                      <line x1="0" y1={-28} x2="0" y2={-34 - ratio * 14} />
                      <line x1="22" y1={-20} x2={28 + ratio * 10} y2={-26 - ratio * 10} />
                      <line x1="-22" y1={-20} x2={-28 - ratio * 10} y2={-26 - ratio * 10} />
                      <line x1="26" y1="0" x2={34 + ratio * 12} y2="0" />
                      <line x1="-26" y1="0" x2={-34 - ratio * 12} y2="0" />
                    </g>
                  </g>
                )}

                {/* Lantern ring & pitched cap */}
                <circle cx="0" cy="-28" r="3" fill="none" stroke="#262420" strokeWidth="1.5" />
                <path d="M -15 -16 L 0 -25 L 15 -16 Z" fill="#262420" />
                {/* Lantern glass chamber */}
                <polygon
                  points="-11,-16 11,-16 8,12 -8,12"
                  fill={urgent ? '#e89c31' : '#fbf8f1'}
                  fillOpacity={urgent ? 0.45 + ratio * 0.45 : 0.95}
                  stroke="#262420"
                  strokeWidth="1.7"
                />
                {/* Growing flame inside glass when urgent */}
                {urgent && (
                  <path
                    d={`M 0 ${8 - 18 * flameScale} Q ${5.5 * flameScale} ${8 - 7 * flameScale} 0 8 Q ${-5.5 * flameScale} ${8 - 7 * flameScale} 0 ${8 - 18 * flameScale} Z`}
                    fill="#9e5908"
                  />
                )}
                {/* Lantern base */}
                <line x1="-12" y1="12" x2="12" y2="12" stroke="#262420" strokeWidth="2.2" />
                <line x1="-9" y1="16" x2="9" y2="16" stroke="#262420" strokeWidth="1.5" />

                {/* Quiet tabular need summary beneath lantern */}
                {totalThreshold > 0 && (
                  <text
                    x="0"
                    y="34"
                    textAnchor="middle"
                    className="tabular"
                    fontSize="11"
                    fontWeight="600"
                    fill={urgent ? '#9e5908' : '#2a5c43'}
                  >
                    {urgent ? `${Math.round(ratio * 100)}% need` : `${totalStock}/${totalThreshold} stocked`}
                  </text>
                )}
              </g>
            </g>
          );
        })}

        {/* PAPER TAGS WITH STRINGS ATTACHED TO SLOTS */}
        {tagPlacements.map((item) => {
          if (!item) return null;
          const { claim, expiring, slot, tagX, tagY } = item;
          const volName = volMap.get(claim.volunteer_id)?.name || 'Volunteer';
          const isPending = claim.status === 'pending' || claim.status === 'reserved';
          const secsLeft = Math.max(0, Math.ceil((claim.expires_at_ms - nowMs) / 1000));
          const isUrgentTimer = !expiring && isPending && secsLeft <= 5;
          const targetShelter = shelterRoomMap.get(claim.shelter_id);

          const eyeletX = tagX + 10;
          const eyeletY = tagY + 17;
          const tagW = 148;
          const tagH = 34;

          // Curved twine string from slot peg to tag eyelet
          const ctrlX = (slot.pegX + eyeletX) * 0.5;
          const ctrlY = (slot.pegY + eyeletY) * 0.5 + (expiring ? 18 : 7);

          const tagShape = `M ${tagX + 10} ${tagY} L ${tagX + tagW} ${tagY} L ${tagX + tagW} ${tagY + tagH} L ${tagX + 10} ${tagY + tagH} L ${tagX} ${tagY + tagH - 10} L ${tagX} ${tagY + 10} Z`;

          return (
            <g
              key={claim.id}
              className={expiring ? 'tag-expiring' : 'tag-enter'}
              style={{ cursor: expiring ? 'default' : 'pointer' }}
              onClick={(e) => {
                if (expiring) return;
                e.stopPropagation();
                setPopover({
                  kind: 'claim',
                  claim,
                  x: Math.min(window.innerWidth - 230, Math.max(20, ((tagX + 60) / 1440) * window.innerWidth)),
                  y: Math.max(76, Math.min(window.innerHeight - 160, (tagY / 820) * window.innerHeight - 54)),
                });
              }}
            >
              {/* Route line into shelter room when confirmed / en route */}
              {!expiring && claim.status === 'in_transit' && targetShelter && (
                <path
                  d={`M ${tagX + tagW} ${eyeletY} Q ${(tagX + tagW + targetShelter.doorX) * 0.5} ${eyeletY - 10} ${targetShelter.doorX} ${targetShelter.doorY}`}
                  fill="none"
                  stroke="#2a5c43"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
              )}

              {/* String connecting slot peg to tag eyelet */}
              <path
                d={`M ${slot.pegX} ${slot.pegY} Q ${ctrlX} ${ctrlY} ${eyeletX} ${eyeletY}`}
                fill="none"
                stroke={expiring ? '#8c857a' : '#2a5c43'}
                strokeWidth="1.5"
                strokeDasharray={expiring ? '3 3' : undefined}
                pointerEvents="none"
              />

              {/* Paper tag */}
              <path
                d={tagShape}
                fill={expiring ? '#ede5d4' : claim.status === 'in_transit' ? '#dcebe2' : '#ebf3ee'}
                stroke={expiring ? '#8c857a' : '#2a5c43'}
                strokeWidth="1.5"
              />
              {/* Punched eyelet hole */}
              <circle
                cx={eyeletX}
                cy={eyeletY}
                r="3.2"
                fill="#f6f1e6"
                stroke={expiring ? '#8c857a' : '#2a5c43'}
                strokeWidth="1.3"
              />

              {/* Tag text */}
              <text
                x={tagX + 20}
                y={tagY + 14}
                className="sans"
                fontSize="11.5"
                fontWeight="600"
                fill={expiring ? '#57524a' : '#262420'}
              >
                {truncateText(volName, 14)} · {claim.quantity}
              </text>
              <text
                x={tagX + 20}
                y={tagY + 27}
                className="tabular"
                fontSize="10.2"
                fontWeight="500"
                fill={expiring ? '#57524a' : isUrgentTimer ? '#9e5908' : '#2a5c43'}
              >
                {expiring
                  ? 'Expired'
                  : isPending
                    ? `Pending · ${secsLeft}s`
                    : formatStageLabel(claim.status)}
              </text>
            </g>
          );
        })}

        {/* TWO-VOLUNTEER RACE: SINGLE VISIBLE MOMENT AT ONE SLOT */}
        {raceMoment && (() => {
          const slot = slotCoordMap.get(raceMoment.batchId);
          if (!slot) return null;
          const baseTagX = 536;
          const baseTagY = Math.max(92, Math.min(640, slot.pegY - 22));
          const tagW = 162;
          const tagH = 36;

          return (
            <g key={raceMoment.createdAtMs}>
              {raceMoment.tags.map((tag, idx) => {
                const ty = baseTagY + idx * 46;
                const eyeletX = baseTagX + 10;
                const eyeletY = ty + 18;
                const ctrlX = (slot.pegX + eyeletX) * 0.5;
                const ctrlY = (slot.pegY + eyeletY) * 0.5 + (tag.won ? 4 : 14);
                const shape = `M ${baseTagX + 10} ${ty} L ${baseTagX + tagW} ${ty} L ${baseTagX + tagW} ${ty + tagH} L ${baseTagX + 10} ${ty + tagH} L ${baseTagX} ${ty + tagH - 10} L ${baseTagX} ${ty + 10} Z`;

                return (
                  <g
                    key={`${tag.volunteerId}-${idx}`}
                    className={tag.won ? 'race-tag-winner' : 'race-tag-loser'}
                  >
                    {/* String trying to tie to the same slot peg */}
                    <path
                      d={`M ${slot.pegX} ${slot.pegY} Q ${ctrlX} ${ctrlY} ${eyeletX} ${eyeletY}`}
                      fill="none"
                      stroke={tag.won ? '#2a5c43' : '#57524a'}
                      strokeWidth={tag.won ? 1.8 : 1.3}
                      strokeDasharray={tag.won ? undefined : '4 4'}
                    />
                    <path
                      d={shape}
                      fill={tag.won ? '#dcebe2' : '#fbf8f1'}
                      stroke={tag.won ? '#2a5c43' : '#57524a'}
                      strokeWidth={tag.won ? 2 : 1.5}
                    />
                    <circle
                      cx={eyeletX}
                      cy={eyeletY}
                      r="3.2"
                      fill="#f6f1e6"
                      stroke={tag.won ? '#2a5c43' : '#57524a'}
                      strokeWidth="1.4"
                    />
                    <text
                      x={baseTagX + 20}
                      y={ty + 14.5}
                      className="sans"
                      fontSize="11.5"
                      fontWeight="600"
                      fill={tag.won ? '#2a5c43' : '#262420'}
                    >
                      {truncateText(tag.volunteerName, 14)} · {tag.quantity}
                    </text>
                    <text
                      x={baseTagX + 20}
                      y={ty + 28.5}
                      className="sans"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={tag.won ? '#2a5c43' : '#9e5908'}
                    >
                      {tag.won ? 'Held · stuck to crate' : tag.note}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}
      </svg>

      {/* Floating popover for clicked paper tag or shelter room */}
      {popover && (
        <div
          className="plan-popover"
          style={{ left: popover.x, top: popover.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {popover.kind === 'claim' ? (
            <>
              <div className="serif" style={{ fontSize: '1.08rem', fontWeight: 600 }}>
                {batchMap.get(popover.claim.batch_id)?.boat_name || 'Crate'} · {popover.claim.quantity}
              </div>
              <div className="sans" style={{ fontSize: '0.82rem', color: 'var(--ink-mid)' }}>
                {volMap.get(popover.claim.volunteer_id)?.name || 'Volunteer'} →{' '}
                {shelters.find((s) => s.id === popover.claim.shelter_id)?.name || 'Shelter'}
              </div>
              <div className="sans" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--pine)' }}>
                Stage: {formatStageLabel(popover.claim.status, popover.claim.is_expired)}
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(() => {
                  const next = getNextStageAction(popover.claim.status);
                  if (!next) return null;
                  return (
                    <button
                      type="button"
                      className="ink-btn ink-btn-pine"
                      onClick={async () => {
                        await onTransitionClaim(popover.claim.id, next.action);
                        setPopover(null);
                      }}
                    >
                      {next.label}
                    </button>
                  );
                })()}
                {ACTIVE_CLAIM_STATUSES.has(popover.claim.status) && (
                  <button
                    type="button"
                    className="ink-btn"
                    onClick={async () => {
                      await onTransitionClaim(popover.claim.id, 'cancel');
                      setPopover(null);
                    }}
                  >
                    Cancel claim
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="serif" style={{ fontSize: '1.1rem', fontWeight: 600 }}>
                {popover.shelter.name}
              </div>
              {Object.keys(popover.shelter.thresholds || {}).length === 0 ? (
                <div className="sans" style={{ fontSize: '0.84rem', color: 'var(--ink-mid)' }}>
                  No thresholds set yet
                </div>
              ) : (
                Object.entries(popover.shelter.thresholds).map(([key, thr]) => {
                  const [cId, sId] = key.split('::');
                  const stk = popover.shelter.stock?.[key] ?? 0;
                  return (
                    <div
                      key={key}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
                    >
                      <span className="tabular" style={{ fontSize: '0.84rem' }}>
                        {catMap.get(cId)?.name || 'Item'} {sizeMap.get(sId)?.name || ''}: {stk}/{thr}
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="ink-btn ink-btn-quiet"
                          disabled={stk <= 0}
                          onClick={async () => {
                            await onAdjustShelterStock(popover.shelter.id, cId, sId, -1);
                            setPopover(null);
                          }}
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          className="ink-btn ink-btn-quiet"
                          onClick={async () => {
                            await onAdjustShelterStock(popover.shelter.id, cId, sId, 1);
                            setPopover(null);
                          }}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      )}

      {/* Visible claim log with timestamps + totals bar */}
      <div className="plan-log-strip" onClick={(e) => e.stopPropagation()}>
        <div className="plan-log-header">
          <span className="plan-log-title">CLAIM LOG</span>
          {snapshot.report && (
            <span className="plan-totals tabular">
              Donated <strong>{snapshot.report.totals.donated}</strong> · Remaining{' '}
              <strong>{snapshot.report.totals.remaining}</strong> · Reserved{' '}
              <strong>{snapshot.report.totals.reserved}</strong> · Distributed{' '}
              <strong>{snapshot.report.totals.distributed}</strong>
            </span>
          )}
          <button type="button" className="ink-btn ink-btn-quiet" onClick={() => onOpenLogbook('claims')}>
            All ({snapshot.claims.length})
          </button>
        </div>
        <div className="plan-log-items">
          {recentClaims.length === 0 ? (
            <span className="plan-log-empty">No claims recorded yet</span>
          ) : (
            recentClaims.map((c) => {
              const label = formatStageLabel(c.status, c.is_expired);
              const ts = c.updated_at_ms || c.created_at_ms;
              const crateName = batchMap.get(c.batch_id)?.boat_name || 'Crate';
              const volName = volMap.get(c.volunteer_id)?.name || 'Volunteer';
              return (
                <span
                  key={c.id}
                  className={`plan-log-chip ${c.is_expired || c.status === 'cancelled' ? 'chip-faded' : ACTIVE_CLAIM_STATUSES.has(c.status) ? 'chip-green' : 'chip-done'}`}
                >
                  {truncateText(volName, 12)} · {c.quantity} ({truncateText(crateName, 10)}) · {label}{' '}
                  <em>{formatTimeShort(ts)}</em>
                </span>
              );
            })
          )}
        </div>
      </div>

      {/* Slim architectural title-block strip at bottom */}
      <div className="plan-action-strip" onClick={(e) => e.stopPropagation()}>
        <div className="plan-fields">
          <div className="ink-field">
            <label>Shelf Slot</label>
            <select
              value={selectedBatchId}
              onChange={(e) => {
                setSelectedBatchId(e.target.value);
                const found = batches.find((b) => b.id === e.target.value);
                if (found && found.available_qty > 0) setQuantity(found.available_qty);
              }}
            >
              <option value="">Choose slot…</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.boat_name} ({b.available_qty})
                </option>
              ))}
            </select>
          </div>

          <div className="ink-field">
            <label>Shelter Room</label>
            <select value={selectedShelterId} onChange={(e) => setSelectedShelterId(e.target.value)}>
              <option value="">Choose room…</option>
              {shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="ink-field">
            <label>Count</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            />
          </div>

          <div className="ink-field">
            <label>Volunteer 1</label>
            <select value={volA} onChange={(e) => setVolA(e.target.value)}>
              <option value="">Choose…</option>
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          <div className="ink-field">
            <label>Volunteer 2</label>
            <select value={volB} onChange={(e) => setVolB(e.target.value)}>
              <option value="">Choose…</option>
              {volunteers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              type="button"
              className="ink-btn ink-btn-pine"
              disabled={!canAct || !volB || busy}
              onClick={handleRace}
            >
              Race two tags
            </button>
            {(!canAct || !volB) && !busy && (
              <span style={{ fontSize: '0.72rem', color: 'var(--amber-deep)' }} role="note">
                {!snapshot.settings.reservation_expiry_seconds
                  ? 'Save a hold window in Settings first.'
                  : !volB
                  ? 'Select Volunteer 2 to race two tags.'
                  : 'Select a crate, shelter, volunteer, and quantity.'}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              type="button"
              className="ink-btn"
              disabled={!canAct || busy}
              onClick={handleSingleClaim}
            >
              Attach tag
            </button>
            {!canAct && !busy && (
              <span style={{ fontSize: '0.72rem', color: 'var(--amber-deep)' }} role="note">
                {!snapshot.settings.reservation_expiry_seconds
                  ? 'Save a hold window in Settings first.'
                  : 'Select a crate, shelter, volunteer, and quantity.'}
              </span>
            )}
          </div>
          {lastClaimPayload && (
            <button type="button" className="ink-btn ink-btn-quiet" disabled={busy} onClick={handleRetryIdempotent}>
              Retry key
            </button>
          )}
          {raceMoment && (
            <button type="button" className="ink-btn ink-btn-quiet" onClick={() => setRaceMoment(null)}>
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

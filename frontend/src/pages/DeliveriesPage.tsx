import { useEffect, useState } from 'react';
import { ApiError, api, generateIdempotencyKey } from '../api';
import type { HarbourSnapshot } from '../types';
import {
  formatClaimStatus,
  formatDateTimeShort,
  formatTimeShort,
  getClaimStatusTone,
  getNextStageAction,
  type DashboardMetrics,
} from '../utils/metrics';

interface DeliveriesPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  nowMs: number;
  onChanged: () => Promise<void>;
  onTransitionClaim: (
    claimId: string,
    action: 'assign' | 'pick_up' | 'in_transit' | 'depart' | 'deliver' | 'cancel'
  ) => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenSettings: () => void;
}

interface RaceResult {
  volunteerId: string;
  volunteerName: string;
  won: boolean;
  note: string;
  quantity: number;
}

export function DeliveriesPage({
  snapshot,
  metrics,
  nowMs,
  onChanged,
  onTransitionClaim,
  onNotify,
  onOpenSettings,
}: DeliveriesPageProps) {
  const activeVols = snapshot.volunteers.filter((v) => v.active);

  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [selectedShelterId, setSelectedShelterId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [volA, setVolA] = useState('');
  const [volB, setVolB] = useState('');
  const [busy, setBusy] = useState(false);
  const [raceResults, setRaceResults] = useState<RaceResult[] | null>(null);
  const [lastClaimPayload, setLastClaimPayload] = useState<{
    batch_id: string;
    shelter_id: string;
    volunteer_id: string;
    quantity: number;
    idempotency_key: string;
  } | null>(null);

  useEffect(() => {
    if ((!selectedBatchId || !metrics.batchMap.has(selectedBatchId)) && snapshot.batches.length > 0) {
      const avail = snapshot.batches.find((b) => b.available_qty > 0) || snapshot.batches[0];
      setSelectedBatchId(avail.id);
      setQuantity(Math.max(1, avail.available_qty));
    }
  }, [snapshot.batches, selectedBatchId, metrics.batchMap]);

  useEffect(() => {
    if ((!selectedShelterId || !metrics.shelterMap.has(selectedShelterId)) && snapshot.shelters.length > 0) {
      setSelectedShelterId(snapshot.shelters[0].id);
    }
  }, [snapshot.shelters, selectedShelterId, metrics.shelterMap]);

  useEffect(() => {
    if ((!volA || !activeVols.some((v) => v.id === volA)) && activeVols.length > 0) {
      setVolA(activeVols[0].id);
    }
    if ((!volB || !activeVols.some((v) => v.id === volB)) && activeVols.length > 1) {
      setVolB(activeVols[1].id);
    } else if (!volB && activeVols.length === 1) {
      setVolB(activeVols[0].id);
    }
  }, [activeVols, volA, volB]);

  const hasHoldWindow = Boolean(
    snapshot.settings.reservation_expiry_seconds && snapshot.settings.reservation_expiry_seconds > 0
  );
  const canAct = Boolean(selectedBatchId && selectedShelterId && volA && quantity > 0) && hasHoldWindow;
  const canRace = canAct && Boolean(volB);

  const getDisabledReason = (forRace: boolean): string | null => {
    if (!hasHoldWindow) {
      return 'Hold window is not set. Save it in Settings first.';
    }
    if (!selectedBatchId) {
      return 'Add a crate/batch first.';
    }
    if (!selectedShelterId) {
      return 'Add a shelter first.';
    }
    if (!volA) {
      return 'Select Volunteer A first.';
    }
    if (forRace && !volB) {
      return 'Select Volunteer B to race two tags.';
    }
    if (!(quantity > 0)) {
      return 'Enter a quantity of at least 1.';
    }
    return null;
  };

  const claimDisabledReason = getDisabledReason(false);
  const raceDisabledReason = getDisabledReason(true);

  const handleSingleClaim = async () => {
    if (!selectedBatchId || !selectedShelterId || !volA) return;
    setBusy(true);
    setRaceResults(null);
    const payload = {
      batch_id: selectedBatchId,
      shelter_id: selectedShelterId,
      volunteer_id: volA,
      quantity: Number(quantity),
      idempotency_key: generateIdempotencyKey('claim'),
    };
    try {
      await api.createClaim(payload);
      setLastClaimPayload(payload);
      onNotify('Item reserved and claim tag created');
      await onChanged();
    } catch (err) {
      const apiErr = err as ApiError;
      const rem =
        apiErr.remaining_qty !== undefined
          ? apiErr.remaining_qty
          : metrics.batchMap.get(selectedBatchId)?.available_qty ?? 0;
      onNotify(apiErr.status === 409 ? `Already reserved · ${rem} left` : apiErr.detail);
    } finally {
      setBusy(false);
    }
  };

  const handleRetryIdempotent = async () => {
    if (!lastClaimPayload) return;
    setBusy(true);
    try {
      const res = await api.createClaim(lastClaimPayload);
      onNotify(
        res.idempotent_replay
          ? 'Same idempotency key — duplicate prevented, existing claim returned'
          : 'Claim created'
      );
      await onChanged();
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    } finally {
      setBusy(false);
    }
  };

  // Preserved "Race two tags" concurrent claim simulator
  const handleRaceTwoTags = async () => {
    if (!selectedBatchId || !selectedShelterId || !volA || !volB) return;
    setBusy(true);
    const keyA = generateIdempotencyKey('race-a');
    const keyB = generateIdempotencyKey('race-b');
    const reqQty = Number(quantity);

    const attempt = async (volunteerId: string, key: string): Promise<RaceResult> => {
      const volunteerName = metrics.volMap.get(volunteerId)?.name || 'Volunteer';
      try {
        await api.createClaim({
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
          quantity: reqQty,
          note: 'Claim held — stock reserved atomically',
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
            : metrics.batchMap.get(selectedBatchId)?.available_qty ?? 0;
        return {
          volunteerId,
          volunteerName,
          won: false,
          quantity: reqQty,
          note: alreadyHeld ? `Already held · ${rem} left` : apiErr.detail || `Blocked · ${rem} left`,
        };
      }
    };

    try {
      const [r1, r2] = await Promise.all([attempt(volA, keyA), attempt(volB, keyB)]);
      const ordered = [r1, r2].sort((a, b) => Number(b.won) - Number(a.won));
      setRaceResults(ordered);
      onNotify(
        ordered[0].won && !ordered[1].won
          ? `Race complete: ${ordered[0].volunteerName} won, ${ordered[1].volunteerName} blocked`
          : 'Race complete — check tag outcomes below'
      );
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleSweepExpired = async () => {
    setBusy(true);
    try {
      const res = await api.sweepExpired();
      onNotify(
        res.expired_count > 0
          ? `${res.expired_count} expired claim(s) returned to stock`
          : 'No expired claims found'
      );
      await onChanged();
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Deliveries &amp; Claims</h2>
          <p className="page-subtitle">
            Track live delivery stages, manage claims, and test concurrent allocation with Race two tags.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!snapshot.settings.reservation_expiry_seconds && (
            <button type="button" className="btn btn-amber" onClick={onOpenSettings}>
              Set hold window
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={handleSweepExpired}>
            Sweep expired
          </button>
        </div>
      </header>

      {/* Live Stage Timeline */}
      <div className="timeline-steps">
        <div className="timeline-step">
          <div className="timeline-step-head">
            <span className={`timeline-dot ${metrics.collectedCount > 0 ? 'active-amber' : ''}`} />
            Collected
          </div>
          <div className="timeline-count tabular">{metrics.collectedCount}</div>
          <div className="timeline-meta">Latest: {formatTimeShort(metrics.latestCollectedAtMs)}</div>
        </div>
        <div className="timeline-step">
          <div className="timeline-step-head">
            <span className={`timeline-dot ${metrics.outForDeliveryCount > 0 ? 'active-amber' : ''}`} />
            Out for Delivery
          </div>
          <div className="timeline-count tabular">{metrics.outForDeliveryCount}</div>
          <div className="timeline-meta">Latest: {formatTimeShort(metrics.latestOutForDeliveryAtMs)}</div>
        </div>
        <div className="timeline-step">
          <div className="timeline-step-head">
            <span className={`timeline-dot ${metrics.deliveredCount > 0 ? 'active-pine' : ''}`} />
            Delivered
          </div>
          <div className="timeline-count tabular">{metrics.deliveredCount}</div>
          <div className="timeline-meta">Latest: {formatTimeShort(metrics.latestDeliveredAtMs)}</div>
        </div>
      </div>

      {/* Claim & Race Two Tags Panel */}
      <section className="race-panel" aria-label="Claim and race two tags">
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 className="card-title" style={{ marginBottom: 2 }}>
              Claim Stock &amp; Race two tags
            </h3>
            <p className="card-subtitle" style={{ margin: 0 }}>
              Fire two simultaneous claim requests with different idempotency keys to verify only one succeeds.
            </p>
          </div>
          {!snapshot.settings.reservation_expiry_seconds && (
            <span className="badge badge-amber">Set hold window in Settings first</span>
          )}
        </div>

        <div className="form-grid">
          <div className="field">
            <label>Crate / Batch</label>
            <select value={selectedBatchId} onChange={(e) => setSelectedBatchId(e.target.value)}>
              {snapshot.batches.length === 0 && <option value="">No batches</option>}
              {snapshot.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.boat_name} ({b.available_qty}/{b.total_qty} avail)
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Deliver To Shelter</label>
            <select value={selectedShelterId} onChange={(e) => setSelectedShelterId(e.target.value)}>
              {snapshot.shelters.length === 0 && <option value="">No shelters</option>}
              {snapshot.shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ maxWidth: 110 }}>
            <label>Quantity</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>

          <div className="field">
            <label>Volunteer A</label>
            <select value={volA} onChange={(e) => setVolA(e.target.value)}>
              {activeVols.length === 0 && <option value="">No active volunteers</option>}
              {activeVols.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Volunteer B (for race)</label>
            <select value={volB} onChange={(e) => setVolB(e.target.value)}>
              {activeVols.length === 0 && <option value="">No active volunteers</option>}
              {activeVols.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button type="button" className="btn btn-pine" disabled={!canAct || busy} onClick={handleSingleClaim}>
              Create Claim
            </button>
            {!canAct && !busy && claimDisabledReason && (
              <span style={{ fontSize: '0.75rem', color: 'var(--amber-deep)' }} role="note">
                {claimDisabledReason}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <button
              type="button"
              className="btn btn-amber"
              disabled={!canRace || busy}
              onClick={handleRaceTwoTags}
            >
              Race two tags
            </button>
            {!canRace && !busy && raceDisabledReason && (
              <span style={{ fontSize: '0.75rem', color: 'var(--amber-deep)' }} role="note">
                {raceDisabledReason}
              </span>
            )}
          </div>
          {lastClaimPayload && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={handleRetryIdempotent}>
              Retry same key
            </button>
          )}
        </div>

        {raceResults && (
          <div className="race-results" aria-live="polite">
            {raceResults.map((res, idx) => (
              <div key={`${res.volunteerId}-${idx}`} className={`race-tag-card ${res.won ? 'winner' : 'loser'}`}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{res.volunteerName}</strong>
                  <span className={`badge ${res.won ? 'badge-pine' : 'badge-amber'}`}>
                    {res.won ? 'Won claim' : 'Blocked'}
                  </span>
                </div>
                <div className="tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-mid)' }}>
                  Qty: {res.quantity} · {res.note}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* All Claims & Deliveries Table */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">All Claims &amp; Deliveries ({snapshot.claims.length})</h3>
        </div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          {snapshot.claims.length === 0 ? (
            <div className="empty-state">No claims created yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Volunteer</th>
                    <th>Collect From</th>
                    <th>Deliver To</th>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th>Status</th>
                    <th>Hold / Time</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.claims.map((c) => {
                    const vol = metrics.volMap.get(c.volunteer_id);
                    const centre = metrics.centreMap.get(c.centre_id);
                    const shelter = metrics.shelterMap.get(c.shelter_id);
                    const batch = metrics.batchMap.get(c.batch_id);
                    const cat = metrics.catMap.get(c.category_id);
                    const nextAction = getNextStageAction(c.status);
                    const tone = getClaimStatusTone(c.status, c.is_expired);
                    const isPending = c.status === 'pending' || c.status === 'reserved';
                    const secsLeft = isPending ? Math.max(0, Math.ceil((c.expires_at_ms - nowMs) / 1000)) : null;

                    return (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 500 }}>{vol?.name || c.volunteer_id}</td>
                        <td>{centre?.name || c.centre_id}</td>
                        <td>{shelter?.name || c.shelter_id}</td>
                        <td>
                          <div>{batch?.boat_name || c.batch_id}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>{cat?.name || ''}</div>
                        </td>
                        <td className="num">{c.quantity}</td>
                        <td>
                          <span className={`badge badge-${tone}`}>
                            {formatClaimStatus(c.status, c.is_expired)}
                          </span>
                        </td>
                        <td className="tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-mid)' }}>
                          {isPending && secsLeft !== null
                            ? secsLeft > 0
                              ? `${secsLeft}s left`
                              : 'Expiring…'
                            : formatDateTimeShort(c.delivered_at_ms ?? c.updated_at_ms ?? c.created_at_ms)}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {nextAction && (
                              <button
                                type="button"
                                className="btn btn-sm btn-pine"
                                onClick={() => onTransitionClaim(c.id, nextAction.action)}
                              >
                                {nextAction.label}
                              </button>
                            )}
                            {c.status !== 'delivered' && c.status !== 'cancelled' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                onClick={() => onTransitionClaim(c.id, 'cancel')}
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </article>
    </>
  );
}

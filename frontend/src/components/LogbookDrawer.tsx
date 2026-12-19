import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import type { HarbourSnapshot, Shelter } from '../types';

interface LogbookDrawerProps {
  open: boolean;
  initialSection?: string;
  snapshot: HarbourSnapshot;
  nowMs: number;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onTransitionClaim: (claimId: string, action: 'depart' | 'deliver' | 'cancel') => Promise<void>;
}

export function LogbookDrawer({
  open,
  initialSection,
  snapshot,
  nowMs,
  onClose,
  onChanged,
  onTransitionClaim,
}: LogbookDrawerProps) {
  const [message, setMessage] = useState<string | null>(null);

  // Settings
  const [planName, setPlanName] = useState(snapshot.settings.harbour_name || '');
  const [expirySecs, setExpirySecs] = useState(
    snapshot.settings.reservation_expiry_seconds ? String(snapshot.settings.reservation_expiry_seconds) : ''
  );
  const [snsArn, setSnsArn] = useState(snapshot.settings.sns_topic_arn || '');

  useEffect(() => {
    setPlanName(snapshot.settings.harbour_name || '');
    setExpirySecs(
      snapshot.settings.reservation_expiry_seconds ? String(snapshot.settings.reservation_expiry_seconds) : ''
    );
    setSnsArn(snapshot.settings.sns_topic_arn || '');
  }, [snapshot.settings]);

  // Categories & Sizes
  const [catName, setCatName] = useState('');
  const [catUnit, setCatUnit] = useState('');
  const [editCatId, setEditCatId] = useState<string | null>(null);

  const [sizeName, setSizeName] = useState('');
  const [sizeLabel, setSizeLabel] = useState('');
  const [editSizeId, setEditSizeId] = useState<string | null>(null);

  // Storerooms (Donation Centres)
  const [centreName, setCentreName] = useState('');
  const [centreLocation, setCentreLocation] = useState('');
  const [editCentreId, setEditCentreId] = useState<string | null>(null);

  // Shelter Rooms
  const [shelterName, setShelterName] = useState('');
  const [shelterThresholds, setShelterThresholds] = useState<Record<string, number>>({});
  const [shelterStock, setShelterStock] = useState<Record<string, number>>({});
  const [ruleCatId, setRuleCatId] = useState('');
  const [ruleSizeId, setRuleSizeId] = useState('');
  const [ruleThr, setRuleThr] = useState('10');
  const [ruleStk, setRuleStk] = useState('4');
  const [editShelterId, setEditShelterId] = useState<string | null>(null);

  // Shelf Slots (Stock Batches)
  const [slotName, setSlotName] = useState('');
  const [batchCentreId, setBatchCentreId] = useState('');
  const [batchCatId, setBatchCatId] = useState('');
  const [batchSizeId, setBatchSizeId] = useState('');
  const [batchQty, setBatchQty] = useState('10');
  const [editBatchId, setEditBatchId] = useState<string | null>(null);

  // Volunteers
  const [volName, setVolName] = useState('');
  const [volContact, setVolContact] = useState('');
  const [volProtocol, setVolProtocol] = useState('email');
  const [volSubscribe, setVolSubscribe] = useState(false);
  const [editVolId, setEditVolId] = useState<string | null>(null);

  if (!open) return null;

  const run = async (fn: () => Promise<void>, ok: string) => {
    setMessage(null);
    try {
      await fn();
      await onChanged();
      setMessage(ok);
    } catch (err) {
      const apiErr = err as ApiError;
      setMessage(apiErr.detail || apiErr.message || 'Could not save');
    }
  };

  const catNameById = (id: string) => snapshot.categories.find((c) => c.id === id)?.name || id;
  const sizeNameById = (id: string) => snapshot.sizes.find((s) => s.id === id)?.name || id;
  const centreNameById = (id: string) => snapshot.centres.find((c) => c.id === id)?.name || id;
  const slotNameById = (id: string) => snapshot.batches.find((b) => b.id === id)?.boat_name || id;
  const volNameById = (id: string) => snapshot.volunteers.find((v) => v.id === id)?.name || id;
  const shelterNameById = (id: string) => snapshot.shelters.find((s) => s.id === id)?.name || id;

  const addRule = () => {
    if (!ruleCatId || !ruleSizeId) return;
    const key = `${ruleCatId}::${ruleSizeId}`;
    setShelterThresholds((p) => ({ ...p, [key]: Math.max(0, Number(ruleThr) || 0) }));
    setShelterStock((p) => ({ ...p, [key]: Math.max(0, Number(ruleStk) || 0) }));
  };

  const loadShelter = (s: Shelter) => {
    setEditShelterId(s.id);
    setShelterName(s.name);
    setShelterThresholds({ ...(s.thresholds || {}) });
    setShelterStock({ ...(s.stock || {}) });
  };

  return (
    <div className="logbook-backdrop" onClick={onClose}>
      <aside className="logbook-drawer" aria-label="Logbook" onClick={(e) => e.stopPropagation()}>
        <div className="logbook-header">
          <h2>Logbook</h2>
          <button type="button" className="ink-btn ink-btn-quiet" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="logbook-body">
          {message && (
            <div style={{ border: '1px solid var(--pine)', padding: '6px 12px', background: 'var(--pine-tint)' }}>
              <span className="sans" style={{ fontSize: '0.88rem', fontWeight: 500, color: 'var(--pine)' }}>
                {message}
              </span>
            </div>
          )}

          {/* 1. Floor Plan Settings */}
          <details className="logbook-section" open={!snapshot.settings.configured || initialSection === 'settings'}>
            <summary>
              <span>Floor Plan Settings</span>
              <span className="logbook-summary-meta">
                {snapshot.settings.reservation_expiry_seconds
                  ? `${snapshot.settings.reservation_expiry_seconds}s hold limit`
                  : 'Not set'}
              </span>
            </summary>
            <div className="logbook-form">
              <div className="ink-field">
                <label>Floor plan title</label>
                <input value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Northhaven Wing" />
              </div>
              <div className="ink-field">
                <label>Tag hold (seconds)</label>
                <input
                  type="number"
                  min={1}
                  value={expirySecs}
                  onChange={(e) => setExpirySecs(e.target.value)}
                  placeholder="45"
                />
              </div>
              <div className="ink-field">
                <label>SNS topic ARN</label>
                <input value={snsArn} onChange={(e) => setSnsArn(e.target.value)} placeholder="Auto if blank" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="ink-btn ink-btn-pine"
                onClick={() =>
                  run(
                    () =>
                      api
                        .updateSettings({
                          harbour_name: planName || undefined,
                          reservation_expiry_seconds: expirySecs ? Number(expirySecs) : undefined,
                          sns_topic_arn: snsArn || undefined,
                        })
                        .then(() => {}),
                    'Settings saved'
                  )
                }
              >
                Save
              </button>
              <button
                type="button"
                className="ink-btn ink-btn-quiet"
                onClick={() => run(() => api.deleteSettings().then(() => {}), 'Settings cleared')}
              >
                Clear
              </button>
            </div>
          </details>

          {/* 2. Supplies & Sizes */}
          <details className="logbook-section">
            <summary>
              <span>Supplies &amp; Sizes</span>
              <span className="logbook-summary-meta">
                {snapshot.categories.length} / {snapshot.sizes.length}
              </span>
            </summary>

            <div className="logbook-form">
              <div className="ink-field">
                <label>Supply type</label>
                <input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Blankets" />
              </div>
              <div className="ink-field">
                <label>Unit</label>
                <input value={catUnit} onChange={(e) => setCatUnit(e.target.value)} placeholder="bales" />
              </div>
              <button
                type="button"
                className="ink-btn"
                disabled={!catName.trim()}
                onClick={() =>
                  run(async () => {
                    if (editCatId) {
                      await api.updateCategory(editCatId, { name: catName, unit: catUnit });
                      setEditCatId(null);
                    } else {
                      await api.createCategory({ name: catName, unit: catUnit });
                    }
                    setCatName('');
                    setCatUnit('');
                  }, 'Supply saved')
                }
              >
                {editCatId ? 'Update' : 'Add supply'}
              </button>
            </div>

            <div className="logbook-list">
              {snapshot.categories.map((c) => (
                <div key={c.id} className="logbook-row">
                  <span>
                    {c.name} {c.unit ? `(${c.unit})` : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => {
                        setEditCatId(c.id);
                        setCatName(c.name);
                        setCatUnit(c.unit || '');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteCategory(c.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="logbook-form" style={{ marginTop: 14 }}>
              <div className="ink-field">
                <label>Size</label>
                <input value={sizeName} onChange={(e) => setSizeName(e.target.value)} placeholder="L" />
              </div>
              <div className="ink-field">
                <label>Note</label>
                <input value={sizeLabel} onChange={(e) => setSizeLabel(e.target.value)} placeholder="Large" />
              </div>
              <button
                type="button"
                className="ink-btn"
                disabled={!sizeName.trim()}
                onClick={() =>
                  run(async () => {
                    if (editSizeId) {
                      await api.updateSize(editSizeId, { name: sizeName, label: sizeLabel });
                      setEditSizeId(null);
                    } else {
                      await api.createSize({ name: sizeName, label: sizeLabel });
                    }
                    setSizeName('');
                    setSizeLabel('');
                  }, 'Size saved')
                }
              >
                {editSizeId ? 'Update' : 'Add size'}
              </button>
            </div>

            <div className="logbook-list">
              {snapshot.sizes.map((s) => (
                <div key={s.id} className="logbook-row">
                  <span>
                    {s.name} {s.label ? `· ${s.label}` : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => {
                        setEditSizeId(s.id);
                        setSizeName(s.name);
                        setSizeLabel(s.label || '');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteSize(s.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* 3. Storerooms (Donation Centres on Left) */}
          <details className="logbook-section">
            <summary>
              <span>Storerooms (Donation Centres)</span>
              <span className="logbook-summary-meta">{snapshot.centres.length}</span>
            </summary>
            <div className="logbook-form">
              <div className="ink-field">
                <label>Storeroom name</label>
                <input value={centreName} onChange={(e) => setCentreName(e.target.value)} placeholder="West Storeroom" />
              </div>
              <div className="ink-field">
                <label>Wing / note</label>
                <input value={centreLocation} onChange={(e) => setCentreLocation(e.target.value)} placeholder="Bay A" />
              </div>
              <button
                type="button"
                className="ink-btn"
                disabled={!centreName.trim()}
                onClick={() =>
                  run(async () => {
                    if (editCentreId) {
                      await api.updateCentre(editCentreId, { name: centreName, location: centreLocation });
                      setEditCentreId(null);
                    } else {
                      await api.createCentre({ name: centreName, location: centreLocation });
                    }
                    setCentreName('');
                    setCentreLocation('');
                  }, 'Storeroom saved')
                }
              >
                {editCentreId ? 'Update' : 'Add storeroom'}
              </button>
            </div>
            <div className="logbook-list">
              {snapshot.centres.map((c) => (
                <div key={c.id} className="logbook-row">
                  <span>{c.name}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => {
                        setEditCentreId(c.id);
                        setCentreName(c.name);
                        setCentreLocation(c.location || '');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteCentre(c.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* 4. Shelter Rooms (Right) */}
          <details className="logbook-section">
            <summary>
              <span>Shelter Rooms &amp; Lanterns</span>
              <span className="logbook-summary-meta">{snapshot.shelters.length}</span>
            </summary>
            <div className="logbook-form">
              <div className="ink-field">
                <label>Room name</label>
                <input
                  value={shelterName}
                  onChange={(e) => setShelterName(e.target.value)}
                  placeholder="St. Nicholas Room"
                />
              </div>
              <div className="ink-field">
                <label>Supply</label>
                <select value={ruleCatId} onChange={(e) => setRuleCatId(e.target.value)}>
                  <option value="">Choose…</option>
                  {snapshot.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ink-field">
                <label>Size</label>
                <select value={ruleSizeId} onChange={(e) => setRuleSizeId(e.target.value)}>
                  <option value="">Choose…</option>
                  {snapshot.sizes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ink-field">
                <label>Need limit</label>
                <input type="number" min={0} value={ruleThr} onChange={(e) => setRuleThr(e.target.value)} />
              </div>
              <div className="ink-field">
                <label>On hand</label>
                <input type="number" min={0} value={ruleStk} onChange={(e) => setRuleStk(e.target.value)} />
              </div>
              <button
                type="button"
                className="ink-btn ink-btn-quiet"
                disabled={!ruleCatId || !ruleSizeId}
                onClick={addRule}
              >
                Add need
              </button>
            </div>

            {Object.keys(shelterThresholds).length > 0 && (
              <div className="logbook-list" style={{ marginBottom: 10 }}>
                {Object.entries(shelterThresholds).map(([k, thr]) => {
                  const [cId, sId] = k.split('::');
                  return (
                    <div key={k} className="logbook-row tabular">
                      <span>
                        {catNameById(cId)} · {sizeNameById(sId)}: {shelterStock[k] ?? 0} of {thr}
                      </span>
                      <button
                        type="button"
                        className="ink-btn ink-btn-quiet"
                        onClick={() => {
                          setShelterThresholds((p) => {
                            const n = { ...p };
                            delete n[k];
                            return n;
                          });
                        }}
                      >
                        Drop
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              className="ink-btn ink-btn-pine"
              disabled={!shelterName.trim()}
              onClick={() =>
                run(async () => {
                  const payload = {
                    name: shelterName,
                    thresholds: shelterThresholds,
                    stock: shelterStock,
                  };
                  if (editShelterId) {
                    await api.updateShelter(editShelterId, payload);
                    setEditShelterId(null);
                  } else {
                    await api.createShelter(payload);
                  }
                  setShelterName('');
                  setShelterThresholds({});
                  setShelterStock({});
                }, 'Shelter room saved')
              }
            >
              {editShelterId ? 'Update room' : 'Add shelter room'}
            </button>

            <div className="logbook-list">
              {snapshot.shelters.map((s) => (
                <div key={s.id} className="logbook-row">
                  <span>{s.name}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="ink-btn ink-btn-quiet" onClick={() => loadShelter(s)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteShelter(s.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* 5. Shelf Slots (Stock Batches) */}
          <details className="logbook-section">
            <summary>
              <span>Shelf Slots (Stock)</span>
              <span className="logbook-summary-meta">{snapshot.batches.length}</span>
            </summary>
            <div className="logbook-form">
              <div className="ink-field">
                <label>Slot / crate label</label>
                <input value={slotName} onChange={(e) => setSlotName(e.target.value)} placeholder="Shelf A1 · Parkas" />
              </div>
              <div className="ink-field">
                <label>Storeroom</label>
                <select value={batchCentreId} onChange={(e) => setBatchCentreId(e.target.value)}>
                  <option value="">Choose…</option>
                  {snapshot.centres.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ink-field">
                <label>Supply</label>
                <select value={batchCatId} onChange={(e) => setBatchCatId(e.target.value)}>
                  <option value="">Choose…</option>
                  {snapshot.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ink-field">
                <label>Size</label>
                <select value={batchSizeId} onChange={(e) => setBatchSizeId(e.target.value)}>
                  <option value="">Choose…</option>
                  {snapshot.sizes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ink-field">
                <label>Count</label>
                <input type="number" min={1} value={batchQty} onChange={(e) => setBatchQty(e.target.value)} />
              </div>
              <button
                type="button"
                className="ink-btn ink-btn-pine"
                disabled={!slotName.trim() || !batchCentreId || !batchCatId || !batchSizeId}
                onClick={() =>
                  run(async () => {
                    if (editBatchId) {
                      await api.updateBatch(editBatchId, {
                        boat_name: slotName,
                        centre_id: batchCentreId,
                        category_id: batchCatId,
                        size_id: batchSizeId,
                        total_qty: Number(batchQty),
                      });
                      setEditBatchId(null);
                    } else {
                      await api.createBatch({
                        boat_name: slotName,
                        centre_id: batchCentreId,
                        category_id: batchCatId,
                        size_id: batchSizeId,
                        quantity: Number(batchQty),
                      });
                    }
                    setSlotName('');
                  }, 'Shelf slot saved')
                }
              >
                {editBatchId ? 'Update' : 'Add slot'}
              </button>
            </div>
            <div className="logbook-list">
              {snapshot.batches.map((b) => (
                <div key={b.id} className="logbook-row tabular">
                  <span>
                    {b.boat_name} ({centreNameById(b.centre_id)}) · {b.available_qty}/{b.total_qty}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => {
                        setEditBatchId(b.id);
                        setSlotName(b.boat_name);
                        setBatchCentreId(b.centre_id);
                        setBatchCatId(b.category_id);
                        setBatchSizeId(b.size_id);
                        setBatchQty(String(b.total_qty));
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteBatch(b.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* 6. Volunteers */}
          <details className="logbook-section">
            <summary>
              <span>Volunteers &amp; Alerts</span>
              <span className="logbook-summary-meta">{snapshot.volunteers.length}</span>
            </summary>
            <div className="logbook-form">
              <div className="ink-field">
                <label>Name</label>
                <input value={volName} onChange={(e) => setVolName(e.target.value)} placeholder="Maren Solberg" />
              </div>
              <div className="ink-field">
                <label>Contact</label>
                <input value={volContact} onChange={(e) => setVolContact(e.target.value)} placeholder="maren@org" />
              </div>
              <div className="ink-field">
                <label>Channel</label>
                <select value={volProtocol} onChange={(e) => setVolProtocol(e.target.value)}>
                  <option value="email">email</option>
                  <option value="sms">sms</option>
                  <option value="https">https</option>
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={volSubscribe}
                  onChange={(e) => setVolSubscribe(e.target.checked)}
                />
                SNS alerts
              </label>
              <button
                type="button"
                className="ink-btn ink-btn-pine"
                disabled={!volName.trim()}
                onClick={() =>
                  run(async () => {
                    const payload = {
                      name: volName,
                      contact: volContact || undefined,
                      sns_protocol: volProtocol,
                      subscribe_sns: volSubscribe,
                    };
                    if (editVolId) {
                      await api.updateVolunteer(editVolId, payload);
                      setEditVolId(null);
                    } else {
                      await api.createVolunteer(payload);
                    }
                    setVolName('');
                    setVolContact('');
                    setVolSubscribe(false);
                  }, 'Volunteer saved')
                }
              >
                {editVolId ? 'Update' : 'Add volunteer'}
              </button>
            </div>
            <div className="logbook-list">
              {snapshot.volunteers.map((v) => (
                <div key={v.id} className="logbook-row">
                  <span>
                    {v.name} {v.sns_subscription_arn ? '· SNS' : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => {
                        setEditVolId(v.id);
                        setVolName(v.name);
                        setVolContact(v.contact || '');
                        setVolProtocol(v.sns_protocol || 'email');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ink-btn ink-btn-quiet"
                      onClick={() => run(() => api.deleteVolunteer(v.id).then(() => {}), 'Removed')}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* 7. Claims & Lantern Signals */}
          <details className="logbook-section" open={initialSection === 'claims'}>
            <summary>
              <span>Claim Tags &amp; Lantern Signals</span>
              <span className="logbook-summary-meta">
                {snapshot.claims.length} · {snapshot.alerts.length}
              </span>
            </summary>

            <div className="logbook-list">
              {snapshot.claims.length === 0 ? (
                <div className="sans" style={{ fontSize: '0.88rem', color: 'var(--ink-mid)' }}>
                  No tags attached yet
                </div>
              ) : (
                snapshot.claims.map((c) => {
                  const secsLeft = Math.max(0, Math.ceil((c.expires_at_ms - nowMs) / 1000));
                  const statusLabel = c.is_expired
                    ? 'expired'
                    : c.status === 'reserved'
                      ? 'held'
                      : c.status === 'in_transit'
                        ? 'confirmed'
                        : c.status;
                  return (
                    <div key={c.id} className="logbook-row tabular">
                      <span>
                        {slotNameById(c.batch_id)} → {shelterNameById(c.shelter_id)} ({volNameById(c.volunteer_id)},{' '}
                        {c.quantity}) · <em>{statusLabel}</em>
                        {c.status === 'reserved' ? ` (${secsLeft}s)` : ''}
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {c.status === 'reserved' && (
                          <button
                            type="button"
                            className="ink-btn ink-btn-quiet"
                            onClick={() => onTransitionClaim(c.id, 'depart')}
                          >
                            Confirm
                          </button>
                        )}
                        {c.status === 'in_transit' && (
                          <button
                            type="button"
                            className="ink-btn ink-btn-quiet"
                            onClick={() => onTransitionClaim(c.id, 'deliver')}
                          >
                            Deliver
                          </button>
                        )}
                        {(c.status === 'reserved' || c.status === 'in_transit') && (
                          <button
                            type="button"
                            className="ink-btn ink-btn-quiet"
                            onClick={() => onTransitionClaim(c.id, 'cancel')}
                          >
                            Release
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {snapshot.alerts.length > 0 && (
              <div className="logbook-list" style={{ marginTop: 12 }}>
                <div className="serif" style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--amber-deep)' }}>
                  SNS lantern signals
                </div>
                {snapshot.alerts.map((a) => (
                  <div key={a.id} className="logbook-row tabular">
                    <span>
                      {a.shelter_name}: {a.category_name} {a.size_name} ({a.current_stock}/{a.threshold})
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-mid)' }}>{a.status}</span>
                  </div>
                ))}
              </div>
            )}
          </details>
        </div>
      </aside>
    </div>
  );
}

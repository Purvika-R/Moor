import { useState } from 'react';
import { ApiError, api } from '../api';
import type { HarbourSnapshot, Shelter } from '../types';
import type { DashboardMetrics } from '../utils/metrics';

interface RequestsPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function RequestsPage({ snapshot, metrics, onChanged, onNotify }: RequestsPageProps) {
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [berthCode, setBerthCode] = useState('');
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [stock, setStock] = useState<Record<string, number>>({});

  const [ruleCat, setRuleCat] = useState('');
  const [ruleSize, setRuleSize] = useState('');
  const [ruleThr, setRuleThr] = useState('10');
  const [ruleStk, setRuleStk] = useState('4');

  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      await onChanged();
      onNotify(ok);
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    }
  };

  const addRule = () => {
    if (!ruleCat || !ruleSize) return;
    const key = `${ruleCat}::${ruleSize}`;
    setThresholds((p) => ({ ...p, [key]: Math.max(0, Number(ruleThr) || 0) }));
    setStock((p) => ({ ...p, [key]: Math.max(0, Number(ruleStk) || 0) }));
  };

  const loadShelter = (s: Shelter) => {
    setEditId(s.id);
    setName(s.name);
    setLocation(s.location || '');
    setBerthCode(s.berth_code || '');
    setThresholds({ ...(s.thresholds || {}) });
    setStock({ ...(s.stock || {}) });
  };

  const handleAdjust = async (shelterId: string, catId: string, sizeId: string, delta: number) => {
    try {
      const res = await api.adjustShelterStock(shelterId, {
        category_id: catId,
        size_id: sizeId,
        delta,
        reason: 'Requests dashboard adjustment',
      });
      await onChanged();
      if (res.alerts_triggered && res.alerts_triggered.length > 0) {
        onNotify('Low-stock alert sent via SNS');
      }
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    }
  };

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Shelter Requests</h2>
          <p className="page-subtitle">Manage shelter needs, stock on hand, and Pending / Approved status.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <span className="badge badge-amber tabular">{metrics.pendingRequestsCount} Pending</span>
          <span className="badge badge-pine tabular">{metrics.approvedRequestsCount} Approved</span>
        </div>
      </header>

      {/* Shelter Requests Overview Table */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">Active Requests ({metrics.shelterRequests.length})</h3>
        </div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          {metrics.shelterRequests.length === 0 ? (
            <div className="empty-state">No shelters registered yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th className="num">Blankets Needed</th>
                    <th className="num">Jackets Needed</th>
                    <th className="num">Total Needed</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.shelterRequests.map((row) => (
                    <tr key={row.shelter.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{row.shelter.name}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                          {row.shelter.location || row.shelter.berth_code || row.statusReason}
                        </div>
                      </td>
                      <td className="num">{row.blanketsNeeded}</td>
                      <td className="num">{row.jacketsNeeded}</td>
                      <td className="num" style={{ fontWeight: 600 }}>{row.totalNeeded}</td>
                      <td>
                        <span className={`badge ${row.status === 'Approved' ? 'badge-pine' : 'badge-amber'}`}>
                          {row.status}
                        </span>
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => loadShelter(row.shelter)}>
                          Edit needs
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </article>

      {/* Per-Item Stock Adjustments (triggers SNS alerts) */}
      {metrics.shelterRequests.length > 0 && (
        <article className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Line-Item Stock &amp; Thresholds</h3>
              <p className="card-subtitle">Adjusting stock below a threshold automatically triggers an SNS alert.</p>
            </div>
          </div>
          <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th>Supply</th>
                    <th>Size</th>
                    <th className="num">On Hand</th>
                    <th className="num">Threshold</th>
                    <th className="num">Needed</th>
                    <th>Adjust</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.shelterRequests.flatMap((row) =>
                    row.items.map((item) => (
                      <tr key={`${row.shelter.id}-${item.key}`}>
                        <td style={{ fontWeight: 500 }}>{row.shelter.name}</td>
                        <td>{item.categoryName}</td>
                        <td>{item.sizeName}</td>
                        <td className="num">{item.stock}</td>
                        <td className="num">{item.threshold}</td>
                        <td className="num" style={{ color: item.needed > 0 ? 'var(--amber-deep)' : 'var(--pine)', fontWeight: 600 }}>
                          {item.needed}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleAdjust(row.shelter.id, item.categoryId, item.sizeId, -1)}
                            >
                              −1
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleAdjust(row.shelter.id, item.categoryId, item.sizeId, 1)}
                            >
                              +1
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </article>
      )}

      {/* Create / Edit Shelter Request Rules */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">{editId ? `Edit Shelter: ${name}` : 'Add Shelter & Request Rules'}</h3>
          {editId && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setEditId(null);
                setName('');
                setLocation('');
                setBerthCode('');
                setThresholds({});
                setStock({});
              }}
            >
              Cancel
            </button>
          )}
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field">
              <label>Shelter Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="St. Nicholas Haven" />
            </div>
            <div className="field">
              <label>Location</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="South Wing" />
            </div>
            <div className="field">
              <label>Room Code</label>
              <input value={berthCode} onChange={(e) => setBerthCode(e.target.value)} placeholder="ROOM-01" />
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Supply</label>
              <select value={ruleCat} onChange={(e) => setRuleCat(e.target.value)}>
                <option value="">Select…</option>
                {snapshot.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Size</label>
              <select value={ruleSize} onChange={(e) => setRuleSize(e.target.value)}>
                <option value="">Select…</option>
                {snapshot.sizes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Target / Threshold</label>
              <input type="number" min={0} value={ruleThr} onChange={(e) => setRuleThr(e.target.value)} />
            </div>
            <div className="field">
              <label>Current Stock</label>
              <input type="number" min={0} value={ruleStk} onChange={(e) => setRuleStk(e.target.value)} />
            </div>
            <button type="button" className="btn" disabled={!ruleCat || !ruleSize} onClick={addRule}>
              Add Rule
            </button>
          </div>

          {Object.keys(thresholds).length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(thresholds).map(([k, thr]) => {
                const [cId, sId] = k.split('::');
                return (
                  <span key={k} className="badge badge-neutral tabular" style={{ gap: 6 }}>
                    {metrics.catMap.get(cId)?.name || cId} · {metrics.sizeMap.get(sId)?.name || sId}: {stock[k] ?? 0}/{thr}
                    <button
                      type="button"
                      style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: 'inherit' }}
                      onClick={() =>
                        setThresholds((p) => {
                          const next = { ...p };
                          delete next[k];
                          return next;
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          <div>
            <button
              type="button"
              className="btn btn-pine"
              disabled={!name.trim()}
              onClick={() =>
                run(async () => {
                  const payload = {
                    name: name.trim(),
                    location: location.trim() || undefined,
                    berth_code: berthCode.trim() || undefined,
                    thresholds,
                    stock,
                  };
                  if (editId) {
                    await api.updateShelter(editId, payload);
                    setEditId(null);
                  } else {
                    await api.createShelter(payload);
                  }
                  setName('');
                  setLocation('');
                  setBerthCode('');
                  setThresholds({});
                  setStock({});
                }, 'Shelter saved')
              }
            >
              {editId ? 'Update Shelter' : 'Create Shelter'}
            </button>
          </div>
        </div>
      </article>
    </>
  );
}

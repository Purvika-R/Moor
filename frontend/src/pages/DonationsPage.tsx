import { useState } from 'react';
import { ApiError, api } from '../api';
import type { HarbourSnapshot } from '../types';
import type { DashboardMetrics } from '../utils/metrics';

interface DonationsPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function DonationsPage({ snapshot, metrics, onChanged, onNotify }: DonationsPageProps) {
  // Donation Batch (Crate) form
  const [editBatchId, setEditBatchId] = useState<string | null>(null);
  const [boatName, setBoatName] = useState('');
  const [itemLabel, setItemLabel] = useState('');
  const [centreId, setCentreId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sizeId, setSizeId] = useState('');
  const [qty, setQty] = useState('10');

  // Category form
  const [editCatId, setEditCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catUnit, setCatUnit] = useState('');

  // Size form
  const [editSizeId, setEditSizeId] = useState<string | null>(null);
  const [sizeName, setSizeName] = useState('');
  const [sizeLabel, setSizeLabel] = useState('');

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

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Donations</h2>
          <p className="page-subtitle">Record incoming stock batches, supply categories, and sizes.</p>
        </div>
        <span className="badge badge-pine tabular">{metrics.donatedTotal} total donated</span>
      </header>

      {/* Add / Edit Donation Batch */}
      <article className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{editBatchId ? 'Edit Donation Batch' : 'Add Donation Batch'}</h3>
            <p className="card-subtitle">Each crate is tracked individually inside its collection centre.</p>
          </div>
          {editBatchId && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setEditBatchId(null);
                setBoatName('');
                setItemLabel('');
              }}
            >
              Cancel edit
            </button>
          )}
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field">
              <label>Crate / Batch Name</label>
              <input value={boatName} onChange={(e) => setBoatName(e.target.value)} placeholder="e.g. Crate C1" />
            </div>
            <div className="field">
              <label>Description (optional)</label>
              <input value={itemLabel} onChange={(e) => setItemLabel(e.target.value)} placeholder="Wool blankets" />
            </div>
            <div className="field">
              <label>Collection Centre</label>
              <select value={centreId} onChange={(e) => setCentreId(e.target.value)}>
                <option value="">Select centre…</option>
                {snapshot.centres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Supply Category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Select category…</option>
                {snapshot.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Size</label>
              <select value={sizeId} onChange={(e) => setSizeId(e.target.value)}>
                <option value="">Select size…</option>
                {snapshot.sizes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Quantity</label>
              <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <button
              type="button"
              className="btn btn-pine"
              disabled={!boatName.trim() || !centreId || !categoryId || !sizeId || Number(qty) < 1}
              onClick={() =>
                run(async () => {
                  if (editBatchId) {
                    await api.updateBatch(editBatchId, {
                      boat_name: boatName.trim(),
                      item_label: itemLabel.trim() || undefined,
                      centre_id: centreId,
                      category_id: categoryId,
                      size_id: sizeId,
                      total_qty: Number(qty),
                    });
                    setEditBatchId(null);
                  } else {
                    await api.createBatch({
                      boat_name: boatName.trim(),
                      item_label: itemLabel.trim() || undefined,
                      centre_id: centreId,
                      category_id: categoryId,
                      size_id: sizeId,
                      quantity: Number(qty),
                    });
                  }
                  setBoatName('');
                  setItemLabel('');
                }, editBatchId ? 'Batch updated' : 'Donation batch added')
              }
            >
              {editBatchId ? 'Update Batch' : 'Add Donation'}
            </button>
          </div>
        </div>
      </article>

      {/* Batches Table */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">All Donation Batches ({snapshot.batches.length})</h3>
        </div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          {snapshot.batches.length === 0 ? (
            <div className="empty-state">No donations recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Centre</th>
                    <th>Supply</th>
                    <th>Size</th>
                    <th className="num">Donated</th>
                    <th className="num">Available</th>
                    <th className="num">Reserved</th>
                    <th className="num">In Transit</th>
                    <th className="num">Delivered</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.batches.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{b.boat_name}</div>
                        {b.item_label && (
                          <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>{b.item_label}</div>
                        )}
                      </td>
                      <td>{metrics.centreMap.get(b.centre_id)?.name || b.centre_id}</td>
                      <td>{metrics.catMap.get(b.category_id)?.name || b.category_id}</td>
                      <td>{metrics.sizeMap.get(b.size_id)?.name || b.size_id}</td>
                      <td className="num">{b.total_qty}</td>
                      <td className="num" style={{ fontWeight: 600, color: 'var(--pine)' }}>
                        {b.available_qty}
                      </td>
                      <td className="num">{b.reserved_qty}</td>
                      <td className="num">{b.in_transit_qty}</td>
                      <td className="num">{b.delivered_qty}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              setEditBatchId(b.id);
                              setBoatName(b.boat_name);
                              setItemLabel(b.item_label || '');
                              setCentreId(b.centre_id);
                              setCategoryId(b.category_id);
                              setSizeId(b.size_id);
                              setQty(String(b.total_qty));
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => run(() => api.deleteBatch(b.id).then(() => {}), 'Batch deleted')}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </article>

      {/* Categories & Sizes */}
      <section className="home-grid">
        <article className="card col-6">
          <div className="card-header">
            <h3 className="card-title">Supply Categories ({snapshot.categories.length})</h3>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div className="field">
                <label>Name</label>
                <input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Blanket" />
              </div>
              <div className="field">
                <label>Unit</label>
                <input value={catUnit} onChange={(e) => setCatUnit(e.target.value)} placeholder="blankets" />
              </div>
              <button
                type="button"
                className="btn btn-pine"
                disabled={!catName.trim()}
                onClick={() =>
                  run(async () => {
                    if (editCatId) {
                      await api.updateCategory(editCatId, { name: catName.trim(), unit: catUnit.trim() || undefined });
                      setEditCatId(null);
                    } else {
                      await api.createCategory({ name: catName.trim(), unit: catUnit.trim() || undefined });
                    }
                    setCatName('');
                    setCatUnit('');
                  }, 'Category saved')
                }
              >
                {editCatId ? 'Update' : 'Add'}
              </button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  {snapshot.categories.map((c) => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 500 }}>{c.name}</td>
                      <td style={{ color: 'var(--ink-faint)' }}>{c.unit || '—'}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ marginRight: 6 }}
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
                          className="btn btn-sm btn-danger"
                          onClick={() => run(() => api.deleteCategory(c.id).then(() => {}), 'Category deleted')}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </article>

        <article className="card col-6">
          <div className="card-header">
            <h3 className="card-title">Sizes ({snapshot.sizes.length})</h3>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div className="field">
                <label>Size</label>
                <input value={sizeName} onChange={(e) => setSizeName(e.target.value)} placeholder="Adult" />
              </div>
              <div className="field">
                <label>Label</label>
                <input value={sizeLabel} onChange={(e) => setSizeLabel(e.target.value)} placeholder="Adult fit" />
              </div>
              <button
                type="button"
                className="btn btn-pine"
                disabled={!sizeName.trim()}
                onClick={() =>
                  run(async () => {
                    if (editSizeId) {
                      await api.updateSize(editSizeId, { name: sizeName.trim(), label: sizeLabel.trim() || undefined });
                      setEditSizeId(null);
                    } else {
                      await api.createSize({ name: sizeName.trim(), label: sizeLabel.trim() || undefined });
                    }
                    setSizeName('');
                    setSizeLabel('');
                  }, 'Size saved')
                }
              >
                {editSizeId ? 'Update' : 'Add'}
              </button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  {snapshot.sizes.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 500 }}>{s.name}</td>
                      <td style={{ color: 'var(--ink-faint)' }}>{s.label || '—'}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ marginRight: 6 }}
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
                          className="btn btn-sm btn-danger"
                          onClick={() => run(() => api.deleteSize(s.id).then(() => {}), 'Size deleted')}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </article>
      </section>
    </>
  );
}

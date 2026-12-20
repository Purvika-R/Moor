import { useMemo, useState } from 'react';
import type { HarbourSnapshot } from '../types';
import type { DashboardMetrics } from '../utils/metrics';

interface InventoryPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
}

export function InventoryPage({ snapshot, metrics }: InventoryPageProps) {
  const [centreFilter, setCentreFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const filteredBatches = useMemo(() => {
    return snapshot.batches.filter((b) => {
      if (centreFilter && b.centre_id !== centreFilter) return false;
      if (categoryFilter && b.category_id !== categoryFilter) return false;
      return true;
    });
  }, [snapshot.batches, centreFilter, categoryFilter]);

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Inventory</h2>
          <p className="page-subtitle">Live item totals verified against every collection centre.</p>
        </div>
        <span className={`badge ${metrics.conserved && metrics.totalsMatch ? 'badge-pine' : 'badge-amber'}`}>
          {metrics.conserved && metrics.totalsMatch ? 'Totals conserved & matched' : 'Check inventory totals'}
        </span>
      </header>

      {/* Top Inventory KPI Strip */}
      <section className="kpi-strip">
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <span className="kpi-label">Blankets in Stock</span>
          <span className="kpi-value tabular">{metrics.blanketsAvailable}</span>
          <span className="kpi-foot">Available to claim</span>
        </div>
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <span className="kpi-label">Jackets in Stock</span>
          <span className="kpi-value tabular">{metrics.jacketsAvailable}</span>
          <span className="kpi-foot">Available to claim</span>
        </div>
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <span className="kpi-label">Total Available</span>
          <span className="kpi-value tabular">{metrics.itemsInStock}</span>
          <span className="kpi-foot">Sum of centres: {metrics.centreCountsSum}</span>
        </div>
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <span className="kpi-label">Reserved + In Transit</span>
          <span className="kpi-value tabular">{metrics.reservedTotal + metrics.inTransitTotal}</span>
          <span className="kpi-foot">Res: {metrics.reservedTotal} · Transit: {metrics.inTransitTotal}</span>
        </div>
        <div className="kpi-card" style={{ cursor: 'default' }}>
          <span className="kpi-label">Delivered</span>
          <span className="kpi-value tabular">{metrics.deliveredTotal}</span>
          <span className="kpi-foot">Of {metrics.donatedTotal} donated</span>
        </div>
      </section>

      <div className={`notice ${metrics.totalsMatch ? 'notice-pine' : 'notice-amber'}`}>
        <strong>Balance check:</strong> Blankets ({metrics.blanketsAvailable}) + Jackets ({metrics.jacketsAvailable})
        {metrics.otherAvailable > 0 ? ` + Other (${metrics.otherAvailable})` : ''} ={' '}
        <strong>{metrics.itemsInStock}</strong> · Sum of centre counts ={' '}
        <strong>{metrics.centreCountsSum}</strong> · Conservation: Donated ({metrics.donatedTotal}) = Available (
        {metrics.itemsInStock}) + Reserved ({metrics.reservedTotal}) + In Transit ({metrics.inTransitTotal}) +
        Delivered ({metrics.deliveredTotal})
      </div>

      {/* Breakdown by Collection Centre */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">Stock by Collection Centre</h3>
        </div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          {metrics.centreSummaries.length === 0 ? (
            <div className="empty-state">No collection centres yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Centre</th>
                    <th className="num">Batches</th>
                    <th className="num">Blankets</th>
                    <th className="num">Jackets</th>
                    {metrics.otherAvailable > 0 && <th className="num">Other</th>}
                    <th className="num">Available Total</th>
                    <th className="num">Donated</th>
                    <th className="num">Delivered</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.centreSummaries.map((cs) => (
                    <tr key={cs.centre.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{cs.centre.name}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                          {cs.centre.location || cs.centre.pier_code || '—'}
                        </div>
                      </td>
                      <td className="num">{cs.batchCount}</td>
                      <td className="num">{cs.blankets}</td>
                      <td className="num">{cs.jackets}</td>
                      {metrics.otherAvailable > 0 && <td className="num">{cs.other}</td>}
                      <td className="num" style={{ fontWeight: 600, color: 'var(--pine)' }}>
                        {cs.available}
                      </td>
                      <td className="num">{cs.donated}</td>
                      <td className="num">{cs.delivered}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 600, background: 'rgba(245, 240, 229, 0.5)' }}>
                    <td>Total</td>
                    <td className="num">{snapshot.batches.length}</td>
                    <td className="num">{metrics.blanketsAvailable}</td>
                    <td className="num">{metrics.jacketsAvailable}</td>
                    {metrics.otherAvailable > 0 && <td className="num">{metrics.otherAvailable}</td>}
                    <td className="num" style={{ color: 'var(--pine)' }}>{metrics.centreCountsSum}</td>
                    <td className="num">{metrics.donatedTotal}</td>
                    <td className="num">{metrics.deliveredTotal}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </article>

      {/* Filterable Stock Ledger */}
      <article className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <h3 className="card-title">Crate-Level Stock ({filteredBatches.length})</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              value={centreFilter}
              onChange={(e) => setCentreFilter(e.target.value)}
              style={{
                padding: '5px 9px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: '#fffdf8',
                fontSize: '0.8rem',
              }}
            >
              <option value="">All centres</option>
              {snapshot.centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{
                padding: '5px 9px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: '#fffdf8',
                fontSize: '0.8rem',
              }}
            >
              <option value="">All supplies</option>
              {snapshot.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          {filteredBatches.length === 0 ? (
            <div className="empty-state">No crates match the current filters.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Crate</th>
                    <th>Centre</th>
                    <th>Category</th>
                    <th>Size</th>
                    <th className="num">Available</th>
                    <th className="num">Reserved</th>
                    <th className="num">In Transit</th>
                    <th className="num">Delivered</th>
                    <th className="num">Donated</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.map((b) => (
                    <tr key={b.id}>
                      <td style={{ fontWeight: 500 }}>{b.boat_name}</td>
                      <td>{metrics.centreMap.get(b.centre_id)?.name || b.centre_id}</td>
                      <td>{metrics.catMap.get(b.category_id)?.name || b.category_id}</td>
                      <td>{metrics.sizeMap.get(b.size_id)?.name || b.size_id}</td>
                      <td className="num" style={{ fontWeight: 600, color: 'var(--pine)' }}>{b.available_qty}</td>
                      <td className="num">{b.reserved_qty}</td>
                      <td className="num">{b.in_transit_qty}</td>
                      <td className="num">{b.delivered_qty}</td>
                      <td className="num">{b.total_qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </article>
    </>
  );
}

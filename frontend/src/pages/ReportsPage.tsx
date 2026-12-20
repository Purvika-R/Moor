import { useState } from 'react';
import type { HarbourSnapshot } from '../types';
import { formatClaimStatus, formatDateTimeShort, getClaimStatusTone, type DashboardMetrics } from '../utils/metrics';

interface ReportsPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
}

type ReportTab = 'inventory' | 'deliveries' | 'requests' | 'volunteers';

export function ReportsPage({ snapshot, metrics }: ReportsPageProps) {
  const [tab, setTab] = useState<ReportTab>('inventory');

  const deliveryCompletionPct =
    snapshot.claims.length > 0 ? Math.round((metrics.deliveredCount / snapshot.claims.length) * 100) : 0;

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Reports</h2>
          <p className="page-subtitle">Inventory conservation, deliveries, shelter requests, and volunteer activity.</p>
        </div>

        <div className="segmented" role="tablist" aria-label="Report sections">
          <button type="button" className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}>
            Inventory
          </button>
          <button type="button" className={tab === 'deliveries' ? 'active' : ''} onClick={() => setTab('deliveries')}>
            Deliveries
          </button>
          <button type="button" className={tab === 'requests' ? 'active' : ''} onClick={() => setTab('requests')}>
            Requests
          </button>
          <button type="button" className={tab === 'volunteers' ? 'active' : ''} onClick={() => setTab('volunteers')}>
            Volunteer Activity
          </button>
        </div>
      </header>

      {/* INVENTORY REPORT */}
      {tab === 'inventory' && (
        <>
          <div className={`notice ${metrics.conserved && metrics.totalsMatch ? 'notice-pine' : 'notice-amber'}`}>
            <strong>Conservation equation:</strong> Donated ({metrics.donatedTotal}) = Remaining ({metrics.itemsInStock}
            ) + Reserved ({metrics.reservedTotal}) + In Transit ({metrics.inTransitTotal}) + Delivered (
            {metrics.deliveredTotal}) · Blankets ({metrics.blanketsAvailable}) + Jackets ({metrics.jacketsAvailable})
            {metrics.otherAvailable > 0 ? ` + Other (${metrics.otherAvailable})` : ''} = Sum of centres (
            {metrics.centreCountsSum})
          </div>

          <article className="card">
            <div className="card-header">
              <h3 className="card-title">Inventory Report by Crate</h3>
              <span className={`badge ${metrics.conserved ? 'badge-pine' : 'badge-amber'}`}>
                {metrics.conserved ? 'Balanced' : 'Check totals'}
              </span>
            </div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {snapshot.batches.length === 0 ? (
                <div className="empty-state">No donation batches yet.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Crate</th>
                        <th>Centre</th>
                        <th>Supply</th>
                        <th className="num">Donated</th>
                        <th className="num">Remaining</th>
                        <th className="num">Reserved</th>
                        <th className="num">In Transit</th>
                        <th className="num">Delivered</th>
                        <th>Check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.batches.map((b) => {
                        const balanced =
                          b.total_qty === b.available_qty + b.reserved_qty + b.in_transit_qty + b.delivered_qty;
                        return (
                          <tr key={b.id}>
                            <td style={{ fontWeight: 500 }}>{b.boat_name}</td>
                            <td>{metrics.centreMap.get(b.centre_id)?.name || b.centre_id}</td>
                            <td>
                              {metrics.catMap.get(b.category_id)?.name || b.category_id} ·{' '}
                              {metrics.sizeMap.get(b.size_id)?.name || b.size_id}
                            </td>
                            <td className="num">{b.total_qty}</td>
                            <td className="num">{b.available_qty}</td>
                            <td className="num">{b.reserved_qty}</td>
                            <td className="num">{b.in_transit_qty}</td>
                            <td className="num">{b.delivered_qty}</td>
                            <td>
                              <span className={`badge ${balanced ? 'badge-pine' : 'badge-amber'}`}>
                                {balanced ? 'OK' : 'Check'}
                              </span>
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
      )}

      {/* DELIVERIES REPORT */}
      {tab === 'deliveries' && (
        <>
          <section className="kpi-strip">
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <span className="kpi-label">Pending / Reserved</span>
              <span className="kpi-value tabular">{metrics.pendingCount}</span>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <span className="kpi-label">Collected</span>
              <span className="kpi-value tabular">{metrics.collectedCount}</span>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <span className="kpi-label">Out for Delivery</span>
              <span className="kpi-value tabular">{metrics.outForDeliveryCount}</span>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <span className="kpi-label">Delivered</span>
              <span className="kpi-value tabular">{metrics.deliveredCount}</span>
              <span className="kpi-foot">{deliveryCompletionPct}% completion rate</span>
            </div>
            <div className="kpi-card" style={{ cursor: 'default' }}>
              <span className="kpi-label">Cancelled / Expired</span>
              <span className="kpi-value tabular">{metrics.cancelledCount}</span>
              <span className="kpi-foot">{metrics.expiredCount} expired</span>
            </div>
          </section>

          <article className="card">
            <div className="card-header">
              <h3 className="card-title">Recent Delivery Log</h3>
            </div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {snapshot.claims.length === 0 ? (
                <div className="empty-state">No delivery records yet.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Volunteer</th>
                        <th>Route</th>
                        <th className="num">Qty</th>
                        <th>Status</th>
                        <th>Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.claims.map((c) => (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 500 }}>{metrics.volMap.get(c.volunteer_id)?.name || c.volunteer_id}</td>
                          <td>
                            {metrics.centreMap.get(c.centre_id)?.name || c.centre_id} →{' '}
                            {metrics.shelterMap.get(c.shelter_id)?.name || c.shelter_id}
                          </td>
                          <td className="num">{c.quantity}</td>
                          <td>
                            <span className={`badge badge-${getClaimStatusTone(c.status, c.is_expired)}`}>
                              {formatClaimStatus(c.status, c.is_expired)}
                            </span>
                          </td>
                          <td className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-mid)' }}>
                            {formatDateTimeShort(c.delivered_at_ms ?? c.updated_at_ms ?? c.created_at_ms)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </article>
        </>
      )}

      {/* REQUESTS REPORT */}
      {tab === 'requests' && (
        <>
          <article className="card">
            <div className="card-header">
              <h3 className="card-title">Shelter Request Fulfillment</h3>
              <span className="badge badge-neutral tabular">{metrics.totalItemsNeeded} total items needed</span>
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
                        <th className="num">On Hand</th>
                        <th className="num">Target</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.shelterRequests.map((sr) => (
                        <tr key={sr.shelter.id}>
                          <td style={{ fontWeight: 500 }}>{sr.shelter.name}</td>
                          <td className="num">{sr.blanketsNeeded}</td>
                          <td className="num">{sr.jacketsNeeded}</td>
                          <td className="num">{sr.totalStock}</td>
                          <td className="num">{sr.totalThreshold}</td>
                          <td>
                            <span className={`badge ${sr.status === 'Approved' ? 'badge-pine' : 'badge-amber'}`}>
                              {sr.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </article>

          <article className="card">
            <div className="card-header">
              <h3 className="card-title">Low-Stock SNS Alerts ({snapshot.alerts.length})</h3>
            </div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
              {snapshot.alerts.length === 0 ? (
                <div className="empty-state">No SNS alerts triggered yet.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Shelter</th>
                        <th>Item</th>
                        <th className="num">Stock</th>
                        <th className="num">Threshold</th>
                        <th className="num">Deficit</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.alerts.map((a) => (
                        <tr key={a.id}>
                          <td style={{ fontWeight: 500 }}>{a.shelter_name}</td>
                          <td>
                            {a.category_name} · {a.size_name}
                          </td>
                          <td className="num">{a.current_stock}</td>
                          <td className="num">{a.threshold}</td>
                          <td className="num" style={{ color: 'var(--amber-deep)', fontWeight: 600 }}>
                            {a.deficit}
                          </td>
                          <td className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-mid)' }}>
                            {formatDateTimeShort(a.created_at_ms)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </article>
        </>
      )}

      {/* VOLUNTEER ACTIVITY REPORT */}
      {tab === 'volunteers' && (
        <article className="card">
          <div className="card-header">
            <h3 className="card-title">Volunteer Activity Report</h3>
            <span className="badge badge-pine tabular">{metrics.activeVolunteersCount} active</span>
          </div>
          <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
            {metrics.volunteerActivity.length === 0 ? (
              <div className="empty-state">No volunteers registered yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Volunteer</th>
                      <th>Status</th>
                      <th className="num">Active Claims</th>
                      <th className="num">Items In Progress</th>
                      <th className="num">Deliveries Completed</th>
                      <th className="num">Items Delivered</th>
                      <th className="num">Cancelled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.volunteerActivity.map((row) => (
                      <tr key={row.volunteer.id}>
                        <td style={{ fontWeight: 500 }}>{row.volunteer.name}</td>
                        <td>
                          <span className={`badge ${row.volunteer.active ? 'badge-pine' : 'badge-muted'}`}>
                            {row.volunteer.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="num">{row.activeClaims}</td>
                        <td className="num">{row.totalItemsActive}</td>
                        <td className="num">{row.deliveredClaims}</td>
                        <td className="num" style={{ fontWeight: 600, color: 'var(--pine)' }}>
                          {row.totalItemsDelivered}
                        </td>
                        <td className="num">{row.cancelledClaims}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </article>
      )}
    </>
  );
}

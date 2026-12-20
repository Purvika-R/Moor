import { IconImage, IconRefresh } from '../components/Icons';
import { SupplyMap } from '../components/SupplyMap';
import type { HarbourSnapshot } from '../types';
import {
  formatClaimStatus,
  formatTimeShort,
  getClaimStatusTone,
  type DashboardMetrics,
  type NavPage,
} from '../utils/metrics';

interface HomePageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  onNavigate: (page: NavPage) => void;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
}

export function HomePage({ snapshot, metrics, onNavigate, onRefresh, onOpenSettings }: HomePageProps) {
  const denom = Math.max(1, metrics.itemsInStock);
  const blanketsPct = Math.round((metrics.blanketsAvailable / denom) * 100);
  const jacketsPct = Math.round((metrics.jacketsAvailable / denom) * 100);

  const assignmentClaims = snapshot.claims.slice(0, 6);
  const activeDeliveryTotal =
    metrics.collectedCount + metrics.outForDeliveryCount + metrics.deliveredCount;

  const deliveryRate =
    snapshot.claims.length > 0
      ? Math.round((metrics.deliveredCount / snapshot.claims.length) * 100)
      : 0;

  return (
    <>
      {/* Header with placeholder image slot */}
      <header className="page-header">
        <div className="page-header-left">
          <h2 className="page-title">Operations Overview</h2>
          <p className="page-subtitle">
            {snapshot.settings.harbour_name
              ? `${snapshot.settings.harbour_name} · Live stock, shelter needs, and delivery tracking`
              : 'Live stock, shelter needs, and delivery tracking'}
          </p>
        </div>

        <div className="page-header-right">
          {/* Placeholder image slot for header illustration */}
          <div className="header-illustration-slot" data-placeholder="header-illustration">
            <IconImage width={18} height={18} />
            <div>
              <strong>Header illustration</strong>
              <span>Placeholder slot (210×58)</span>
            </div>
          </div>

          {!snapshot.settings.reservation_expiry_seconds && (
            <button type="button" className="btn btn-amber" onClick={onOpenSettings}>
              Set hold window
            </button>
          )}
          <button type="button" className="btn" onClick={() => onRefresh()}>
            <IconRefresh width={15} height={15} />
            Refresh
          </button>
        </div>
      </header>

      {/* Top KPI Strip (all live from database) */}
      <section className="kpi-strip" aria-label="Key metrics">
        <button type="button" className="kpi-card" onClick={() => onNavigate('locations')}>
          <span className="kpi-label">Collection Centres</span>
          <span className="kpi-value tabular">{metrics.centresCount}</span>
          <span className="kpi-foot">Active intake depots</span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate('requests')}>
          <span className="kpi-label">Shelters</span>
          <span className="kpi-value tabular">{metrics.sheltersCount}</span>
          <span className="kpi-foot">{metrics.pendingRequestsCount} pending request{metrics.pendingRequestsCount === 1 ? '' : 's'}</span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate('inventory')}>
          <span className="kpi-label">Items in Stock</span>
          <span className="kpi-value tabular">{metrics.itemsInStock}</span>
          <span className="kpi-foot">
            B:{metrics.blanketsAvailable} · J:{metrics.jacketsAvailable}
            {metrics.otherAvailable > 0 ? ` · O:${metrics.otherAvailable}` : ''}
          </span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate('volunteers')}>
          <span className="kpi-label">Active Volunteers</span>
          <span className="kpi-value tabular">{metrics.activeVolunteersCount}</span>
          <span className="kpi-foot">{snapshot.volunteers.length} total registered</span>
        </button>

        <button type="button" className="kpi-card" onClick={() => onNavigate('deliveries')}>
          <span className="kpi-label">Deliveries Today</span>
          <span className="kpi-value tabular">{metrics.deliveriesToday}</span>
          <span className="kpi-foot">{metrics.deliveredCount} delivered all-time</span>
        </button>
      </section>

      {/* Home Grid */}
      <section className="home-grid">
        {/* 1. Live Inventory */}
        <article className="card col-5">
          <div className="card-header">
            <div>
              <h3 className="card-title">Live Inventory</h3>
              <p className="card-subtitle">Available blankets and jackets ready for claim</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('inventory')}>
              Open
            </button>
          </div>
          <div className="card-body">
            <div className="inv-stat-grid">
              <div className="inv-stat-box">
                <span className="label">Blankets</span>
                <span className="value tabular">{metrics.blanketsAvailable}</span>
                <span style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                  {blanketsPct}% of available stock
                </span>
              </div>
              <div className="inv-stat-box">
                <span className="label">Jackets</span>
                <span className="value tabular">{metrics.jacketsAvailable}</span>
                <span style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                  {jacketsPct}% of available stock
                </span>
              </div>
            </div>

            {metrics.otherAvailable > 0 && (
              <div className="notice">
                Other supplies in stock: <strong className="tabular">{metrics.otherAvailable}</strong>
              </div>
            )}

            <div className="progress-track" aria-label="Stock proportion">
              <div className="progress-fill-pine" style={{ width: `${blanketsPct}%` }} />
              <div className="progress-fill-amber" style={{ width: `${jacketsPct}%` }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--ink-mid)', flexWrap: 'wrap', gap: 6 }}>
              <span>
                Donated: <strong className="tabular">{metrics.donatedTotal}</strong>
              </span>
              <span>
                Reserved: <strong className="tabular">{metrics.reservedTotal}</strong>
              </span>
              <span>
                In transit: <strong className="tabular">{metrics.inTransitTotal}</strong>
              </span>
              <span>
                Delivered: <strong className="tabular">{metrics.deliveredTotal}</strong>
              </span>
            </div>
          </div>
          <div className="card-footer">
            <span className="tabular">
              Blankets ({metrics.blanketsAvailable}) + Jackets ({metrics.jacketsAvailable})
              {metrics.otherAvailable > 0 ? ` + Other (${metrics.otherAvailable})` : ''} ={' '}
              <strong>{metrics.itemsInStock}</strong>
            </span>
            <span className={`badge ${metrics.totalsMatch ? 'badge-pine' : 'badge-amber'}`}>
              {metrics.totalsMatch ? 'Matches centres sum' : 'Check totals'}
            </span>
          </div>
        </article>

        {/* 2. Supply Availability Map */}
        <article className="card col-7">
          <div className="card-header">
            <div>
              <h3 className="card-title">Supply Availability</h3>
              <p className="card-subtitle">Live counts by collection centre or shelter</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('locations')}>
              Locations
            </button>
          </div>
          <div className="card-body">
            <SupplyMap metrics={metrics} height={240} />
          </div>
          <div className="card-footer">
            <span className="tabular">
              Sum of centre counts: <strong>{metrics.centreCountsSum}</strong>
            </span>
            <span className={`badge ${metrics.totalsMatch ? 'badge-pine' : 'badge-amber'}`}>
              {metrics.totalsMatch ? 'Balanced' : 'Mismatch'}
            </span>
          </div>
        </article>

        {/* 3. Shelter Requests */}
        <article className="card col-6">
          <div className="card-header">
            <div>
              <h3 className="card-title">Shelter Requests</h3>
              <p className="card-subtitle">Blankets and jackets needed per shelter</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('requests')}>
              Manage
            </button>
          </div>
          <div className="card-body" style={{ paddingTop: 8, paddingBottom: 8 }}>
            {metrics.shelterRequests.length === 0 ? (
              <div className="empty-state">No shelters registered yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Shelter</th>
                      <th className="num">Blankets</th>
                      <th className="num">Jackets</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.shelterRequests.map((row) => (
                      <tr key={row.shelter.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{row.shelter.name}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                            {row.statusReason}
                          </div>
                        </td>
                        <td className="num">{row.blanketsNeeded}</td>
                        <td className="num">{row.jacketsNeeded}</td>
                        <td>
                          <span className={`badge ${row.status === 'Approved' ? 'badge-pine' : 'badge-amber'}`}>
                            {row.status}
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

        {/* 4. Volunteer Assignments */}
        <article className="card col-6">
          <div className="card-header">
            <div>
              <h3 className="card-title">Volunteer Assignments</h3>
              <p className="card-subtitle">Who is collecting from each centre and delivering to shelters</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('deliveries')}>
              Deliveries
            </button>
          </div>
          <div className="card-body" style={{ paddingTop: 8, paddingBottom: 8 }}>
            {assignmentClaims.length === 0 ? (
              <div className="empty-state">No volunteer assignments yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Volunteer</th>
                      <th>Collect From</th>
                      <th>Deliver To</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignmentClaims.map((c) => {
                      const vol = metrics.volMap.get(c.volunteer_id);
                      const centre = metrics.centreMap.get(c.centre_id);
                      const shelter = metrics.shelterMap.get(c.shelter_id);
                      const tone = getClaimStatusTone(c.status, c.is_expired);
                      return (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 500 }}>{vol?.name || c.volunteer_id}</td>
                          <td>{centre?.name || c.centre_id}</td>
                          <td>{shelter?.name || c.shelter_id}</td>
                          <td>
                            <span className={`badge badge-${tone}`}>
                              {formatClaimStatus(c.status, c.is_expired)}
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

        {/* 5. Deliveries Live Tracking */}
        <article className="card col-7">
          <div className="card-header">
            <div>
              <h3 className="card-title">Deliveries Live Tracking</h3>
              <p className="card-subtitle">Real-time progression from pickup through shelter drop-off</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('deliveries')}>
              Track all
            </button>
          </div>
          <div className="card-body">
            <div className="timeline-steps">
              <div className="timeline-step">
                <div className="timeline-step-head">
                  <span className={`timeline-dot ${metrics.collectedCount > 0 ? 'active-amber' : ''}`} />
                  Collected
                </div>
                <div className="timeline-count tabular">{metrics.collectedCount}</div>
                <div className="timeline-meta">
                  Latest: {formatTimeShort(metrics.latestCollectedAtMs)}
                </div>
              </div>

              <div className="timeline-step">
                <div className="timeline-step-head">
                  <span className={`timeline-dot ${metrics.outForDeliveryCount > 0 ? 'active-amber' : ''}`} />
                  Out for Delivery
                </div>
                <div className="timeline-count tabular">{metrics.outForDeliveryCount}</div>
                <div className="timeline-meta">
                  Latest: {formatTimeShort(metrics.latestOutForDeliveryAtMs)}
                </div>
              </div>

              <div className="timeline-step">
                <div className="timeline-step-head">
                  <span className={`timeline-dot ${metrics.deliveredCount > 0 ? 'active-pine' : ''}`} />
                  Delivered
                </div>
                <div className="timeline-count tabular">{metrics.deliveredCount}</div>
                <div className="timeline-meta">
                  Latest: {formatTimeShort(metrics.latestDeliveredAtMs)}
                </div>
              </div>
            </div>

            <div className="notice" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>
                Pending / Reserved: <strong className="tabular">{metrics.pendingCount}</strong> · Assigned:{' '}
                <strong className="tabular">{metrics.assignedCount}</strong>
              </span>
              <span>
                Cancelled: <strong className="tabular">{metrics.cancelledCount}</strong>
                {metrics.expiredCount > 0 ? ` (${metrics.expiredCount} expired)` : ''}
              </span>
            </div>
          </div>
          <div className="card-footer">
            <span className="tabular">Tracked in timeline: {activeDeliveryTotal}</span>
            <span>All values read directly from claims ledger</span>
          </div>
        </article>

        {/* 6. Reports Summary */}
        <article className="card col-5">
          <div className="card-header">
            <div>
              <h3 className="card-title">Reports</h3>
              <p className="card-subtitle">Operational summaries across every module</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onNavigate('reports')}>
              Full reports
            </button>
          </div>
          <div className="card-body">
            <div className="report-mini-grid">
              <button type="button" className="report-mini-tile" onClick={() => onNavigate('reports')}>
                <span className="r-title">Inventory</span>
                <span className="r-value tabular">{metrics.donatedTotal}</span>
                <span className="r-meta">{metrics.conserved ? 'Totals conserved' : 'Check totals'}</span>
              </button>

              <button type="button" className="report-mini-tile" onClick={() => onNavigate('reports')}>
                <span className="r-title">Deliveries</span>
                <span className="r-value tabular">{deliveryRate}%</span>
                <span className="r-meta">{metrics.deliveredCount} of {snapshot.claims.length} claims</span>
              </button>

              <button type="button" className="report-mini-tile" onClick={() => onNavigate('reports')}>
                <span className="r-title">Requests</span>
                <span className="r-value tabular">{metrics.totalItemsNeeded}</span>
                <span className="r-meta">{metrics.pendingRequestsCount} pending shelters</span>
              </button>

              <button type="button" className="report-mini-tile" onClick={() => onNavigate('reports')}>
                <span className="r-title">Volunteer Activity</span>
                <span className="r-value tabular">{metrics.activeVolunteersCount}</span>
                <span className="r-meta">active · {metrics.deliveredTotal} items moved</span>
              </button>
            </div>
          </div>
        </article>
      </section>
    </>
  );
}

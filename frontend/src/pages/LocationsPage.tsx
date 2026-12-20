import { useState } from 'react';
import { ApiError, api } from '../api';
import { SupplyMap } from '../components/SupplyMap';
import type { HarbourSnapshot } from '../types';
import type { DashboardMetrics } from '../utils/metrics';

interface LocationsPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function LocationsPage({ snapshot, metrics, onChanged, onNotify }: LocationsPageProps) {
  const [mapMode, setMapMode] = useState<'centres' | 'shelters'>('centres');

  // Collection Centre form
  const [editCentreId, setEditCentreId] = useState<string | null>(null);
  const [centreName, setCentreName] = useState('');
  const [centreLocation, setCentreLocation] = useState('');
  const [centreCode, setCentreCode] = useState('');

  // Shelter form (basic location info — preserves existing thresholds/stock)
  const [editShelterId, setEditShelterId] = useState<string | null>(null);
  const [shelterName, setShelterName] = useState('');
  const [shelterLocation, setShelterLocation] = useState('');
  const [shelterCode, setShelterCode] = useState('');
  const [shelterCapacity, setShelterCapacity] = useState('');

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
          <h2 className="page-title">Locations</h2>
          <p className="page-subtitle">Interactive map and directory of collection centres and shelters.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <span className="badge badge-pine tabular">{metrics.centresCount} Centres</span>
          <span className="badge badge-amber tabular">{metrics.sheltersCount} Shelters</span>
        </div>
      </header>

      {/* Large Switchable Map */}
      <article className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Supply Availability Map</h3>
            <p className="card-subtitle">Switch between live centre item counts and shelter stock/needs.</p>
          </div>
        </div>
        <div className="card-body">
          <SupplyMap metrics={metrics} height={320} mode={mapMode} onModeChange={setMapMode} />
        </div>
        <div className="card-footer">
          <span className="tabular">
            Sum of centre counts: <strong>{metrics.centreCountsSum}</strong> (Blankets:{' '}
            {metrics.blanketsAvailable} + Jackets: {metrics.jacketsAvailable}
            {metrics.otherAvailable > 0 ? ` + Other: ${metrics.otherAvailable}` : ''})
          </span>
          <span className={`badge ${metrics.totalsMatch ? 'badge-pine' : 'badge-amber'}`}>
            {metrics.totalsMatch ? 'Totals match' : 'Mismatch'}
          </span>
        </div>
      </article>

      {/* Centres & Shelters Directory */}
      <section className="home-grid">
        {/* Collection Centres */}
        <article className="card col-6">
          <div className="card-header">
            <h3 className="card-title">Collection Centres ({snapshot.centres.length})</h3>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div className="field">
                <label>Name</label>
                <input value={centreName} onChange={(e) => setCentreName(e.target.value)} placeholder="North Pier Depot" />
              </div>
              <div className="field">
                <label>Address / Wing</label>
                <input value={centreLocation} onChange={(e) => setCentreLocation(e.target.value)} placeholder="Warehouse 4" />
              </div>
              <div className="field">
                <label>Code</label>
                <input value={centreCode} onChange={(e) => setCentreCode(e.target.value)} placeholder="ROOM-N1" />
              </div>
              <button
                type="button"
                className="btn btn-pine"
                disabled={!centreName.trim()}
                onClick={() =>
                  run(async () => {
                    const payload = {
                      name: centreName.trim(),
                      location: centreLocation.trim() || undefined,
                      pier_code: centreCode.trim() || undefined,
                    };
                    if (editCentreId) {
                      await api.updateCentre(editCentreId, payload);
                      setEditCentreId(null);
                    } else {
                      await api.createCentre(payload);
                    }
                    setCentreName('');
                    setCentreLocation('');
                    setCentreCode('');
                  }, 'Collection centre saved')
                }
              >
                {editCentreId ? 'Update' : 'Add Centre'}
              </button>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Centre</th>
                    <th className="num">In Stock</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.centreSummaries.map((cs) => (
                    <tr key={cs.centre.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{cs.centre.name}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                          {[cs.centre.location, cs.centre.pier_code].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="num" style={{ fontWeight: 600, color: 'var(--pine)' }}>
                        {cs.available}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              setEditCentreId(cs.centre.id);
                              setCentreName(cs.centre.name);
                              setCentreLocation(cs.centre.location || '');
                              setCentreCode(cs.centre.pier_code || '');
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => run(() => api.deleteCentre(cs.centre.id).then(() => {}), 'Centre deleted')}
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
          </div>
        </article>

        {/* Shelters */}
        <article className="card col-6">
          <div className="card-header">
            <h3 className="card-title">Shelters ({snapshot.shelters.length})</h3>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <div className="field">
                <label>Name</label>
                <input value={shelterName} onChange={(e) => setShelterName(e.target.value)} placeholder="Lantern House" />
              </div>
              <div className="field">
                <label>Address / Wing</label>
                <input value={shelterLocation} onChange={(e) => setShelterLocation(e.target.value)} placeholder="South Wing" />
              </div>
              <div className="field">
                <label>Code</label>
                <input value={shelterCode} onChange={(e) => setShelterCode(e.target.value)} placeholder="ROOM-02" />
              </div>
              <div className="field">
                <label>Capacity</label>
                <input
                  type="number"
                  min={0}
                  value={shelterCapacity}
                  onChange={(e) => setShelterCapacity(e.target.value)}
                  placeholder="60"
                />
              </div>
              <button
                type="button"
                className="btn btn-pine"
                disabled={!shelterName.trim()}
                onClick={() =>
                  run(async () => {
                    const existing = editShelterId ? metrics.shelterMap.get(editShelterId) : undefined;
                    const payload = {
                      name: shelterName.trim(),
                      location: shelterLocation.trim() || undefined,
                      berth_code: shelterCode.trim() || undefined,
                      capacity: shelterCapacity ? Number(shelterCapacity) : undefined,
                      thresholds: existing?.thresholds ?? {},
                      stock: existing?.stock ?? {},
                    };
                    if (editShelterId) {
                      await api.updateShelter(editShelterId, payload);
                      setEditShelterId(null);
                    } else {
                      await api.createShelter(payload);
                    }
                    setShelterName('');
                    setShelterLocation('');
                    setShelterCode('');
                    setShelterCapacity('');
                  }, 'Shelter saved')
                }
              >
                {editShelterId ? 'Update' : 'Add Shelter'}
              </button>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shelter</th>
                    <th className="num">On Hand</th>
                    <th className="num">Needed</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.shelterRequests.map((sr) => (
                    <tr key={sr.shelter.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{sr.shelter.name}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
                          {[sr.shelter.location, sr.shelter.berth_code].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="num">{sr.totalStock}</td>
                      <td className="num" style={{ fontWeight: 600, color: sr.totalNeeded > 0 ? 'var(--amber-deep)' : 'var(--pine)' }}>
                        {sr.totalNeeded}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => {
                              setEditShelterId(sr.shelter.id);
                              setShelterName(sr.shelter.name);
                              setShelterLocation(sr.shelter.location || '');
                              setShelterCode(sr.shelter.berth_code || '');
                              setShelterCapacity(sr.shelter.capacity ? String(sr.shelter.capacity) : '');
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => run(() => api.deleteShelter(sr.shelter.id).then(() => {}), 'Shelter deleted')}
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
          </div>
        </article>
      </section>
    </>
  );
}

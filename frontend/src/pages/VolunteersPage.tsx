import { useState } from 'react';
import { ApiError, api } from '../api';
import type { HarbourSnapshot } from '../types';
import type { DashboardMetrics, NavPage } from '../utils/metrics';

interface VolunteersPageProps {
  snapshot: HarbourSnapshot;
  metrics: DashboardMetrics;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
  onNavigate: (page: NavPage) => void;
}

export function VolunteersPage({ snapshot, metrics, onChanged, onNotify, onNavigate }: VolunteersPageProps) {
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [callSign, setCallSign] = useState('');
  const [contact, setContact] = useState('');
  const [protocol, setProtocol] = useState('email');
  const [subscribe, setSubscribe] = useState(false);
  const [active, setActive] = useState(true);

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
          <h2 className="page-title">Volunteers</h2>
          <p className="page-subtitle">Manage registered volunteers, SNS alert subscriptions, and activity.</p>
        </div>
        <button type="button" className="btn btn-amber" onClick={() => onNavigate('deliveries')}>
          Open Race Two Tags
        </button>
      </header>

      {/* Add / Edit Volunteer */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">{editId ? 'Edit Volunteer' : 'Add Volunteer'}</h3>
          {editId && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setEditId(null);
                setName('');
                setCallSign('');
                setContact('');
                setSubscribe(false);
                setActive(true);
              }}
            >
              Cancel
            </button>
          )}
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field">
              <label>Full Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Maren Solberg" />
            </div>
            <div className="field">
              <label>Call Sign</label>
              <input value={callSign} onChange={(e) => setCallSign(e.target.value)} placeholder="VOL-01" />
            </div>
            <div className="field">
              <label>Contact</label>
              <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="maren@example.org" />
            </div>
            <div className="field">
              <label>Alert Channel</label>
              <select value={protocol} onChange={(e) => setProtocol(e.target.value)}>
                <option value="email">email</option>
                <option value="sms">sms</option>
                <option value="https">https</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', paddingBottom: 8 }}>
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Active
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', paddingBottom: 8 }}>
              <input type="checkbox" checked={subscribe} onChange={(e) => setSubscribe(e.target.checked)} />
              SNS Alerts
            </label>
            <button
              type="button"
              className="btn btn-pine"
              disabled={!name.trim()}
              onClick={() =>
                run(async () => {
                  const payload = {
                    name: name.trim(),
                    call_sign: callSign.trim() || undefined,
                    contact: contact.trim() || undefined,
                    sns_protocol: protocol,
                    subscribe_sns: subscribe,
                    active,
                  };
                  if (editId) {
                    await api.updateVolunteer(editId, payload);
                    setEditId(null);
                  } else {
                    await api.createVolunteer(payload);
                  }
                  setName('');
                  setCallSign('');
                  setContact('');
                  setSubscribe(false);
                  setActive(true);
                }, 'Volunteer saved')
              }
            >
              {editId ? 'Update' : 'Add Volunteer'}
            </button>
          </div>
        </div>
      </article>

      {/* Roster & Activity */}
      <article className="card">
        <div className="card-header">
          <h3 className="card-title">Volunteer Roster ({snapshot.volunteers.length})</h3>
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
                    <th>Contact</th>
                    <th>Status</th>
                    <th>SNS</th>
                    <th className="num">Active Claims</th>
                    <th className="num">Delivered</th>
                    <th className="num">Items Moved</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.volunteerActivity.map((row) => {
                    const v = row.volunteer;
                    return (
                      <tr key={v.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{v.name}</div>
                          {v.call_sign && (
                            <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>{v.call_sign}</div>
                          )}
                        </td>
                        <td>{v.contact || '—'}</td>
                        <td>
                          <span className={`badge ${v.active ? 'badge-pine' : 'badge-muted'}`}>
                            {v.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          {v.sns_subscription_arn ? (
                            <span className="badge badge-neutral">Subscribed</span>
                          ) : (
                            <span style={{ color: 'var(--ink-faint)', fontSize: '0.78rem' }}>—</span>
                          )}
                        </td>
                        <td className="num">{row.activeClaims}</td>
                        <td className="num">{row.deliveredClaims}</td>
                        <td className="num">{row.totalItemsDelivered}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setEditId(v.id);
                                setName(v.name);
                                setCallSign(v.call_sign || '');
                                setContact(v.contact || '');
                                setProtocol(v.sns_protocol || 'email');
                                setActive(v.active);
                                setSubscribe(false);
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => run(() => api.deleteVolunteer(v.id).then(() => {}), 'Volunteer deleted')}
                            >
                              Delete
                            </button>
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

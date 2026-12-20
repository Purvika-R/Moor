import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api } from './api';
import { DashboardShell } from './components/DashboardShell';
import { SettingsModal } from './components/SettingsModal';
import { DeliveriesPage } from './pages/DeliveriesPage';
import { DonationsPage } from './pages/DonationsPage';
import { HomePage } from './pages/HomePage';
import { InventoryPage } from './pages/InventoryPage';
import { LocationsPage } from './pages/LocationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { RequestsPage } from './pages/RequestsPage';
import { VolunteersPage } from './pages/VolunteersPage';
import type { HarbourSnapshot } from './types';
import { computeDashboardMetrics, type NavPage } from './utils/metrics';

const VALID_PAGES: NavPage[] = [
  'home',
  'donations',
  'inventory',
  'requests',
  'volunteers',
  'deliveries',
  'locations',
  'reports',
];

function readPageFromHash(): NavPage {
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return (VALID_PAGES.includes(raw as NavPage) ? raw : 'home') as NavPage;
}

export function App() {
  const [activePage, setActivePage] = useState<NavPage>(() => readPageFromHash());
  const [snapshot, setSnapshot] = useState<HarbourSnapshot | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  // Auto-dismiss toast notifications
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Keep page synced with URL hash for proper back/forward and refresh support
  useEffect(() => {
    const onHashChange = () => setActivePage(readPageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((page: NavPage) => {
    setActivePage(page);
    const nextHash = `#/${page}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const loadHarbour = useCallback(async () => {
    try {
      const data = await api.getHarbour();
      setSnapshot(data);
      setNowMs(Date.now());
      if (data.expired_swept > 0) {
        setToast(`${data.expired_swept} expired claim(s) swept — items returned to stock`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      setToast(apiErr.detail || apiErr.message || 'Cannot reach Moor API');
    }
  }, []);

  useEffect(() => {
    loadHarbour();
    const poll = window.setInterval(loadHarbour, 3000);
    return () => window.clearInterval(poll);
  }, [loadHarbour]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  const handleTransitionClaim = async (
    claimId: string,
    action: 'assign' | 'pick_up' | 'in_transit' | 'depart' | 'deliver' | 'cancel'
  ) => {
    try {
      await api.transitionClaim(claimId, action);
      await loadHarbour();
      const label =
        action === 'cancel'
          ? 'Claim cancelled — items returned to stock'
          : action === 'deliver'
          ? 'Delivery completed'
          : 'Claim status updated';
      notify(label);
    } catch (err) {
      const apiErr = err as ApiError;
      notify(apiErr.detail || apiErr.message);
    }
  };

  const metrics = useMemo(() => {
    if (!snapshot) return null;
    return computeDashboardMetrics(snapshot, nowMs);
  }, [snapshot, nowMs]);

  if (!snapshot || !metrics) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--linen)',
          color: 'var(--ink)',
          padding: 24,
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div className="serif" style={{ fontSize: '1.65rem', fontWeight: 600 }}>
            Loading Moor dashboard…
          </div>
          {toast && (
            <p style={{ marginTop: 8, fontSize: '0.85rem', color: 'var(--amber-deep)' }}>{toast}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification">
            ×
          </button>
        </div>
      )}

      <DashboardShell
        activePage={activePage}
        onNavigate={navigate}
        harbourName={snapshot.settings.harbour_name}
        expirySeconds={snapshot.settings.reservation_expiry_seconds}
        metrics={metrics}
        onRefresh={loadHarbour}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        {activePage === 'home' && (
          <HomePage
            snapshot={snapshot}
            metrics={metrics}
            onNavigate={navigate}
            onRefresh={loadHarbour}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        {activePage === 'donations' && (
          <DonationsPage
            snapshot={snapshot}
            metrics={metrics}
            onChanged={loadHarbour}
            onNotify={notify}
          />
        )}
        {activePage === 'inventory' && <InventoryPage snapshot={snapshot} metrics={metrics} />}
        {activePage === 'requests' && (
          <RequestsPage
            snapshot={snapshot}
            metrics={metrics}
            onChanged={loadHarbour}
            onNotify={notify}
          />
        )}
        {activePage === 'volunteers' && (
          <VolunteersPage
            snapshot={snapshot}
            metrics={metrics}
            onChanged={loadHarbour}
            onNotify={notify}
            onNavigate={navigate}
          />
        )}
        {activePage === 'deliveries' && (
          <DeliveriesPage
            snapshot={snapshot}
            metrics={metrics}
            nowMs={nowMs}
            onChanged={loadHarbour}
            onTransitionClaim={handleTransitionClaim}
            onNotify={notify}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
        {activePage === 'locations' && (
          <LocationsPage
            snapshot={snapshot}
            metrics={metrics}
            onChanged={loadHarbour}
            onNotify={notify}
          />
        )}
        {activePage === 'reports' && <ReportsPage snapshot={snapshot} metrics={metrics} />}
      </DashboardShell>

      <SettingsModal
        open={settingsOpen}
        settings={snapshot.settings}
        onClose={() => setSettingsOpen(false)}
        onChanged={loadHarbour}
        onNotify={notify}
      />
    </>
  );
}

export default App;

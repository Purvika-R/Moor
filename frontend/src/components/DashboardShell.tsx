import { useState, type ReactNode } from 'react';
import type { DashboardMetrics, NavPage } from '../utils/metrics';
import {
  IconDeliveries,
  IconDonations,
  IconHome,
  IconInventory,
  IconLocations,
  IconLock,
  IconMenu,
  IconRefresh,
  IconReports,
  IconRequests,
  IconSettings,
  IconVolunteers,
} from './Icons';

interface DashboardShellProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  harbourName: string | null;
  expirySeconds: number | null;
  metrics: DashboardMetrics;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  icon: (props: { width?: number; height?: number }) => ReactNode;
}> = [
  { id: 'home', label: 'Home', icon: (p) => <IconHome {...p} /> },
  { id: 'donations', label: 'Donations', icon: (p) => <IconDonations {...p} /> },
  { id: 'inventory', label: 'Inventory', icon: (p) => <IconInventory {...p} /> },
  { id: 'requests', label: 'Requests', icon: (p) => <IconRequests {...p} /> },
  { id: 'volunteers', label: 'Volunteers', icon: (p) => <IconVolunteers {...p} /> },
  { id: 'deliveries', label: 'Deliveries', icon: (p) => <IconDeliveries {...p} /> },
  { id: 'locations', label: 'Locations', icon: (p) => <IconLocations {...p} /> },
  { id: 'reports', label: 'Reports', icon: (p) => <IconReports {...p} /> },
];

export function DashboardShell({
  activePage,
  onNavigate,
  harbourName,
  expirySeconds,
  metrics,
  onRefresh,
  onOpenSettings,
  children,
}: DashboardShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const badgeFor = (id: NavPage): number | null => {
    switch (id) {
      case 'requests':
        return metrics.pendingRequestsCount > 0 ? metrics.pendingRequestsCount : null;
      case 'deliveries': {
        const active =
          metrics.pendingCount +
          metrics.assignedCount +
          metrics.collectedCount +
          metrics.outForDeliveryCount;
        return active > 0 ? active : null;
      }
      case 'inventory':
        return metrics.itemsInStock > 0 ? metrics.itemsInStock : null;
      default:
        return null;
    }
  };

  const handleNav = (id: NavPage) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  return (
    <div className="app-shell">
      {/* Background image placeholder layer */}
      <div className="bg-image-placeholder" data-placeholder="background-image" aria-hidden="true" />
      <span className="bg-placeholder-tag" aria-hidden="true">
        Background image slot
      </span>

      {/* Mobile overlay */}
      <div
        className={`sidebar-scrim ${mobileOpen ? 'open' : ''}`}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />

      {/* Left Sidebar */}
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Primary navigation">
        <div className="sidebar-brand">
          <div className="sidebar-brand-row">
            <h1>Moor</h1>
            <span
              className="badge"
              style={{
                background: metrics.totalsMatch ? 'rgba(42, 92, 67, 0.35)' : 'rgba(201, 121, 20, 0.35)',
                color: '#fcfaf4',
                borderColor: 'rgba(255,255,255,0.16)',
                fontSize: '0.66rem',
              }}
            >
              {metrics.totalsMatch ? 'Synced' : 'Check'}
            </span>
          </div>
          <p className="sidebar-subtitle">
            {harbourName || 'Winter donation & shelter allocation dashboard'}
          </p>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const badge = badgeFor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activePage === item.id ? 'active' : ''}`}
                onClick={() => handleNav(item.id)}
              >
                {item.icon({ width: 17, height: 17 })}
                <span>{item.label}</span>
                {badge !== null && <span className="nav-badge tabular">{badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="nav-item" onClick={() => onRefresh()}>
            <IconRefresh width={16} height={16} />
            <span>Refresh data</span>
          </button>
          <button
            type="button"
            className="nav-item"
            onClick={() => {
              setMobileOpen(false);
              onOpenSettings();
            }}
          >
            <IconSettings width={16} height={16} />
            <span>Settings</span>
          </button>
          <div className="sidebar-meta">
            <span>Hold window</span>
            <span className="tabular">{expirySeconds ? `${expirySeconds}s` : 'Not set'}</span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        {/* Mobile header */}
        <header className="mobile-topbar">
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'transparent', color: '#fcfaf4', borderColor: 'rgba(255,255,255,0.24)' }}
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <IconMenu width={18} height={18} />
          </button>
          <span className="serif" style={{ fontSize: '1.35rem', fontWeight: 600 }}>
            Moor
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'transparent', color: '#fcfaf4', borderColor: 'rgba(255,255,255,0.24)' }}
            onClick={() => onRefresh()}
            aria-label="Refresh"
          >
            <IconRefresh width={16} height={16} />
          </button>
        </header>

        <main className="page-content">{children}</main>

        {/* Persistent Bottom Banner */}
        <footer className="lock-banner" role="status">
          <IconLock width={16} height={16} style={{ flexShrink: 0 }} />
          <span>
            <strong>Inventory Locked for Fair Allocation.</strong> Items are reserved in real time to prevent
            double-claiming. Cancelled claims return items automatically.
          </span>
        </footer>
      </div>
    </div>
  );
}

import { useState } from 'react';
import type { DashboardMetrics } from '../utils/metrics';

interface SupplyMapProps {
  metrics: DashboardMetrics;
  height?: number;
  mode?: 'centres' | 'shelters';
  onModeChange?: (mode: 'centres' | 'shelters') => void;
  showSwitch?: boolean;
}

function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1)}…`;
}

export function SupplyMap({
  metrics,
  height = 280,
  mode: controlledMode,
  onModeChange,
  showSwitch = true,
}: SupplyMapProps) {
  const [internalMode, setInternalMode] = useState<'centres' | 'shelters'>('centres');
  const mode = controlledMode ?? internalMode;
  const setMode = (next: 'centres' | 'shelters') => {
    setInternalMode(next);
    onModeChange?.(next);
  };

  const viewW = 640;
  const viewH = height;

  const nodes =
    mode === 'centres'
      ? metrics.centreSummaries.map((cs, i, arr) => {
          const cols = Math.min(3, Math.max(1, arr.length));
          const rows = Math.ceil(arr.length / cols);
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = ((col + 0.5) / cols) * (viewW - 96) + 48;
          const y = ((row + 0.5) / rows) * (viewH - 86) + 48;
          return {
            id: cs.centre.id,
            name: cs.centre.name,
            code: cs.centre.pier_code || cs.centre.location || 'Centre',
            primaryCount: cs.available,
            secondary: `B:${cs.blankets} · J:${cs.jackets}${cs.other > 0 ? ` · O:${cs.other}` : ''}`,
            tone: cs.available > 0 ? 'pine' : 'muted',
            x,
            y,
          };
        })
      : metrics.shelterRequests.map((sr, i, arr) => {
          const cols = Math.min(3, Math.max(1, arr.length));
          const rows = Math.ceil(arr.length / cols);
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = ((col + 0.5) / cols) * (viewW - 96) + 48;
          const y = ((row + 0.5) / rows) * (viewH - 86) + 48;
          return {
            id: sr.shelter.id,
            name: sr.shelter.name,
            code: sr.shelter.berth_code || sr.shelter.location || 'Shelter',
            primaryCount: sr.totalStock,
            secondary:
              sr.totalNeeded > 0
                ? `Needs ${sr.totalNeeded} (B:${sr.blanketsNeeded} · J:${sr.jacketsNeeded})`
                : 'Stocked',
            tone: sr.totalNeeded > 0 ? 'amber' : 'pine',
            x,
            y,
          };
        });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {showSwitch && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented" role="tablist" aria-label="Map layer switch">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'centres'}
              className={mode === 'centres' ? 'active' : ''}
              onClick={() => setMode('centres')}
            >
              Centres ({metrics.centresCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'shelters'}
              className={mode === 'shelters' ? 'active' : ''}
              onClick={() => setMode('shelters')}
            >
              Shelters ({metrics.sheltersCount})
            </button>
          </div>
          <span className="tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-mid)' }}>
            {mode === 'centres'
              ? `Total in centres: ${metrics.centreCountsSum}`
              : `Total needed: ${metrics.totalItemsNeeded}`}
          </span>
        </div>
      )}

      {nodes.length === 0 ? (
        <div className="empty-state" style={{ border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius-sm)' }}>
          No {mode === 'centres' ? 'collection centres' : 'shelters'} yet. Add one from Locations.
        </div>
      ) : (
        <svg
          className="supply-map-svg"
          viewBox={`0 0 ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          aria-label={mode === 'centres' ? 'Collection centres map' : 'Shelters map'}
        >
          {/* Decorative route lines connecting nodes */}
          {nodes.length > 1 &&
            nodes.slice(0, -1).map((n, idx) => {
              const next = nodes[idx + 1];
              return (
                <line
                  key={`${n.id}-${next.id}`}
                  x1={n.x}
                  y1={n.y}
                  x2={next.x}
                  y2={next.y}
                  stroke="#262420"
                  strokeOpacity="0.14"
                  strokeWidth="1.5"
                  strokeDasharray="5 5"
                />
              );
            })}

          {/* Subtle zone compass badge */}
          <g transform={`translate(${viewW - 44}, 26)`}>
            <circle r="13" fill="#fcfaf4" stroke="#262420" strokeOpacity="0.25" />
            <text y="3.5" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#57524a">
              N
            </text>
          </g>
          <text x="14" y="22" fontSize="9.5" fontWeight="600" letterSpacing="1.1" fill="#8a8378">
            {mode === 'centres' ? 'COLLECTION CENTRES · LIVE COUNTS' : 'SHELTERS · STOCK & NEED'}
          </text>

          {/* Nodes */}
          {nodes.map((node) => {
            const fill =
              node.tone === 'pine'
                ? '#2a5c43'
                : node.tone === 'amber'
                ? '#c97914'
                : '#8a8378';
            const cardBg =
              node.tone === 'pine'
                ? '#e8f1ec'
                : node.tone === 'amber'
                ? '#f8ecd9'
                : '#eeeae0';

            return (
              <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
                {/* Soft outer pulse ring */}
                <circle r="30" fill={fill} fillOpacity="0.09" />
                {/* Card label box above pin */}
                <rect
                  x="-74"
                  y="-58"
                  width="148"
                  height="40"
                  rx="5"
                  fill={cardBg}
                  stroke={fill}
                  strokeOpacity="0.55"
                  strokeWidth="1.2"
                />
                <text y="-41" textAnchor="middle" fontSize="11" fontWeight="600" fill="#262420">
                  {truncate(node.name, 20)}
                </text>
                <text y="-26" textAnchor="middle" fontSize="9.5" fill="#57524a">
                  {node.secondary}
                </text>
                {/* Pin circle with count */}
                <circle r="19" fill={fill} stroke="#fcfaf4" strokeWidth="2.5" />
                <text y="5" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#fcfaf4">
                  {node.primaryCount}
                </text>
                {/* Code below pin */}
                <text y="33" textAnchor="middle" fontSize="9" fill="#8a8378">
                  {truncate(node.code, 18)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

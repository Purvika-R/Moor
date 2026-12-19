import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { LogbookDrawer } from './components/LogbookDrawer';
import { ShelterFloorPlan } from './components/ShelterFloorPlan';
import type { HarbourSnapshot } from './types';

export function App() {
  const [snapshot, setSnapshot] = useState<HarbourSnapshot | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [whisper, setWhisper] = useState<string | null>(null);
  const [logbookOpen, setLogbookOpen] = useState(false);
  const [logbookSection, setLogbookSection] = useState<string | undefined>(undefined);

  const loadHarbour = useCallback(async () => {
    try {
      const data = await api.getHarbour();
      setSnapshot(data);
      setNowMs(Date.now());
      if (data.expired_swept > 0) {
        setWhisper(`${data.expired_swept} tag expired — stock returned to shelf`);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      setWhisper(apiErr.detail || apiErr.message || 'Cannot reach Moor API');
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

  const handleTransitionClaim = async (claimId: string, action: 'depart' | 'deliver' | 'cancel') => {
    try {
      await api.transitionClaim(claimId, action);
      await loadHarbour();
    } catch (err) {
      const apiErr = err as ApiError;
      setWhisper(apiErr.detail || apiErr.message);
    }
  };

  const handleAdjustShelterStock = async (
    shelterId: string,
    categoryId: string,
    sizeId: string,
    delta: number
  ) => {
    try {
      const res = await api.adjustShelterStock(shelterId, {
        category_id: categoryId,
        size_id: sizeId,
        delta,
        reason: 'Floor plan adjustment',
      });
      if (res.alerts_triggered && res.alerts_triggered.length > 0) {
        setWhisper('Lantern brightened — volunteer alert sent');
      }
      await loadHarbour();
    } catch (err) {
      const apiErr = err as ApiError;
      setWhisper(apiErr.detail || apiErr.message);
    }
  };

  const openLogbook = (section?: string) => {
    setLogbookSection(section);
    setLogbookOpen(true);
  };

  if (!snapshot) {
    return (
      <div className="floorplan-viewport" style={{ display: 'grid', placeItems: 'center' }}>
        <span className="serif" style={{ fontSize: '1.5rem', color: 'var(--ink)' }}>
          Unrolling shelter floor plan…
        </span>
      </div>
    );
  }

  return (
    <>
      {whisper && (
        <div className="plan-whisper">
          <span>{whisper}</span>
          <button type="button" className="ink-btn ink-btn-quiet" onClick={() => setWhisper(null)}>
            ×
          </button>
        </div>
      )}

      <ShelterFloorPlan
        snapshot={snapshot}
        nowMs={nowMs}
        onRefresh={loadHarbour}
        onOpenLogbook={openLogbook}
        onTransitionClaim={handleTransitionClaim}
        onAdjustShelterStock={handleAdjustShelterStock}
        onWhisper={setWhisper}
      />

      <LogbookDrawer
        open={logbookOpen}
        initialSection={logbookSection}
        snapshot={snapshot}
        nowMs={nowMs}
        onClose={() => setLogbookOpen(false)}
        onChanged={loadHarbour}
        onTransitionClaim={handleTransitionClaim}
      />
    </>
  );
}

export default App;

import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import type { RuntimeSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  settings: RuntimeSettings;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SettingsModal({ open, settings, onClose, onChanged, onNotify }: SettingsModalProps) {
  const [name, setName] = useState(settings.harbour_name || '');
  const [expiry, setExpiry] = useState(
    settings.reservation_expiry_seconds ? String(settings.reservation_expiry_seconds) : ''
  );
  const [snsArn, setSnsArn] = useState(settings.sns_topic_arn || '');
  const [busy, setBusy] = useState(false);
  const wasOpenRef = useRef(false);

  // Load server values only on first open; keep local drafts untouched during background polls
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setName(settings.harbour_name || '');
      setExpiry(settings.reservation_expiry_seconds ? String(settings.reservation_expiry_seconds) : '');
      setSnsArn(settings.sns_topic_arn || '');
    }
    wasOpenRef.current = open;
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async () => {
    setBusy(true);
    try {
      const saved = await api.updateSettings({
        harbour_name: name.trim() || undefined,
        reservation_expiry_seconds: expiry ? Number(expiry) : undefined,
        sns_topic_arn: snsArn.trim() || undefined,
      });
      setName(saved.harbour_name || '');
      setExpiry(saved.reservation_expiry_seconds ? String(saved.reservation_expiry_seconds) : '');
      setSnsArn(saved.sns_topic_arn || '');
      await onChanged();
      onNotify('Settings saved');
      onClose();
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    try {
      await api.deleteSettings();
      setName('');
      setExpiry('');
      setSnsArn('');
      await onChanged();
      onNotify('Settings cleared');
    } catch (err) {
      const apiErr = err as ApiError;
      onNotify(apiErr.detail || apiErr.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <div>
            <h2 className="card-title">System Settings</h2>
            <p className="card-subtitle">Configure workspace title, reservation lock window, and SNS alerts.</p>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="card-body">
          <div className="field">
            <label>Workspace name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Northhaven Winter Quay" />
          </div>
          <div className="field">
            <label>Reservation lock window (seconds)</label>
            <input
              type="number"
              min={1}
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              placeholder="e.g. 45"
            />
          </div>
          <div className="field">
            <label>SNS topic ARN (optional)</label>
            <input value={snsArn} onChange={(e) => setSnsArn(e.target.value)} placeholder="Auto-created if blank" />
          </div>
        </div>
        <div className="card-footer">
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={handleClear}>
            Clear settings
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-pine" disabled={busy} onClick={handleSave}>
              Save settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

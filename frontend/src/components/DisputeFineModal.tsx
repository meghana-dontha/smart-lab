import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
  Loader2,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';
import { disputesApi, formatApiErrorMessage } from '../api/client';
import type { Dispute, Fine } from '../api/types';

interface DisputeFineModalProps {
  fine: Fine;
  onClose: () => void;
  onSuccess: (newDispute: Dispute) => void;
}

export const DisputeFineModal: React.FC<DisputeFineModalProps> = ({
  fine,
  onClose,
  onSuccess,
}) => {
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setError('Please provide a detailed explanation for your dispute.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const created = await disputesApi.create({
        fine: fine.id,
        description: description.trim(),
      });
      onSuccess(created);
    } catch (err) {
      setError(formatApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '540px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, #f59e0b, #d97706)',
              padding: '0.5rem',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <AlertTriangle size={20} color="#ffffff" />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Dispute Fine
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                Fine <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>FINE#{fine.id}</span> • Amount: <strong style={{ color: '#f87171' }}>₹{fine.amount}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost" style={{ padding: '0.4rem' }}>
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: '1.25rem' }}>
            <AlertCircle size={18} />
            <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.875rem' }}>{error}</div>
          </div>
        )}

        {/* Fine Summary */}
        <div style={{
          background: 'var(--bg-surface-elevated)',
          padding: '1rem',
          borderRadius: 'var(--radius-md)',
          marginBottom: '1.25rem',
          fontSize: '0.85rem',
          border: '1px solid var(--border-subtle)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
            <span style={{ color: 'var(--text-dim)' }}>Reason:</span>
            <span style={{ color: 'var(--text-main)', fontWeight: 500 }}>{fine.reason}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
            <span style={{ color: 'var(--text-dim)' }}>Component:</span>
            <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{fine.component_name}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-dim)' }}>Fine Type:</span>
            <span className="badge badge-reserved" style={{ fontSize: '0.7rem' }}>
              {fine.fine_type_display}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group" style={{ marginBottom: '1.5rem' }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <HelpCircle size={14} />
              Reason for Dispute <span style={{ color: '#f87171' }}>*</span>
            </label>
            <textarea
              className="form-control"
              rows={4}
              required
              placeholder="Explain why this fine should be reviewed or waived (e.g. lab was closed on due date, equipment had prior fault, extension was verbally granted)..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.25rem', display: 'block' }}>
              Submitting places the fine in DISPUTED status. Laboratory staff or administrators will review your statement and decide whether to uphold (waive) or reject it.
            </span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary"
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ background: 'linear-gradient(135deg, #d97706, #f59e0b)' }}
              disabled={submitting || !description.trim()}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" /> Submitting Dispute...
                </>
              ) : (
                'Submit Dispute'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

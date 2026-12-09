import React, { useState } from 'react';
import {
  X,
  Scale,
  Loader2,
  AlertCircle,
  FileCheck,
} from 'lucide-react';
import { disputesApi, formatApiErrorMessage } from '../api/client';
import type { Dispute } from '../api/types';

interface ResolveDisputeModalProps {
  dispute: Dispute;
  onClose: () => void;
  onSuccess: (resolvedDispute: Dispute) => void;
}

export const ResolveDisputeModal: React.FC<ResolveDisputeModalProps> = ({
  dispute,
  onClose,
  onSuccess,
}) => {
  const [resolutionStatus, setResolutionStatus] = useState<'UPHELD' | 'REJECTED'>('UPHELD');
  const [resolutionNote, setResolutionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolutionNote.trim()) {
      setError('A resolution explanation note is required.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const resolved = await disputesApi.resolve(dispute.id, {
        status: resolutionStatus,
        resolution_note: resolutionNote.trim(),
      });
      onSuccess(resolved);
    } catch (err) {
      setError(formatApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '580px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
              padding: '0.5rem',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Scale size={20} color="#ffffff" />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Resolve Dispute
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                Dispute <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>DISPUTE#{dispute.id}</span> • Raised by: <strong style={{ color: 'var(--text-main)' }}>{dispute.raised_by_name || dispute.raised_by_username}</strong>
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

        {/* Dispute Details */}
        <div style={{
          background: 'var(--bg-surface-elevated)',
          padding: '1rem',
          borderRadius: 'var(--radius-md)',
          marginBottom: '1.25rem',
          fontSize: '0.85rem',
          border: '1px solid var(--border-subtle)',
        }}>
          {dispute.fine_details && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', paddingBottom: '0.5rem', borderBottom: '1px solid var(--border-subtle)' }}>
              <div>
                <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', display: 'block' }}>Fine Details</span>
                <strong>{dispute.fine_details.component_name}</strong> ({dispute.fine_details.fine_type_display})
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', display: 'block' }}>Amount</span>
                <span style={{ fontSize: '1.1rem', fontWeight: 700, color: '#f87171', fontFamily: 'var(--font-mono)' }}>
                  ₹{dispute.fine_details.amount}
                </span>
              </div>
            </div>
          )}

          <div>
            <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', display: 'block', marginBottom: '2px' }}>
              Student's Statement:
            </span>
            <p style={{ color: 'var(--text-main)', fontStyle: 'italic', margin: 0 }}>
              "{dispute.description}"
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Decision Selection */}
          <div className="form-group" style={{ marginBottom: '1.25rem' }}>
            <label className="form-label">Decision</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
              <div
                onClick={() => setResolutionStatus('UPHELD')}
                style={{
                  border: resolutionStatus === 'UPHELD' ? '2px solid var(--status-available)' : '1px solid var(--border-subtle)',
                  background: resolutionStatus === 'UPHELD' ? 'rgba(16, 185, 129, 0.1)' : 'var(--bg-surface-elevated)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.85rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--status-available)', fontSize: '0.95rem' }}>
                  Upheld (Waive Fine)
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
                  Accepts student reasoning; fine status transitions to WAIVED.
                </div>
              </div>

              <div
                onClick={() => setResolutionStatus('REJECTED')}
                style={{
                  border: resolutionStatus === 'REJECTED' ? '2px solid var(--status-danger)' : '1px solid var(--border-subtle)',
                  background: resolutionStatus === 'REJECTED' ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-surface-elevated)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.85rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontWeight: 700, color: '#f87171', fontSize: '0.95rem' }}>
                  Rejected (Maintain Fine)
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
                  Declines dispute; fine status transitions back to OPEN.
                </div>
              </div>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '1.5rem' }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <FileCheck size={14} />
              Resolution Note <span style={{ color: '#f87171' }}>*</span>
            </label>
            <textarea
              className="form-control"
              rows={3}
              required
              placeholder={resolutionStatus === 'UPHELD' ? 'Reason for waiving fine (e.g. Verified lab closure on due date)...' : 'Reason for rejection (e.g. Return was overdue without prior notification)...'}
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              disabled={submitting}
            />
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
              className={resolutionStatus === 'UPHELD' ? 'btn btn-primary' : 'btn btn-danger'}
              disabled={submitting || !resolutionNote.trim()}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" /> Submitting Decision...
                </>
              ) : (
                `Confirm ${resolutionStatus === 'UPHELD' ? 'Uphold & Waive' : 'Rejection'}`
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import {
  X,
  PackageCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Layers,
  FileText,
} from 'lucide-react';
import { borrowRequestsApi, formatApiErrorMessage } from '../api/client';
import type { BorrowRequest, Loan } from '../api/types';

interface IssueLoanModalProps {
  borrowRequest: BorrowRequest;
  onClose: () => void;
  onSuccess: (issuedLoan: Loan) => void;
}

export const IssueLoanModal: React.FC<IssueLoanModalProps> = ({
  borrowRequest,
  onClose,
  onSuccess,
}) => {
  const [issueNote, setIssueNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const loan = await borrowRequestsApi.issueLoan(borrowRequest.id, {
        issue_note: issueNote.trim(),
      });
      onSuccess(loan);
    } catch (err) {
      setError(formatApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  const approvedItems = borrowRequest.items?.filter(
    (it) => it.status === 'APPROVED' || it.approved_quantity > 0
  ) || [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '640px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, #10b981, #059669)',
              padding: '0.5rem',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <PackageCheck size={20} color="#ffffff" />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Issue Laboratory Loan
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                Fulfilling Borrowing Request <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>REQ#{borrowRequest.id}</span>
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

        {/* Borrower & Request Context */}
        <div style={{
          background: 'var(--bg-surface-elevated)',
          padding: '1rem',
          borderRadius: 'var(--radius-md)',
          marginBottom: '1.25rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '0.75rem',
          fontSize: '0.85rem',
          border: '1px solid var(--border-subtle)',
        }}>
          <div>
            <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Borrower</span>
            <strong style={{ color: 'var(--text-main)' }}>{borrowRequest.requester_name || borrowRequest.requester_username}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Facility / Laboratory</span>
            <strong style={{ color: 'var(--text-main)' }}>{borrowRequest.lab_name}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Purpose</span>
            <span style={{ color: 'var(--text-muted)' }}>{borrowRequest.purpose_display}</span>
          </div>
          <div>
            <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Status</span>
            <span className="badge badge-available" style={{ fontSize: '0.7rem' }}>
              <CheckCircle2 size={10} /> {borrowRequest.status_display}
            </span>
          </div>
        </div>

        {/* Approved Items Display */}
        <div style={{ marginBottom: '1.5rem' }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.65rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Cpu size={16} color="var(--accent-cyan)" />
            Approved Hardware Items to Checkout:
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {approvedItems.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', fontSize: '0.85rem', padding: '0.5rem' }}>
                No approved items found on this request.
              </div>
            ) : (
              approvedItems.map((item) => (
                <div
                  key={item.id}
                  style={{
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.75rem 1rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.9rem' }}>
                      {item.component_name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.2rem', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>SKU: {item.component_sku}</span>
                      <span>•</span>
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        color: item.component_tracking_mode === 'INDIVIDUAL' ? 'var(--accent-cyan)' : 'var(--text-muted)',
                      }}>
                        <Layers size={12} />
                        {item.component_tracking_mode === 'INDIVIDUAL' ? 'Individually Serialized' : 'Bulk Consumable/Stock'}
                      </span>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--status-available)' }}>
                      {item.approved_quantity} unit{item.approved_quantity > 1 ? 's' : ''}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      Requested: {item.requested_quantity}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Issue Note & Confirmation */}
        <form onSubmit={handleSubmit}>
          <div className="form-group" style={{ marginBottom: '1.5rem' }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <FileText size={14} />
              Checkout / Issuance Note (Optional)
            </label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Workbench #4, checked cables and power supply."
              value={issueNote}
              onChange={(e) => setIssueNote(e.target.value)}
              disabled={submitting}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.25rem', display: 'block' }}>
              Confirming issuance transitions request to FULFILLED, converts inventory reservations into active loans, and activates return due date tracking.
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
              style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
              disabled={submitting || approvedItems.length === 0}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" /> Issuing Loan...
                </>
              ) : (
                <>
                  <PackageCheck size={16} /> Confirm & Issue Loan
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

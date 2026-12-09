import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2, AlertCircle, CheckCircle, Loader2 } from 'lucide-react';
import { borrowRequestsApi, formatApiErrorMessage } from '../api/client';
import type { ComponentItem, Lab } from '../api/types';
import { useAuth } from '../context/AuthContext';

interface BorrowRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialComponent: ComponentItem | null;
  initialLabId: number | null;
  labs: Lab[];
  allComponents: ComponentItem[];
}

interface RequestLineItem {
  componentId: number;
  quantity: number;
}

export const BorrowRequestModal: React.FC<BorrowRequestModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialComponent,
  initialLabId,
  labs,
  allComponents,
}) => {
  const { user } = useAuth();
  const [labId, setLabId] = useState<number>(initialLabId || (labs[0]?.id || 1));
  const [purpose, setPurpose] = useState<string>('COURSEWORK');
  const [purposeDescription, setPurposeDescription] = useState<string>('');
  const [neededBy, setNeededBy] = useState<string>('');

  const [items, setItems] = useState<RequestLineItem[]>(() => {
    if (initialComponent) {
      return [{ componentId: initialComponent.id, quantity: 1 }];
    }
    return allComponents.length > 0 ? [{ componentId: allComponents[0].id, quantity: 1 }] : [];
  });

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialLabId) {
        setLabId(initialLabId);
      } else if (labs.length > 0) {
        setLabId(labs[0].id);
      }

      if (initialComponent) {
        setItems([{ componentId: initialComponent.id, quantity: 1 }]);
      } else if (allComponents.length > 0) {
        setItems([{ componentId: allComponents[0].id, quantity: 1 }]);
      }
    }
  }, [isOpen, initialLabId, initialComponent, labs, allComponents]);

  if (!isOpen || user?.role === 'ADMIN') return null;

  const handleAddItem = () => {
    if (allComponents.length > 0) {
      setItems([...items, { componentId: allComponents[0].id, quantity: 1 }]);
    }
  };

  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const handleItemChange = (index: number, field: 'componentId' | 'quantity', value: number) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (user?.role === 'ADMIN') {
      setErrorMessage('Administrators cannot create borrowing requests.');
      return;
    }

    if (items.length === 0) {
      setErrorMessage('Please add at least one component to the request.');
      return;
    }

    // Check duplicate components in payload
    const seen = new Set<number>();
    for (const item of items) {
      if (seen.has(item.componentId)) {
        setErrorMessage('Duplicate component detected. Each component must be a single line item.');
        return;
      }
      seen.add(item.componentId);
    }

    setSubmitting(true);
    try {
      await borrowRequestsApi.create({
        lab: labId,
        purpose,
        purpose_description: purposeDescription.trim(),
        needed_by: neededBy ? new Date(neededBy).toISOString() : null,
        items: items.map((i) => ({
          component: i.componentId,
          requested_quantity: i.quantity,
        })),
      });

      setSuccessMessage('Borrowing request submitted successfully!');
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1000);
    } catch (err) {
      setErrorMessage(formatApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: '650px' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
              Submit Borrowing Request
            </h2>
            <p style={{ fontSize: '0.825rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
              Request lab hardware or instruments for coursework, practicals, or research.
            </p>
          </div>
          <button onClick={onClose} className="btn btn-ghost" style={{ padding: '0.4rem', borderRadius: 'var(--radius-pill)' }}>
            <X size={18} />
          </button>
        </div>

        {errorMessage && (
          <div className="alert alert-danger" style={{ whiteSpace: 'pre-line' }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>{errorMessage}</div>
          </div>
        )}

        {successMessage && (
          <div className="alert alert-success">
            <CheckCircle size={18} style={{ flexShrink: 0 }} />
            <div>{successMessage}</div>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Laboratory Selection */}
          <div className="form-group">
            <label className="form-label">Laboratory</label>
            <select className="form-control" value={labId} onChange={(e) => setLabId(Number(e.target.value))}>
              {labs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.location})
                </option>
              ))}
            </select>
          </div>

          {/* Purpose & Needed By */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Purpose</label>
              <select className="form-control" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                <option value="COURSEWORK">Coursework / Practice</option>
                <option value="LAB_PRACTICAL">Scheduled Lab Practical</option>
                <option value="RESEARCH">Research / Project Work</option>
                <option value="TEACHING">Faculty Teaching / Demo</option>
                <option value="OTHER">Other Academic Requirement</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Needed By (Optional)</label>
              <input
                type="datetime-local"
                className="form-control"
                value={neededBy}
                onChange={(e) => setNeededBy(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Purpose Description / Course Details</label>
            <textarea
              className="form-control"
              rows={2}
              placeholder="e.g. EC301 Microcontroller Lab Experiment #4"
              value={purposeDescription}
              onChange={(e) => setPurposeDescription(e.target.value)}
            />
          </div>

          {/* Requested Items Section */}
          <div style={{ marginTop: '1.5rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <label className="form-label" style={{ margin: 0, fontWeight: 600, color: 'var(--text-main)' }}>
                Requested Hardware & Components
              </label>
              <button
                type="button"
                onClick={handleAddItem}
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
              >
                <Plus size={14} /> Add Line Item
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {items.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 100px 40px',
                    gap: '0.75rem',
                    alignItems: 'center',
                    background: 'var(--bg-surface-elevated)',
                    padding: '0.75rem',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <select
                    className="form-control"
                    value={item.componentId}
                    onChange={(e) => handleItemChange(idx, 'componentId', Number(e.target.value))}
                  >
                    {allComponents.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.sku}) — {c.tracking_mode}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    min={1}
                    className="form-control"
                    value={item.quantity}
                    onChange={(e) => handleItemChange(idx, 'quantity', Math.max(1, parseInt(e.target.value) || 1))}
                  />

                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      className="btn btn-ghost"
                      style={{ padding: '0.4rem', color: '#f87171' }}
                      title="Remove item"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.85rem' }}>
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 size={16} className="spin" /> Submitting...
                </>
              ) : (
                'Submit Request'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

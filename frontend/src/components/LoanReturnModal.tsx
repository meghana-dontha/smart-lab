import React, { useState } from 'react';
import {
  X,
  RotateCcw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Cpu,
} from 'lucide-react';
import { finesApi, formatApiErrorMessage, loansApi } from '../api/client';
import type { Fine, Loan, LoanItem, LoanReturnPayload } from '../api/types';

interface LoanReturnModalProps {
  loan: Loan;
  onClose: () => void;
  onSuccess: (updatedLoan: Loan, fines: Fine[]) => void;
}

interface ItemReturnState {
  loanItemId: number;
  isIndividual: boolean;
  // Bulk state
  quantityReturned: number;
  quantityDamaged: number;
  quantityLost: number;
  // Individual serialized state: maps unitId to return state: 'RETURN_GOOD' | 'RETURN_DAMAGED' | 'LOST' | 'NOT_RETURNED'
  unitStates: Record<number, 'RETURN_GOOD' | 'RETURN_DAMAGED' | 'LOST' | 'NOT_RETURNED'>;
  note: string;
}

export const LoanReturnModal: React.FC<LoanReturnModalProps> = ({
  loan,
  onClose,
  onSuccess,
}) => {
  const [returnNote, setReturnNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returnSuccessFines, setReturnSuccessFines] = useState<Fine[] | null>(null);

  // Initialize return state for each unreturned item
  const unreturnedItems = loan.items.filter(
    (it) => it.return_status !== 'RETURNED' && it.quantity_returned < it.quantity_issued
  );

  const [itemStates, setItemStates] = useState<Record<number, ItemReturnState>>(() => {
    const initial: Record<number, ItemReturnState> = {};
    unreturnedItems.forEach((it) => {
      const isIndiv = it.equipment_assignments && it.equipment_assignments.length > 0;
      const unitStates: Record<number, 'RETURN_GOOD' | 'RETURN_DAMAGED' | 'LOST' | 'NOT_RETURNED'> = {};

      if (isIndiv) {
        it.equipment_assignments.forEach((assignment) => {
          if (!assignment.returned_at) {
            // Default active units to RETURN_GOOD for convenient 1-click return
            unitStates[assignment.equipment_unit] = 'RETURN_GOOD';
          }
        });
      }

      const activeUnitCount = Object.keys(unitStates).length;
      const remainingBulkQty = Math.max(0, it.quantity_issued - it.quantity_returned - it.quantity_lost);

      initial[it.id] = {
        loanItemId: it.id,
        isIndividual: isIndiv,
        quantityReturned: isIndiv ? activeUnitCount : remainingBulkQty,
        quantityDamaged: 0,
        quantityLost: 0,
        unitStates,
        note: '',
      };
    });
    return initial;
  });

  const handleUnitStateChange = (
    itemId: number,
    unitId: number,
    state: 'RETURN_GOOD' | 'RETURN_DAMAGED' | 'LOST' | 'NOT_RETURNED'
  ) => {
    setItemStates((prev) => {
      const current = prev[itemId];
      if (!current) return prev;
      const updatedUnitStates = { ...current.unitStates, [unitId]: state };

      let retCount = 0;
      let damCount = 0;
      let lostCount = 0;

      Object.values(updatedUnitStates).forEach((st) => {
        if (st === 'RETURN_GOOD') retCount += 1;
        if (st === 'RETURN_DAMAGED') {
          retCount += 1;
          damCount += 1;
        }
        if (st === 'LOST') lostCount += 1;
      });

      return {
        ...prev,
        [itemId]: {
          ...current,
          unitStates: updatedUnitStates,
          quantityReturned: retCount,
          quantityDamaged: damCount,
          quantityLost: lostCount,
        },
      };
    });
  };

  const handleBulkQtyChange = (
    itemId: number,
    field: 'quantityReturned' | 'quantityDamaged' | 'quantityLost',
    val: number
  ) => {
    setItemStates((prev) => {
      const current = prev[itemId];
      if (!current) return prev;
      return {
        ...prev,
        [itemId]: {
          ...current,
          [field]: Math.max(0, val),
        },
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setError(null);

    // Build payload according to backend contract
    const itemsPayload: LoanReturnPayload['items'] = [];

    for (const it of unreturnedItems) {
      const st = itemStates[it.id];
      if (!st) continue;

      if (st.quantityReturned === 0 && st.quantityLost === 0) {
        continue; // Nothing being returned or reported lost for this item in this transaction
      }

      if (st.quantityDamaged > st.quantityReturned) {
        setError(`For item "${it.component_name}", damaged quantity cannot exceed returned quantity.`);
        return;
      }

      if (st.isIndividual) {
        const retUnits: number[] = [];
        const damUnits: number[] = [];
        const lostUnits: number[] = [];

        Object.entries(st.unitStates).forEach(([uidStr, stateVal]) => {
          const uid = Number(uidStr);
          if (stateVal === 'RETURN_GOOD') {
            retUnits.push(uid);
          } else if (stateVal === 'RETURN_DAMAGED') {
            retUnits.push(uid);
            damUnits.push(uid);
          } else if (stateVal === 'LOST') {
            lostUnits.push(uid);
          }
        });

        itemsPayload.push({
          loan_item_id: it.id,
          quantity_returned: retUnits.length,
          quantity_damaged: damUnits.length,
          quantity_lost: lostUnits.length,
          returned_unit_ids: retUnits,
          damaged_unit_ids: damUnits,
          lost_unit_ids: lostUnits,
          return_note: st.note || undefined,
        });
      } else {
        itemsPayload.push({
          loan_item_id: it.id,
          quantity_returned: st.quantityReturned,
          quantity_damaged: st.quantityDamaged,
          quantity_lost: st.quantityLost,
          return_note: st.note || undefined,
        });
      }
    }

    if (itemsPayload.length === 0) {
      setError('Please select at least one unit to return or report lost.');
      return;
    }

    setSubmitting(true);
    try {
      const updatedLoan = await loansApi.return(loan.id, {
        return_note: returnNote.trim() || undefined,
        items: itemsPayload,
      });

      // Fetch any newly assessed fines for this loan from the backend
      const finesListRes = await finesApi.list();
      const allFines = Array.isArray(finesListRes) ? finesListRes : finesListRes.results;
      const loanItemIds = new Set(loan.items.map((it) => it.id));
      const relevantFines = allFines.filter((f) => loanItemIds.has(f.loan_item));

      setReturnSuccessFines(relevantFines);
      setTimeout(() => {
        onSuccess(updatedLoan, relevantFines);
      }, 1800);
    } catch (err) {
      setError(formatApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '720px', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, #0891b2, #6366f1)',
              padding: '0.5rem',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <RotateCcw size={20} color="#ffffff" />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Process Return & Equipment Inspection
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                Loan <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>LOAN#{loan.id}</span> • Borrower: <strong style={{ color: 'var(--text-main)' }}>{loan.requester_name}</strong>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-ghost" style={{ padding: '0.4rem' }}>
            <X size={18} />
          </button>
        </div>

        {returnSuccessFines !== null ? (
          <div style={{ padding: '2rem 1rem', textAlign: 'center' }}>
            <CheckCircle2 size={48} color="var(--status-available)" style={{ margin: '0 auto 1rem' }} />
            <h3 style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-main)' }}>
              Return Processed Successfully!
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '0.5rem' }}>
              Inventory quantities and equipment statuses have been updated in the database.
            </p>

            {returnSuccessFines.length > 0 ? (
              <div style={{
                margin: '1.5rem auto 0',
                padding: '1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                maxWidth: '500px',
                textAlign: 'left',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171', fontWeight: 700, marginBottom: '0.5rem' }}>
                  <Receipt size={18} />
                  Authoritative Backend Fines Assessed ({returnSuccessFines.length})
                </div>
                {returnSuccessFines.map((f) => (
                  <div key={f.id} style={{ fontSize: '0.85rem', color: 'var(--text-main)', marginTop: '0.4rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{f.component_name} ({f.fine_type_display}):</span>
                    <strong style={{ color: '#f87171', fontFamily: 'var(--font-mono)' }}>₹{f.amount}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{
                margin: '1.5rem auto 0',
                padding: '0.85rem 1.25rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.2)',
                maxWidth: '440px',
                color: 'var(--status-available)',
                fontSize: '0.85rem',
              }}>
                No overdue or damage fines assessed.
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error && (
              <div className="alert alert-danger" style={{ marginBottom: '1.25rem' }}>
                <AlertCircle size={18} />
                <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.875rem' }}>{error}</div>
              </div>
            )}

            {/* List of unreturned items */}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Cpu size={16} color="var(--accent-cyan)" />
                Record Items Returned / Condition:
              </div>

              {unreturnedItems.length === 0 ? (
                <div className="glass-panel" style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-dim)' }}>
                  All items on this loan have already been returned.
                </div>
              ) : (
                unreturnedItems.map((item: LoanItem) => {
                  const state = itemStates[item.id];
                  if (!state) return null;
                  const isIndiv = state.isIndividual;
                  const remainingToReturn = item.quantity_issued - item.quantity_returned - item.quantity_lost;

                  return (
                    <div
                      key={item.id}
                      style={{
                        background: 'var(--bg-surface-elevated)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-md)',
                        padding: '1.25rem',
                        marginBottom: '1rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                            {item.component_name}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: '2px', fontFamily: 'var(--font-mono)' }}>
                            SKU: {item.component_sku} • Issued: {item.quantity_issued} • Returned So Far: {item.quantity_returned}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span className="badge badge-loan" style={{ fontSize: '0.7rem' }}>
                            {remainingToReturn} unit{remainingToReturn > 1 ? 's' : ''} outstanding
                          </span>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                            Due: {new Date(item.due_at).toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      {/* Serialized Units Condition Updates */}
                      {isIndiv ? (
                        <div style={{ marginTop: '0.75rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem' }}>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.5rem' }}>
                            Assigned Equipment Units:
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {item.equipment_assignments.filter((ea) => !ea.returned_at).map((ea) => {
                              const currentUnitState = state.unitStates[ea.equipment_unit] || 'RETURN_GOOD';

                              return (
                                <div
                                  key={ea.id}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    padding: '0.5rem 0.75rem',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    borderRadius: 'var(--radius-sm)',
                                    border: '1px solid var(--border-subtle)',
                                    fontSize: '0.85rem',
                                  }}
                                >
                                  <div>
                                    <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>
                                      {ea.asset_tag}
                                    </strong>
                                    {ea.serial_number && (
                                      <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', marginLeft: '6px' }}>
                                        (SN: {ea.serial_number})
                                      </span>
                                    )}
                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '8px' }}>
                                      Initial: {ea.condition_on_issue}
                                    </span>
                                  </div>

                                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                                    <select
                                      className="form-control"
                                      style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem', width: 'auto' }}
                                      value={currentUnitState}
                                      onChange={(e) =>
                                        handleUnitStateChange(
                                          item.id,
                                          ea.equipment_unit,
                                          e.target.value as 'RETURN_GOOD' | 'RETURN_DAMAGED' | 'LOST' | 'NOT_RETURNED'
                                        )
                                      }
                                    >
                                      <option value="RETURN_GOOD">Return: Good Condition</option>
                                      <option value="RETURN_DAMAGED">Return: Damaged (Inspect)</option>
                                      <option value="LOST">Report Lost</option>
                                      <option value="NOT_RETURNED">Not Returned (Keep Active)</option>
                                    </select>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        /* Bulk Quantities Input */
                        <div style={{
                          marginTop: '0.75rem',
                          borderTop: '1px solid var(--border-subtle)',
                          paddingTop: '0.75rem',
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 1fr)',
                          gap: '0.75rem',
                        }}>
                          <div>
                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Qty Returned</label>
                            <input
                              type="number"
                              min={0}
                              max={remainingToReturn}
                              className="form-control"
                              style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                              value={state.quantityReturned}
                              onChange={(e) =>
                                handleBulkQtyChange(item.id, 'quantityReturned', parseInt(e.target.value) || 0)
                              }
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Qty Damaged</label>
                            <input
                              type="number"
                              min={0}
                              max={state.quantityReturned}
                              className="form-control"
                              style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                              value={state.quantityDamaged}
                              onChange={(e) =>
                                handleBulkQtyChange(item.id, 'quantityDamaged', parseInt(e.target.value) || 0)
                              }
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Qty Lost</label>
                            <input
                              type="number"
                              min={0}
                              max={Math.max(0, remainingToReturn - state.quantityReturned)}
                              className="form-control"
                              style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                              value={state.quantityLost}
                              onChange={(e) =>
                                handleBulkQtyChange(item.id, 'quantityLost', parseInt(e.target.value) || 0)
                              }
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Return Notes */}
            <div className="form-group" style={{ marginBottom: '1.5rem' }}>
              <label className="form-label">Return Inspection Note (Optional)</label>
              <textarea
                className="form-control"
                rows={2}
                placeholder="Notes on physical condition, cables returned, accessories checked..."
                value={returnNote}
                onChange={(e) => setReturnNote(e.target.value)}
              />
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.75rem 1rem',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(99, 102, 241, 0.08)',
              border: '1px solid rgba(99, 102, 241, 0.2)',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
              marginBottom: '1.5rem',
            }}>
              <AlertTriangle size={16} color="var(--accent-indigo)" />
              <span>
                Fines for late returns or damaged items are calculated deterministically by the laboratory policy engine and will be assessed upon submission.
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
                disabled={submitting || unreturnedItems.length === 0}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Processing Return...
                  </>
                ) : (
                  <>
                    <RotateCcw size={16} /> Complete Return
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

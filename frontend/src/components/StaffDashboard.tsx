import React, { useEffect, useState } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  ThumbsUp,
  ThumbsDown,
  User,
  PackageCheck,
  RotateCcw,
  Receipt,
  Scale,
  AlertTriangle,
} from 'lucide-react';
import {
  borrowRequestsApi,
  finesApi,
  disputesApi,
  loansApi,
  formatApiErrorMessage,
} from '../api/client';
import type {
  BorrowRequest,
  Dispute,
  Fine,
  Loan,
} from '../api/types';
import { IssueLoanModal } from './IssueLoanModal';
import { LoanReturnModal } from './LoanReturnModal';
import { ResolveDisputeModal } from './ResolveDisputeModal';

type StaffTab = 'requests' | 'loans' | 'fines';

export const StaffDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<StaffTab>('requests');

  // Requests state
  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);

  // Loans state
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loansLoading, setLoansLoading] = useState(false);
  const [loanStatusFilter, setLoanStatusFilter] = useState<string>('ALL');

  // Fines & Disputes state
  const [fines, setFines] = useState<Fine[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [finesLoading, setFinesLoading] = useState(false);
  const [fineStatusFilter, setFineStatusFilter] = useState<string>('ALL');

  // General error & action feedback
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modals state
  const [issueLoanReq, setIssueLoanReq] = useState<BorrowRequest | null>(null);
  const [activeReturnLoan, setActiveReturnLoan] = useState<Loan | null>(null);
  const [activeResolveDispute, setActiveResolveDispute] = useState<Dispute | null>(null);

  // Decision Modal state (Approve/Reject)
  const [activeDecisionReq, setActiveDecisionReq] = useState<BorrowRequest | null>(null);
  const [decisionType, setDecisionType] = useState<'approve' | 'reject'>('approve');
  const [reviewNote, setReviewNote] = useState('');
  const [decisionSubmitting, setDecisionSubmitting] = useState(false);

  // Data fetching functions
  const fetchRequests = async () => {
    setRequestsLoading(true);
    try {
      const res = await borrowRequestsApi.list();
      const list = Array.isArray(res) ? res : res.results;
      setRequests(list);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setRequestsLoading(false);
    }
  };

  const fetchLoans = async () => {
    setLoansLoading(true);
    try {
      const res = await loansApi.list();
      const list = Array.isArray(res) ? res : res.results;
      setLoans(list);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoansLoading(false);
    }
  };

  const fetchFinesAndDisputes = async () => {
    setFinesLoading(true);
    try {
      const [finesRes, disputesRes] = await Promise.all([
        finesApi.list(),
        disputesApi.list(),
      ]);
      setFines(Array.isArray(finesRes) ? finesRes : finesRes.results);
      setDisputes(Array.isArray(disputesRes) ? disputesRes : disputesRes.results);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setFinesLoading(false);
    }
  };

  const refreshAll = () => {
    setError(null);
    setSuccessMsg(null);
    if (activeTab === 'requests') fetchRequests();
    if (activeTab === 'loans') fetchLoans();
    if (activeTab === 'fines') fetchFinesAndDisputes();
  };

  useEffect(() => {
    if (activeTab === 'requests') {
      fetchRequests();
    } else if (activeTab === 'loans') {
      fetchLoans();
    } else if (activeTab === 'fines') {
      fetchFinesAndDisputes();
    }
  }, [activeTab]);

  // Request Decision handlers
  const handleOpenDecision = (req: BorrowRequest, type: 'approve' | 'reject') => {
    setActiveDecisionReq(req);
    setDecisionType(type);
    setReviewNote(type === 'approve' ? 'Approved for laboratory coursework.' : '');
  };

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDecisionReq || decisionSubmitting) return;

    setDecisionSubmitting(true);
    setError(null);
    try {
      if (decisionType === 'approve') {
        await borrowRequestsApi.approve(activeDecisionReq.id, {
          review_note: reviewNote,
        });
        setSuccessMsg(`Request REQ#${activeDecisionReq.id} approved successfully.`);
      } else {
        if (!reviewNote.trim()) {
          alert('A review note is required when rejecting a request.');
          setDecisionSubmitting(false);
          return;
        }
        await borrowRequestsApi.reject(activeDecisionReq.id, {
          review_note: reviewNote.trim(),
        });
        setSuccessMsg(`Request REQ#${activeDecisionReq.id} rejected.`);
      }

      setActiveDecisionReq(null);
      await fetchRequests();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setDecisionSubmitting(false);
    }
  };

  // Fine Actions
  const handleWaiveFine = async (fineId: number) => {
    if (!window.confirm(`Are you sure you want to waive fine FINE#${fineId}?`)) return;
    try {
      await finesApi.waive(fineId);
      setSuccessMsg(`Fine FINE#${fineId} waived successfully.`);
      fetchFinesAndDisputes();
    } catch (err) {
      alert(formatApiErrorMessage(err));
    }
  };

  const handlePayFine = async (fineId: number) => {
    if (!window.confirm(`Mark fine FINE#${fineId} as paid?`)) return;
    try {
      await finesApi.pay(fineId);
      setSuccessMsg(`Fine FINE#${fineId} marked as paid.`);
      fetchFinesAndDisputes();
    } catch (err) {
      alert(formatApiErrorMessage(err));
    }
  };

  // Filter requests
  const pendingRequests = requests.filter(
    (r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW'
  );
  const approvedAwaitingIssuance = requests.filter(
    (r) => r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED'
  );
  const historicalRequests = requests.filter(
    (r) => r.status === 'REJECTED' || r.status === 'FULFILLED' || r.status === 'CANCELLED'
  );

  // Filter loans
  const filteredLoans = loans.filter((l) => {
    if (loanStatusFilter === 'ALL') return true;
    return l.status === loanStatusFilter;
  });

  // Filter fines
  const filteredFines = fines.filter((f) => {
    if (fineStatusFilter === 'ALL') return true;
    return f.status === fineStatusFilter;
  });

  return (
    <div>
      {/* Header: Large text-led serif statement with inward italic sub-statement */}
      <div style={{ marginBottom: '2.5rem' }}>
        <h1 className="statement-lead">
          Faculty &amp; Operations Center
        </h1>
        <span className="statement-italic">
          Borrowing authorization, equipment custody, and return inspections
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', marginTop: '1.25rem', alignItems: 'baseline' }}>
          <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', lineHeight: 'var(--dp-typography-body-leading)', maxWidth: '620px' }}>
            Authorize requests, issue equipment loans, process returns &amp; inspections, and arbitrate fines.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <button onClick={refreshAll} className="btn btn-secondary">
              <RefreshCw size={15} /> Refresh Data
            </button>
          </div>
        </div>
        <hr className="gold-rule" />
      </div>

      {/* Top Navigation Subtabs */}
      <div style={{
        display: 'flex',
        gap: '0.5rem',
        borderBottom: '1px solid var(--border-subtle)',
        marginBottom: '2rem',
        paddingBottom: '0.5rem',
      }}>
        <button
          onClick={() => setActiveTab('requests')}
          className={`btn ${activeTab === 'requests' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <Clock size={16} />
          Requests & Issuance
          {pendingRequests.length + approvedAwaitingIssuance.length > 0 && (
            <span style={{
              background: 'rgba(255, 255, 255, 0.2)',
              borderRadius: '10px',
              padding: '1px 7px',
              fontSize: '0.75rem',
              marginLeft: '4px',
            }}>
              {pendingRequests.length + approvedAwaitingIssuance.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('loans')}
          className={`btn ${activeTab === 'loans' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <PackageCheck size={16} />
          Active Loans & Returns
          {loans.filter((l) => l.status === 'OPEN' || l.status === 'PARTIALLY_RETURNED').length > 0 && (
            <span style={{
              background: 'rgba(255, 255, 255, 0.2)',
              borderRadius: '10px',
              padding: '1px 7px',
              fontSize: '0.75rem',
              marginLeft: '4px',
            }}>
              {loans.filter((l) => l.status === 'OPEN' || l.status === 'PARTIALLY_RETURNED').length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('fines')}
          className={`btn ${activeTab === 'fines' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <Receipt size={16} />
          Fines & Disputes
          {disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW').length > 0 && (
            <span style={{
              background: 'rgba(245, 158, 11, 0.3)',
              color: 'var(--status-reserved)',
              borderRadius: '10px',
              padding: '1px 7px',
              fontSize: '0.75rem',
              marginLeft: '4px',
            }}>
              {disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW').length}
            </span>
          )}
        </button>
      </div>

      {/* Notifications */}
      {error && (
        <div className="alert alert-danger" style={{ marginBottom: '1.5rem' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="alert alert-success" style={{ marginBottom: '1.5rem' }}>
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 1: REQUESTS & ISSUANCE                              */}
      {/* ======================================================== */}
      {activeTab === 'requests' && (
        <div>
          {/* Section A: Pending Review Requests */}
          <div style={{ marginBottom: '3rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Clock size={20} color="var(--status-reserved)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Pending Review ({pendingRequests.length})
              </h2>
            </div>

            {requestsLoading ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
                <Loader2 size={32} className="spin" color="var(--accent-cyan)" />
              </div>
            ) : pendingRequests.length === 0 ? (
              <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center' }}>
                <CheckCircle2 size={32} color="var(--status-available)" style={{ margin: '0 auto 0.5rem' }} />
                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>No pending review requests</h3>
                <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                  All incoming borrowing requests have been reviewed.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {pendingRequests.map((req) => (
                  <div key={req.id} className="glass-panel" style={{ padding: '1.35rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                            REQ#{req.id}
                          </span>
                          <span className="badge badge-reserved">{req.status_display}</span>
                        </div>
                        <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.4rem' }}>
                          {req.lab_name}
                        </h3>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginTop: '0.4rem', fontSize: '0.825rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                          <span>
                            <User size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                            Requester: <strong style={{ color: 'var(--text-main)' }}>{req.requester_name || req.requester_username}</strong>
                          </span>
                          <span>
                            Purpose: <strong style={{ color: 'var(--text-muted)' }}>{req.purpose_display}</strong>
                          </span>
                          <span>
                            Submitted: {new Date(req.submitted_at).toLocaleDateString()}
                          </span>
                        </div>
                        {req.purpose_description && (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                            "{req.purpose_description}"
                          </p>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '0.75rem' }}>
                        <button
                          onClick={() => handleOpenDecision(req, 'approve')}
                          className="btn btn-primary"
                          style={{ background: 'linear-gradient(135deg, #059669, #10b981)', padding: '0.55rem 1rem' }}
                        >
                          <ThumbsUp size={16} /> Approve
                        </button>
                        <button
                          onClick={() => handleOpenDecision(req, 'reject')}
                          className="btn btn-danger"
                          style={{ padding: '0.55rem 1rem' }}
                        >
                          <ThumbsDown size={16} /> Reject
                        </button>
                      </div>
                    </div>

                    {req.items && req.items.length > 0 && (
                      <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.4rem' }}>
                          Requested Hardware Items:
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                          {req.items.map((it) => (
                            <div
                              key={it.id}
                              style={{
                                background: 'var(--bg-surface-elevated)',
                                padding: '0.4rem 0.75rem',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.825rem',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <strong>{it.component_name}</strong>: {it.requested_quantity} unit(s) ({it.component_tracking_mode})
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section B: Approved Requests Ready for Loan Issuance */}
          <div style={{ marginBottom: '3rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <PackageCheck size={20} color="var(--status-available)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Approved Requests — Ready to Issue Loans ({approvedAwaitingIssuance.length})
              </h2>
            </div>

            {approvedAwaitingIssuance.length === 0 ? (
              <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center' }}>
                <CheckCircle2 size={32} color="var(--status-available)" style={{ margin: '0 auto 0.5rem' }} />
                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>No approved requests waiting for issuance</h3>
                <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                  All approved requests have already been fulfilled into active loans.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {approvedAwaitingIssuance.map((req) => (
                  <div key={req.id} className="glass-panel" style={{ padding: '1.35rem', borderLeft: '4px solid var(--status-available)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                            REQ#{req.id}
                          </span>
                          <span className="badge badge-available">{req.status_display}</span>
                        </div>
                        <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.4rem' }}>
                          {req.lab_name}
                        </h3>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginTop: '0.4rem', fontSize: '0.825rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                          <span>
                            Borrower: <strong style={{ color: 'var(--text-main)' }}>{req.requester_name || req.requester_username}</strong>
                          </span>
                          <span>
                            Purpose: <strong style={{ color: 'var(--text-muted)' }}>{req.purpose_display}</strong>
                          </span>
                          <span>
                            Reviewed By: <strong style={{ color: 'var(--text-muted)' }}>{req.reviewed_by_name || 'Staff'}</strong>
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => setIssueLoanReq(req)}
                        className="btn btn-primary"
                        style={{ background: 'linear-gradient(135deg, #059669, #10b981)', padding: '0.6rem 1.25rem' }}
                      >
                        <PackageCheck size={18} /> Issue Loan Now
                      </button>
                    </div>

                    {req.items && req.items.length > 0 && (
                      <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.4rem' }}>
                          Approved Equipment Allocated:
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                          {req.items.map((it) => (
                            <div
                              key={it.id}
                              style={{
                                background: 'var(--bg-surface-elevated)',
                                padding: '0.4rem 0.75rem',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.825rem',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <strong>{it.component_name}</strong>: {it.approved_quantity} approved ({it.component_tracking_mode})
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section C: Historical Reviews */}
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '1rem' }}>
              Historical Completed Requests ({historicalRequests.length})
            </h2>
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Lab</th>
                    <th>Requester</th>
                    <th>Purpose</th>
                    <th>Status</th>
                    <th>Submitted</th>
                    <th>Reviewed By</th>
                  </tr>
                </thead>
                <tbody>
                  {historicalRequests.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>REQ#{r.id}</td>
                      <td>{r.lab_name}</td>
                      <td>{r.requester_name || r.requester_username}</td>
                      <td>{r.purpose_display}</td>
                      <td>
                        <span className={`badge ${
                          r.status === 'FULFILLED' ? 'badge-student' : r.status === 'REJECTED' ? 'badge-danger' : 'badge-neutral'
                        }`}>
                          {r.status_display}
                        </span>
                      </td>
                      <td>{new Date(r.submitted_at).toLocaleDateString()}</td>
                      <td>{r.reviewed_by_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: ACTIVE LOANS & RETURNS                           */}
      {/* ======================================================== */}
      {activeTab === 'loans' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Laboratory Loans & Returns
              </h2>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem', marginTop: '2px' }}>
                Manage physical equipment custody, monitor due dates, and process item condition inspections.
              </p>
            </div>

            {/* Filter buttons */}
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              {['ALL', 'OPEN', 'PARTIALLY_RETURNED', 'RETURNED'].map((st) => (
                <button
                  key={st}
                  onClick={() => setLoanStatusFilter(st)}
                  className={`btn ${loanStatusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem' }}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          {loansLoading ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <Loader2 size={32} className="spin" color="var(--accent-cyan)" />
            </div>
          ) : filteredLoans.length === 0 ? (
            <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
              <PackageCheck size={36} color="var(--text-dim)" style={{ margin: '0 auto 0.75rem' }} />
              <h3 style={{ fontSize: '1.1rem', color: 'var(--text-main)' }}>No loans found</h3>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                No records matching the filter "{loanStatusFilter}".
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {filteredLoans.map((loan) => {
                const isOverdue = loan.items.some(
                  (it) => it.return_status !== 'RETURNED' && new Date(it.due_at) < new Date()
                );
                const canReturn = loan.status === 'OPEN' || loan.status === 'PARTIALLY_RETURNED';

                return (
                  <div
                    key={loan.id}
                    className="glass-panel"
                    style={{
                      padding: '1.5rem',
                      borderLeft: isOverdue
                        ? '4px solid #ef4444'
                        : loan.status === 'RETURNED'
                        ? '4px solid var(--status-available)'
                        : '4px solid var(--status-loan)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '1.1rem' }}>
                            LOAN#{loan.id}
                          </span>
                          <span className={`badge ${
                            loan.status === 'RETURNED' ? 'badge-available' : isOverdue ? 'badge-danger' : 'badge-loan'
                          }`}>
                            {loan.status_display}
                          </span>
                          {isOverdue && (
                            <span className="badge badge-danger" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <AlertTriangle size={12} /> Overdue Return
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                          <span>
                            Borrower: <strong style={{ color: 'var(--text-main)' }}>{loan.requester_name}</strong>
                          </span>
                          <span>
                            Issued By: <strong style={{ color: 'var(--text-muted)' }}>{loan.issued_by_name || 'Staff'}</strong>
                          </span>
                          <span>
                            Issued Date: {new Date(loan.issued_at).toLocaleDateString()}
                          </span>
                          {loan.items[0]?.due_at && (
                            <span style={{ color: isOverdue ? '#f87171' : 'var(--text-muted)' }}>
                              Due Date: <strong style={{ fontFamily: 'var(--font-mono)' }}>{new Date(loan.items[0].due_at).toLocaleDateString()}</strong>
                            </span>
                          )}
                        </div>

                        {loan.issue_note && (
                          <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)', marginTop: '0.5rem', fontStyle: 'italic' }}>
                            Note: "{loan.issue_note}"
                          </div>
                        )}
                      </div>

                      {canReturn && (
                        <button
                          onClick={() => setActiveReturnLoan(loan)}
                          className="btn btn-primary"
                          style={{ padding: '0.6rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                        >
                          <RotateCcw size={16} /> Process Return
                        </button>
                      )}
                    </div>

                    {/* Loan Line Items */}
                    <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.65rem' }}>
                        Borrowed Items & Equipment Units:
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        {loan.items.map((it) => (
                          <div
                            key={it.id}
                            style={{
                              background: 'var(--bg-surface-elevated)',
                              borderRadius: 'var(--radius-sm)',
                              padding: '0.75rem 1rem',
                              border: '1px solid var(--border-subtle)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '0.75rem',
                            }}
                          >
                            <div>
                              <strong style={{ color: 'var(--text-main)', fontSize: '0.9rem' }}>
                                {it.component_name}
                              </strong>
                              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--text-dim)', marginLeft: '8px' }}>
                                ({it.component_sku})
                              </span>

                              {/* Show assigned serialized tags if available */}
                              {it.equipment_assignments && it.equipment_assignments.length > 0 && (
                                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                                  {it.equipment_assignments.map((ea) => (
                                    <span
                                      key={ea.id}
                                      style={{
                                        fontSize: '0.75rem',
                                        background: ea.returned_at ? 'rgba(16, 185, 129, 0.1)' : 'rgba(59, 130, 246, 0.1)',
                                        color: ea.returned_at ? 'var(--status-available)' : 'var(--accent-cyan)',
                                        border: `1px solid ${ea.returned_at ? 'rgba(16, 185, 129, 0.25)' : 'rgba(59, 130, 246, 0.25)'}`,
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        fontFamily: 'var(--font-mono)',
                                      }}
                                    >
                                      {ea.asset_tag} {ea.returned_at ? '✓ Returned' : `(${ea.condition_on_issue})`}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                              <div style={{ fontSize: '0.85rem' }}>
                                <div>
                                  Issued: <strong>{it.quantity_issued}</strong> • Returned: <strong style={{ color: 'var(--status-available)' }}>{it.quantity_returned}</strong>
                                </div>
                                {it.quantity_damaged > 0 && (
                                  <div style={{ color: '#f87171', fontSize: '0.75rem' }}>
                                    Damaged: {it.quantity_damaged}
                                  </div>
                                )}
                                {it.quantity_lost > 0 && (
                                  <div style={{ color: '#f87171', fontSize: '0.75rem' }}>
                                    Lost: {it.quantity_lost}
                                  </div>
                                )}
                              </div>
                              <span className={`badge ${
                                it.return_status === 'RETURNED' ? 'badge-available' : 'badge-reserved'
                              }`}>
                                {it.return_status_display}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: FINES & DISPUTES                                 */}
      {/* ======================================================== */}
      {activeTab === 'fines' && (
        <div>
          {/* Disputes Section */}
          <div style={{ marginBottom: '3rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Scale size={20} color="var(--accent-indigo)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Student Disputes Pending Resolution ({disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW').length})
              </h2>
            </div>

            {finesLoading ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
                <Loader2 size={28} className="spin" color="var(--accent-cyan)" />
              </div>
            ) : disputes.length === 0 ? (
              <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center' }}>
                <CheckCircle2 size={32} color="var(--status-available)" style={{ margin: '0 auto 0.5rem' }} />
                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>No student disputes</h3>
                <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                  No active disputes filed against laboratory fines.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {disputes.map((d) => {
                  const isPending = d.status === 'OPEN' || d.status === 'UNDER_REVIEW';

                  return (
                    <div
                      key={d.id}
                      className="glass-panel"
                      style={{
                        padding: '1.35rem',
                        borderLeft: isPending ? '4px solid var(--status-reserved)' : '4px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                              DISPUTE#{d.id}
                            </span>
                            <span className={`badge ${
                              d.status === 'UPHELD'
                                ? 'badge-available'
                                : d.status === 'REJECTED'
                                ? 'badge-danger'
                                : 'badge-reserved'
                            }`}>
                              {d.status_display}
                            </span>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                              Raised {new Date(d.created_at).toLocaleDateString()}
                            </span>
                          </div>

                          <div style={{ marginTop: '0.5rem', fontSize: '0.875rem' }}>
                            Student: <strong style={{ color: 'var(--text-main)' }}>{d.raised_by_name || d.raised_by_username}</strong>
                            {d.fine_details && (
                              <span style={{ marginLeft: '1rem', color: 'var(--text-dim)' }}>
                                Fine: <strong style={{ color: '#f87171', fontFamily: 'var(--font-mono)' }}>₹{d.fine_details.amount}</strong> ({d.fine_details.component_name} - {d.fine_details.fine_type_display})
                              </span>
                            )}
                          </div>

                          <div style={{ marginTop: '0.65rem', padding: '0.65rem 0.85rem', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem', color: 'var(--text-main)' }}>
                            <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', display: 'block', marginBottom: '2px' }}>Student Explanation:</span>
                            "{d.description}"
                          </div>

                          {d.resolution_note && (
                            <div style={{ marginTop: '0.5rem', fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                              <strong>Resolution Note:</strong> {d.resolution_note} {d.resolved_by_name && `(by ${d.resolved_by_name})`}
                            </div>
                          )}
                        </div>

                        {isPending && (
                          <button
                            onClick={() => setActiveResolveDispute(d)}
                            className="btn btn-primary"
                            style={{ background: 'linear-gradient(135deg, #6366f1, #4f46e5)', padding: '0.55rem 1rem' }}
                          >
                            <Scale size={16} /> Resolve Dispute
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Fines Section */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Receipt size={20} color="var(--accent-cyan)" />
                <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  Assessed Fines ({fines.length})
                </h2>
              </div>

              {/* Status filter */}
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                {['ALL', 'OPEN', 'DISPUTED', 'WAIVED', 'PAID'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setFineStatusFilter(st)}
                    className={`btn ${fineStatusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Fine ID</th>
                    <th>Borrower</th>
                    <th>Component</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Assessed Date</th>
                    <th>Staff Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFines.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-dim)' }}>
                        No fines matching this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredFines.map((fine) => (
                      <tr key={fine.id}>
                        <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>FINE#{fine.id}</td>
                        <td>{fine.recipient_name || fine.recipient_username}</td>
                        <td>{fine.component_name}</td>
                        <td>
                          <span className="badge badge-reserved" style={{ fontSize: '0.7rem' }}>
                            {fine.fine_type_display}
                          </span>
                        </td>
                        <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#f87171' }}>
                          ₹{fine.amount}
                        </td>
                        <td>
                          <span className={`badge ${
                            fine.status === 'PAID'
                              ? 'badge-available'
                              : fine.status === 'WAIVED'
                              ? 'badge-neutral'
                              : fine.status === 'DISPUTED'
                              ? 'badge-faculty'
                              : 'badge-danger'
                          }`}>
                            {fine.status_display}
                          </span>
                        </td>
                        <td style={{ maxWidth: '240px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {fine.reason}
                        </td>
                        <td style={{ fontSize: '0.8rem' }}>
                          {new Date(fine.assessed_at).toLocaleDateString()}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            {(fine.status === 'OPEN' || fine.status === 'DISPUTED') && (
                              <button
                                onClick={() => handleWaiveFine(fine.id)}
                                className="btn btn-secondary"
                                style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                                title="Waive fine according to laboratory policy"
                              >
                                Waive
                              </button>
                            )}
                            {fine.status === 'OPEN' && (
                              <button
                                onClick={() => handlePayFine(fine.id)}
                                className="btn btn-primary"
                                style={{ background: '#059669', padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                                title="Record fine payment"
                              >
                                Mark Paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Decision Modal (Approve / Reject) */}
      {activeDecisionReq && (
        <div className="modal-overlay" onClick={() => setActiveDecisionReq(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.5rem' }}>
              {decisionType === 'approve' ? 'Approve Borrowing Request' : 'Reject Borrowing Request'}
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-dim)', marginBottom: '1.5rem' }}>
              {decisionType === 'approve'
                ? `Authorizing REQ#${activeDecisionReq.id} will reserve active bulk stock and assign equipment units.`
                : `Rejecting REQ#${activeDecisionReq.id} will decline the request.`}
            </p>

            <form onSubmit={handleDecisionSubmit}>
              <div className="form-group">
                <label className="form-label">
                  Review Note {decisionType === 'reject' && <span style={{ color: '#f87171' }}>*</span>}
                </label>
                <textarea
                  className="form-control"
                  rows={3}
                  required={decisionType === 'reject'}
                  placeholder={decisionType === 'approve' ? 'Optional approval note' : 'State reason for rejection...'}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button
                  type="button"
                  onClick={() => setActiveDecisionReq(null)}
                  className="btn btn-secondary"
                  disabled={decisionSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={decisionType === 'approve' ? 'btn btn-primary' : 'btn btn-danger'}
                  disabled={decisionSubmitting}
                >
                  {decisionSubmitting ? (
                    <>
                      <Loader2 size={16} className="spin" /> Processing...
                    </>
                  ) : decisionType === 'approve' ? (
                    'Confirm Approval'
                  ) : (
                    'Confirm Rejection'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Loan Modal */}
      {issueLoanReq && (
        <IssueLoanModal
          borrowRequest={issueLoanReq}
          onClose={() => setIssueLoanReq(null)}
          onSuccess={(loan) => {
            setIssueLoanReq(null);
            setSuccessMsg(`Loan LOAN#${loan.id} issued successfully! Equipment custody is now active.`);
            fetchRequests();
            fetchLoans();
            setActiveTab('loans');
          }}
        />
      )}

      {/* Return & Inspection Modal */}
      {activeReturnLoan && (
        <LoanReturnModal
          loan={activeReturnLoan}
          onClose={() => setActiveReturnLoan(null)}
          onSuccess={(_updatedLoan, _fines) => {
            setActiveReturnLoan(null);
            setSuccessMsg(`Loan LOAN#${activeReturnLoan.id} return processed successfully.`);
            fetchLoans();
            fetchFinesAndDisputes();
          }}
        />
      )}

      {/* Resolve Dispute Modal */}
      {activeResolveDispute && (
        <ResolveDisputeModal
          dispute={activeResolveDispute}
          onClose={() => setActiveResolveDispute(null)}
          onSuccess={(resolved) => {
            setActiveResolveDispute(null);
            setSuccessMsg(`Dispute DISPUTE#${resolved.id} resolved as ${resolved.status_display}.`);
            fetchFinesAndDisputes();
          }}
        />
      )}
    </div>
  );
};

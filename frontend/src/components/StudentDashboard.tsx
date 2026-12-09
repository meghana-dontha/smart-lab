import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Ban,
  Loader2,
  RefreshCw,
  PlusCircle,
  PackageCheck,
  Receipt,
  Scale,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';
import {
  borrowRequestsApi,
  disputesApi,
  finesApi,
  loansApi,
  formatApiErrorMessage,
} from '../api/client';
import type {
  BorrowRequest,
  Dispute,
  Fine,
  Loan,
} from '../api/types';
import { DisputeFineModal } from './DisputeFineModal';

interface StudentDashboardProps {
  onOpenNewRequest: () => void;
  activeSection?: StudentTab;
  onSectionChange?: (tab: StudentTab) => void;
  onNavigateToCatalogue?: () => void;
}

export type StudentTab = 'requests' | 'loans' | 'fines';

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  onOpenNewRequest,
  activeSection,
  onSectionChange,
  onNavigateToCatalogue,
}) => {
  const [activeTab, setActiveTab] = useState<StudentTab>(activeSection || 'requests');

  useEffect(() => {
    if (activeSection && activeSection !== activeTab) {
      setActiveTab(activeSection);
    }
  }, [activeSection]);

  const handleTabChange = (tab: StudentTab) => {
    setActiveTab(tab);
    if (onSectionChange) {
      onSectionChange(tab);
    }
  };

  // Requests state
  const [requests, setRequests] = useState<BorrowRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  // Loans state
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loansLoading, setLoansLoading] = useState(false);

  // Fines & Disputes state
  const [fines, setFines] = useState<Fine[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [finesLoading, setFinesLoading] = useState(false);
  const [disputeFineTarget, setDisputeFineTarget] = useState<Fine | null>(null);

  // Error and feedback
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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

  const toggleExpand = (id: number) => {
    const next = new Set(expandedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setExpandedIds(next);
  };

  const handleCancelRequest = async (id: number) => {
    if (!window.confirm('Are you sure you want to cancel this borrow request? Any reserved stock will be released.')) {
      return;
    }

    setActionLoadingId(id);
    try {
      await borrowRequestsApi.cancel(id);
      setSuccessMsg(`Request REQ#${id} cancelled successfully.`);
      await fetchRequests();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleWithdrawDispute = async (disputeId: number) => {
    if (!window.confirm(`Are you sure you want to withdraw dispute DISPUTE#${disputeId}? The fine will return to OPEN status.`)) {
      return;
    }

    try {
      await disputesApi.withdraw(disputeId);
      setSuccessMsg(`Dispute DISPUTE#${disputeId} withdrawn.`);
      fetchFinesAndDisputes();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    }
  };

  // Metrics
  const pendingCount = requests.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length;
  const approvedCount = requests.filter((r) => r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED').length;
  const activeLoansCount = loans.filter((l) => l.status === 'OPEN' || l.status === 'PARTIALLY_RETURNED').length;
  const openFinesCount = fines.filter((f) => f.status === 'OPEN' || f.status === 'DISPUTED').length;

  const getStatusBadge = (status: string, display: string) => {
    switch (status) {
      case 'APPROVED':
        return <span className="badge badge-available"><CheckCircle2 size={12} /> {display}</span>;
      case 'PARTIALLY_APPROVED':
        return <span className="badge badge-faculty"><CheckCircle2 size={12} /> {display}</span>;
      case 'SUBMITTED':
      case 'UNDER_REVIEW':
        return <span className="badge badge-reserved"><Clock size={12} /> {display}</span>;
      case 'REJECTED':
        return <span className="badge badge-danger"><XCircle size={12} /> {display}</span>;
      case 'CANCELLED':
        return <span className="badge badge-neutral"><Ban size={12} /> {display}</span>;
      case 'FULFILLED':
        return <span className="badge badge-student"><CheckCircle2 size={12} /> {display}</span>;
      default:
        return <span className="badge badge-neutral">{display}</span>;
    }
  };

  return (
    <div>
      {/* Title & Actions: Large text-led serif statement with inward italic sub-statement */}
      <div style={{ marginBottom: '2.5rem' }}>
        <h1 className="statement-lead">
          Student Lab Center
        </h1>
        <span className="statement-italic">
          Borrowing requests, active equipment custody, and fine adjudication
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', marginTop: '1.25rem', alignItems: 'baseline' }}>
          <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', lineHeight: 'var(--dp-typography-body-leading)', maxWidth: '620px' }}>
            Track borrowing approvals, view custody of active equipment, monitor due dates, and resolve fines.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-start' }}>
            <button onClick={refreshAll} className="btn btn-secondary" title="Refresh">
              <RefreshCw size={15} />
            </button>
            <button onClick={onOpenNewRequest} className="btn btn-primary">
              <PlusCircle size={15} />
              New Borrow Request
            </button>
          </div>
        </div>
        <hr className="gold-rule" />
      </div>

      {/* Metrics Row: Serif numbers and uppercase sans labels */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
        <div
          onClick={() => handleTabChange('requests')}
          className="glass-panel"
          style={{ padding: '1.5rem', cursor: 'pointer', borderColor: activeTab === 'requests' ? 'var(--dp-color-accent)' : undefined }}
          title="View My Requests"
        >
          <div className="metadata-label">Active Requests</div>
          <div style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '2.4rem', fontWeight: 400, color: 'var(--dp-color-ink)', marginTop: '0.25rem', lineHeight: 1 }}>
            {pendingCount + approvedCount}
          </div>
        </div>
        <div
          onClick={() => handleTabChange('requests')}
          className="glass-panel"
          style={{ padding: '1.5rem', cursor: 'pointer', borderColor: activeTab === 'requests' ? 'var(--dp-color-accent)' : undefined }}
          title="View Approved Requests"
        >
          <div className="metadata-label">Approved / Ready</div>
          <div style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '2.4rem', fontWeight: 400, color: 'var(--status-available)', marginTop: '0.25rem', lineHeight: 1 }}>
            {approvedCount}
          </div>
        </div>
        <div
          onClick={() => handleTabChange('loans')}
          className="glass-panel"
          style={{ padding: '1.5rem', cursor: 'pointer', borderColor: activeTab === 'loans' ? 'var(--dp-color-accent)' : undefined }}
          title="View My Loans"
        >
          <div className="metadata-label">Active Loans</div>
          <div style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '2.4rem', fontWeight: 400, color: 'var(--status-loan)', marginTop: '0.25rem', lineHeight: 1 }}>
            {activeLoansCount}
          </div>
        </div>
        <div
          onClick={() => handleTabChange('fines')}
          className="glass-panel"
          style={{ padding: '1.5rem', cursor: 'pointer', borderColor: activeTab === 'fines' ? 'var(--dp-color-accent)' : undefined }}
          title="View My Fines & Disputes"
        >
          <div className="metadata-label">Outstanding Fines</div>
          <div style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '2.4rem', fontWeight: 400, color: openFinesCount > 0 ? 'var(--status-danger)' : 'var(--dp-color-ink-muted)', marginTop: '0.25rem', lineHeight: 1 }}>
            {openFinesCount}
          </div>
        </div>
      </div>

      {/* Subtabs */}
      <div style={{
        display: 'flex',
        gap: '0.5rem',
        borderBottom: '1px solid var(--border-subtle)',
        marginBottom: '2rem',
        paddingBottom: '0.5rem',
        flexWrap: 'wrap',
      }}>
        <button
          id="student-tab-requests"
          onClick={() => handleTabChange('requests')}
          className={`btn ${activeTab === 'requests' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <BookOpen size={16} />
          My Requests ({requests.length})
        </button>

        <button
          id="student-tab-loans"
          onClick={() => handleTabChange('loans')}
          className={`btn ${activeTab === 'loans' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <PackageCheck size={16} />
          My Loans & Returns ({loans.length})
        </button>

        <button
          id="student-tab-fines"
          onClick={() => handleTabChange('fines')}
          className={`btn ${activeTab === 'fines' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.55rem 1.15rem' }}
        >
          <Receipt size={16} />
          My Fines & Disputes ({fines.length})
        </button>
      </div>

      {/* Error / Success Feedback */}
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
      {/* TAB 1: BORROW REQUESTS                                  */}
      {/* ======================================================== */}
      {activeTab === 'requests' && (
        <div>
          {requestsLoading ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <Loader2 size={32} className="spin" color="var(--accent-cyan)" />
            </div>
          ) : requests.length === 0 ? (
            <div className="glass-panel" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
              <BookOpen size={40} color="var(--text-dim)" style={{ margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.15rem', color: 'var(--text-main)' }}>No borrow requests found</h3>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.9rem', marginTop: '0.35rem', marginBottom: '1.5rem' }}>
                You haven't submitted any hardware borrowing requests yet.
              </p>
              <button onClick={onNavigateToCatalogue || onOpenNewRequest} className="btn btn-primary">
                Browse Catalogue & Borrow
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {requests.map((req) => {
                const isExpanded = expandedIds.has(req.id);
                const canCancel = req.status === 'SUBMITTED' || req.status === 'UNDER_REVIEW';

                return (
                  <div key={req.id} className="glass-panel" style={{ padding: '1.4rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                            REQ#{req.id}
                          </span>
                          {getStatusBadge(req.status, req.status_display)}
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                            Submitted {new Date(req.submitted_at).toLocaleDateString()}
                          </span>
                        </div>

                        <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.4rem' }}>
                          {req.lab_name}
                        </h3>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginTop: '0.35rem', fontSize: '0.825rem', color: 'var(--text-dim)' }}>
                          <span>
                            Purpose: <strong style={{ color: 'var(--text-muted)' }}>{req.purpose_display}</strong>
                          </span>
                          {req.needed_by && (
                            <span>
                              Needed by: <strong style={{ color: 'var(--text-muted)' }}>{new Date(req.needed_by).toLocaleDateString()}</strong>
                            </span>
                          )}
                          <span>
                            Items: <strong style={{ color: 'var(--text-muted)' }}>{req.total_items_count ?? (req.items?.length || 0)}</strong>
                          </span>
                        </div>

                        {/* Directly visible requested components & quantities summary */}
                        {req.items && req.items.length > 0 && (
                          <div style={{ marginTop: '0.85rem' }}>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.35rem' }}>
                              Requested Components ({req.items.length}):
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                              {req.items.map((item) => (
                                <span
                                  key={item.id}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    padding: '0.3rem 0.65rem',
                                    background: 'var(--bg-surface-elevated)',
                                    border: '1px solid var(--border-subtle)',
                                    borderRadius: 'var(--radius-sm)',
                                    fontSize: '0.825rem',
                                  }}
                                >
                                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{item.component_name}</span>
                                  <span style={{ color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)' }}>×{item.requested_quantity}</span>
                                  <span className={`badge ${
                                    item.status === 'APPROVED' ? 'badge-available' : item.status === 'REJECTED' ? 'badge-danger' : 'badge-neutral'
                                  }`} style={{ fontSize: '0.65rem', padding: '1px 5px' }}>
                                    {item.status_display}
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {req.purpose_description && (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.65rem' }}>
                            "{req.purpose_description}"
                          </p>
                        )}

                        {req.review_note && (
                          <div style={{
                            marginTop: '0.75rem',
                            padding: '0.65rem 0.85rem',
                            background: req.status === 'REJECTED' ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-surface-elevated)',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.825rem',
                            borderLeft: req.status === 'REJECTED' ? '3px solid #ef4444' : '3px solid var(--accent-indigo)'
                          }}>
                            <strong style={{ color: req.status === 'REJECTED' ? '#f87171' : 'var(--text-main)' }}>
                              {req.status === 'REJECTED' ? 'Administrative Rejection Reason:' : 'Administrative Review Note:'}
                            </strong>{' '}
                            <span style={{ color: req.status === 'REJECTED' ? '#fca5a5' : 'var(--text-muted)' }}>{req.review_note}</span>
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        {canCancel && (
                          <button
                            onClick={() => handleCancelRequest(req.id)}
                            disabled={actionLoadingId === req.id}
                            className="btn btn-danger"
                            style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem' }}
                          >
                            {actionLoadingId === req.id ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              'Cancel'
                            )}
                          </button>
                        )}

                        <button
                          onClick={() => toggleExpand(req.id)}
                          className="btn btn-ghost"
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem' }}
                        >
                          {isExpanded ? (
                            <>
                              Hide Items <ChevronUp size={14} />
                            </>
                          ) : (
                            <>
                              View Items <ChevronDown size={14} />
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Expandable items section */}
                    {isExpanded && req.items && (
                      <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-subtle)' }}>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.65rem' }}>
                          Requested Hardware Components:
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {req.items.map((item) => (
                            <div
                              key={item.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '0.6rem 0.85rem',
                                background: 'var(--bg-surface-elevated)',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.85rem',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              <div>
                                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{item.component_name}</span>
                                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-dim)', marginLeft: '8px' }}>
                                  ({item.component_sku})
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                <span>Requested: <strong>{item.requested_quantity}</strong></span>
                                {item.approved_quantity > 0 && (
                                  <span style={{ color: 'var(--status-available)' }}>
                                    Approved: <strong>{item.approved_quantity}</strong>
                                  </span>
                                )}
                                <span className={`badge ${
                                  item.status === 'APPROVED' ? 'badge-available' : item.status === 'REJECTED' ? 'badge-danger' : 'badge-neutral'
                                }`} style={{ fontSize: '0.7rem' }}>
                                  {item.status_display}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: MY ACTIVE LOANS                                  */}
      {/* ======================================================== */}
      {activeTab === 'loans' && (
        <div>
          {loansLoading ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem' }}>
              <Loader2 size={32} className="spin" color="var(--accent-cyan)" />
            </div>
          ) : loans.length === 0 ? (
            <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
              <PackageCheck size={36} color="var(--text-dim)" style={{ margin: '0 auto 0.75rem' }} />
              <h3 style={{ fontSize: '1.1rem', color: 'var(--text-main)' }}>No loans issued</h3>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem', marginTop: '0.25rem', marginBottom: '1.25rem' }}>
                You do not currently have any checked-out laboratory equipment loans.
              </p>
              <button
                onClick={onNavigateToCatalogue || onOpenNewRequest}
                className="btn btn-primary"
              >
                Browse Catalogue
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {loans.map((loan) => {
                const isOverdue = loan.items.some(
                  (it) => it.return_status !== 'RETURNED' && new Date(it.due_at) < new Date()
                );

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
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '1.1rem' }}>
                            LOAN#{loan.id}
                          </span>
                          {loan.borrow_request_id && (
                            <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                              (REQ#{loan.borrow_request_id})
                            </span>
                          )}
                          <span className={`badge ${
                            loan.status === 'RETURNED' ? 'badge-available' : isOverdue ? 'badge-danger' : 'badge-loan'
                          }`}>
                            {loan.status_display}
                          </span>
                          {isOverdue && (
                            <span className="badge badge-danger" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <AlertTriangle size={12} /> Overdue for Return
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                          <span>
                            Issued By: <strong style={{ color: 'var(--text-main)' }}>{loan.issued_by_name || 'Staff'}</strong>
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
                            Checkout Note: "{loan.issue_note}"
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Borrowed items list */}
                    <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.65rem' }}>
                        Custody Line Items:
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

                            <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                              <div style={{ fontSize: '0.85rem' }}>
                                Issued: <strong>{it.quantity_issued}</strong> • Returned: <strong style={{ color: 'var(--status-available)' }}>{it.quantity_returned}</strong>
                                {it.quantity_damaged > 0 && (
                                  <span style={{ color: '#fca5a5', marginLeft: '6px' }}>
                                    ({it.quantity_damaged} damaged)
                                  </span>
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
          {/* Fines Table */}
          <div style={{ marginBottom: '3rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Receipt size={20} color="var(--accent-cyan)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Assessed Fines ({fines.length})
              </h2>
            </div>

            {finesLoading ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
                <Loader2 size={28} className="spin" color="var(--accent-cyan)" />
              </div>
            ) : fines.length === 0 ? (
              <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center' }}>
                <CheckCircle2 size={32} color="var(--status-available)" style={{ margin: '0 auto 0.5rem' }} />
                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>No fines on record</h3>
                <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                  Your laboratory account has a clean standing with zero assessed penalties.
                </p>
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Hardware Component</th>
                      <th>Type</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Reason</th>
                      <th>Assessed Date</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fines.map((fine) => (
                      <tr key={fine.id}>
                        <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>FINE#{fine.id}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{fine.component_name}</div>
                          {fine.loan_id && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                              LOAN#{fine.loan_id} {fine.borrow_request_id ? `(REQ#${fine.borrow_request_id})` : ''}
                            </div>
                          )}
                        </td>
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
                          {fine.status === 'OPEN' && (
                            <button
                              onClick={() => setDisputeFineTarget(fine)}
                              className="btn btn-secondary"
                              style={{ padding: '0.3rem 0.7rem', fontSize: '0.75rem', borderColor: 'var(--accent-indigo)' }}
                            >
                              <HelpCircle size={14} /> Dispute
                            </button>
                          )}
                          {fine.status === 'DISPUTED' && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--accent-cyan)' }}>
                              Dispute under review
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Disputes Section */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Scale size={20} color="var(--accent-indigo)" />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)' }}>
                My Submitted Disputes ({disputes.length})
              </h2>
            </div>

            {disputes.length === 0 ? (
              <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center' }}>
                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>No disputes submitted</h3>
                <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
                  If you believe a fine was assessed mistakenly, you can dispute it above.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {disputes.map((d) => {
                  const canWithdraw = d.status === 'OPEN' || d.status === 'UNDER_REVIEW';

                  return (
                    <div key={d.id} className="glass-panel" style={{ padding: '1.35rem' }}>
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
                                : d.status === 'WITHDRAWN'
                                ? 'badge-neutral'
                                : 'badge-reserved'
                            }`}>
                              {d.status_display}
                            </span>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                              Submitted {new Date(d.created_at).toLocaleDateString()}
                            </span>
                          </div>

                          {d.fine_details && (
                            <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-dim)' }}>
                              Disputing fine on: <strong style={{ color: 'var(--text-main)' }}>{d.fine_details.component_name}</strong> (Amount: <strong style={{ color: '#f87171' }}>₹{d.fine_details.amount}</strong>)
                            </div>
                          )}

                          <div style={{ marginTop: '0.65rem', padding: '0.65rem 0.85rem', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem' }}>
                            <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem', display: 'block', marginBottom: '2px' }}>Your Explanation:</span>
                            "{d.description}"
                          </div>

                          {d.resolution_note && (
                            <div style={{ marginTop: '0.5rem', fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                              <strong>Faculty/Admin Resolution:</strong> {d.resolution_note}
                            </div>
                          )}
                        </div>

                        {canWithdraw && (
                          <button
                            onClick={() => handleWithdrawDispute(d.id)}
                            className="btn btn-secondary"
                            style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem' }}
                          >
                            Withdraw Dispute
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dispute Modal */}
      {disputeFineTarget && (
        <DisputeFineModal
          fine={disputeFineTarget}
          onClose={() => setDisputeFineTarget(null)}
          onSuccess={(dispute) => {
            setDisputeFineTarget(null);
            setSuccessMsg(`Dispute DISPUTE#${dispute.id} created successfully and placed under review.`);
            fetchFinesAndDisputes();
          }}
        />
      )}
    </div>
  );
};

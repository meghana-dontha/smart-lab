import React, { useEffect, useState, useMemo } from 'react';
import {
  Layers,
  Cpu,
  Package,
  Clock,
  AlertTriangle,
  RotateCcw,
  Users,
  History,
  Plus,
  Edit2,
  Sliders,
  CheckCircle2,
  AlertCircle,
  Search,
  Filter,
  RefreshCw,
  Building2,
  Wrench,
  FileText,
  X,
  Loader2,
  Activity,
  ThumbsUp,
  ThumbsDown,
  PackageCheck,
  Scale,
  Receipt,
  Eye,
  CreditCard,
} from 'lucide-react';
import {
  adminApi,
  borrowRequestsApi,
  catalogueApi,
  damageReportsApi,
  disputesApi,
  equipmentApi,
  finesApi,
  formatApiErrorMessage,
  loansApi,
} from '../api/client';
import type {
  BorrowRequest,
  ComponentCreatePayload,
  ComponentItem,
  DamageReport,
  Dispute,
  EquipmentUnit,
  EquipmentUnitCreatePayload,
  Fine,
  InventoryTransaction,
  Lab,
  LabStock,
  LabStockCreatePayload,
  Loan,
  StockAdjustmentPayload,
  User,
  UserRole,
} from '../api/types';
import { LoanReturnModal } from './LoanReturnModal';
import { IssueLoanModal } from './IssueLoanModal';
import { useAuth } from '../context/AuthContext';

export const AdminDashboard: React.FC = () => {
  const { user: currentUser } = useAuth();

  // Navigation tab
  const [activeTab, setActiveTab] = useState<
    'overview' | 'inventory' | 'labs' | 'equipment' | 'loans' | 'users' | 'audit'
  >('overview');

  // Loans & Requests sub-tabs
  const [loansSubTab, setLoansSubTab] = useState<'requests' | 'loans' | 'all-requests' | 'fines'>('requests');
  const [requestFilterStatus, setRequestFilterStatus] = useState<string>('PENDING');
  const [requestFilterLab, setRequestFilterLab] = useState<string>('ALL');
  const [requestSearch, setRequestSearch] = useState<string>('');

  // Fines & Disputes state
  const [fines, setFines] = useState<Fine[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [damageReports, setDamageReports] = useState<DamageReport[]>([]);
  const [fineFilterStatus, setFineFilterStatus] = useState<string>('ALL');
  const [fineFilterType, setFineFilterType] = useState<string>('ALL');
  const [fineSearch, setFineSearch] = useState<string>('');
  const [fineActiveView, setFineActiveView] = useState<'fines' | 'disputes' | 'damage-reports'>('fines');
  const [selectedFineForDetail, setSelectedFineForDetail] = useState<Fine | null>(null);
  const [selectedDisputeForResolve, setSelectedDisputeForResolve] = useState<Dispute | null>(null);
  const [resolveDisputeStatus, setResolveDisputeStatus] = useState<'UPHELD' | 'REJECTED'>('UPHELD');
  const [resolveDisputeNote, setResolveDisputeNote] = useState<string>('');
  const [isResolvingDispute, setIsResolvingDispute] = useState<boolean>(false);
  const [fineActionLoadingId, setFineActionLoadingId] = useState<number | null>(null);

  // Damage Assessment Modal state
  const [selectedDamageReportForAssess, setSelectedDamageReportForAssess] = useState<DamageReport | null>(null);
  const [assessAmount, setAssessAmount] = useState<string>('');
  const [assessReason, setAssessReason] = useState<string>('');
  const [assessConfirmed, setAssessConfirmed] = useState<boolean>(false);
  const [isSubmittingAssess, setIsSubmittingAssess] = useState<boolean>(false);
  const [assessError, setAssessError] = useState<string | null>(null);

  // Request Decision Modal state (Approve / Reject)
  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [decisionReq, setDecisionReq] = useState<BorrowRequest | null>(null);
  const [decisionType, setDecisionType] = useState<'approve' | 'reject'>('approve');
  const [decisionNote, setDecisionNote] = useState<string>('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [isDecisionSubmitting, setIsDecisionSubmitting] = useState<boolean>(false);

  // Request Details Modal state
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [detailsReq, setDetailsReq] = useState<BorrowRequest | null>(null);
  const [detailsLoading, setDetailsLoading] = useState<boolean>(false);

  // Issue Loan Modal state
  const [issuingReq, setIssuingReq] = useState<BorrowRequest | null>(null);

  // Master Data state
  const [currentTime] = useState<number>(() => Date.now());
  const [labs, setLabs] = useState<Lab[]>([]);
  const [components, setComponents] = useState<ComponentItem[]>([]);
  const [labStocks, setLabStocks] = useState<LabStock[]>([]);
  const [equipmentUnits, setEquipmentUnits] = useState<EquipmentUnit[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [borrowRequests, setBorrowRequests] = useState<BorrowRequest[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [auditTransactions, setAuditTransactions] = useState<InventoryTransaction[]>([]);

  // Loading states
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filter & Search states
  const [compSearch, setCompSearch] = useState<string>('');
  const [compCategoryFilter, setCompCategoryFilter] = useState<string>('ALL');
  const [stockLabFilter, setStockLabFilter] = useState<string>('ALL');
  const [equipStatusFilter, setEquipStatusFilter] = useState<string>('ALL');
  const [equipLabFilter, setEquipLabFilter] = useState<string>('ALL');
  const [loanStatusFilter, setLoanStatusFilter] = useState<string>('ALL');
  const [userRoleFilter, setUserRoleFilter] = useState<string>('ALL');
  const [userSearch, setUserSearch] = useState<string>('');
  const [auditTypeFilter, setAuditTypeFilter] = useState<string>('ALL');

  // Sub-tabs
  const [inventorySubTab, setInventorySubTab] = useState<'stocks' | 'components'>('stocks');

  // Modals state
  const [componentModalOpen, setComponentModalOpen] = useState(false);
  const [editingComponent, setEditingComponent] = useState<ComponentItem | null>(null);

  const [assignStockModalOpen, setAssignStockModalOpen] = useState(false);

  const [adjustStockModalOpen, setAdjustStockModalOpen] = useState(false);
  const [adjustingStock, setAdjustingStock] = useState<LabStock | null>(null);

  const [equipmentModalOpen, setEquipmentModalOpen] = useState(false);
  const [editingEquipment, setEditingEquipment] = useState<EquipmentUnit | null>(null);

  const [retireModalOpen, setRetireModalOpen] = useState(false);
  const [retiringUnit, setRetiringUnit] = useState<EquipmentUnit | null>(null);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returningLoan, setReturningLoan] = useState<Loan | null>(null);

  // Form states
  const [componentForm, setComponentForm] = useState<ComponentCreatePayload>({
    name: '',
    sku: '',
    description: '',
    category: '',
    tracking_mode: 'BULK',
    is_active: true,
  });

  const [assignStockForm, setAssignStockForm] = useState<LabStockCreatePayload>({
    lab: 0,
    component: 0,
    total_quantity: 10,
  });

  const [adjustStockForm, setAdjustStockForm] = useState<StockAdjustmentPayload>({
    quantity_delta: 5,
    transaction_type: 'ADJUSTMENT',
    reason: '',
  });
  const [adjustModalError, setAdjustModalError] = useState<string | null>(null);
  const [isAdjustSubmitting, setIsAdjustSubmitting] = useState<boolean>(false);
  const [adjustDeltaInput, setAdjustDeltaInput] = useState<string>('5');

  const [equipmentForm, setEquipmentForm] = useState<EquipmentUnitCreatePayload>({
    lab: 0,
    component: 0,
    asset_tag: '',
    serial_number: '',
    status: 'AVAILABLE',
    condition_notes: '',
  });

  const [retireReason, setRetireReason] = useState<string>('');
  const [userRoleForm, setUserRoleForm] = useState<UserRole>('STUDENT');
  const [userStatusForm, setUserStatusForm] = useState<boolean>(true);

  // Laboratory state
  const [labSearch, setLabSearch] = useState<string>('');
  const [labModalOpen, setLabModalOpen] = useState<boolean>(false);
  const [editingLab, setEditingLab] = useState<Lab | null>(null);
  const [labForm, setLabForm] = useState<{ name: string; location: string; is_active: boolean }>({
    name: '',
    location: '',
    is_active: true,
  });

  // Fetch all initial data
  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        labsRes,
        compsRes,
        stocksRes,
        equipRes,
        loansRes,
        requestsRes,
        usersRes,
        auditRes,
        finesRes,
        disputesRes,
        damageReportsRes,
      ] = await Promise.all([
        catalogueApi.getLabs(),
        catalogueApi.getComponents(),
        catalogueApi.getLabStocks(),
        equipmentApi.list(),
        loansApi.list(),
        borrowRequestsApi.list(),
        adminApi.getUsers(),
        adminApi.getInventoryTransactions(),
        finesApi.list(),
        disputesApi.list(),
        damageReportsApi.list(),
      ]);

      setLabs(Array.isArray(labsRes) ? labsRes : labsRes.results);
      setComponents(Array.isArray(compsRes) ? compsRes : compsRes.results);
      setLabStocks(Array.isArray(stocksRes) ? stocksRes : stocksRes.results);
      setEquipmentUnits(Array.isArray(equipRes) ? equipRes : equipRes.results);
      setLoans(Array.isArray(loansRes) ? loansRes : loansRes.results);
      setBorrowRequests(Array.isArray(requestsRes) ? requestsRes : requestsRes.results);
      setUsers(Array.isArray(usersRes) ? usersRes : usersRes.results);
      setAuditTransactions(Array.isArray(auditRes) ? auditRes : auditRes.results);
      setFines(Array.isArray(finesRes) ? finesRes : finesRes.results);
      setDisputes(Array.isArray(disputesRes) ? disputesRes : disputesRes.results);
      setDamageReports(Array.isArray(damageReportsRes) ? damageReportsRes : damageReportsRes.results);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Overview metrics calculations
  const metrics = useMemo(() => {
    const totalLabs = labs.length;
    const totalComponents = components.length;
    const bulkComponents = components.filter((c) => c.tracking_mode === 'BULK').length;
    const individualComponents = components.filter((c) => c.tracking_mode === 'INDIVIDUAL').length;

    const availableInventoryQuantity = labStocks.reduce(
      (sum, s) => sum + (s.available_quantity || 0),
      0
    );
    const totalInventoryQuantity = labStocks.reduce((sum, s) => sum + (s.total_quantity || 0), 0);

    const activeLoans = loans.filter((l) => l.status === 'OPEN' || l.status === 'PARTIALLY_RETURNED');
    
    const overdueLoans = activeLoans.filter((loan) =>
      loan.items.some((item) => new Date(item.due_at).getTime() < currentTime && item.return_status !== 'RETURNED')
    );

    const pendingRequests = borrowRequests.filter(
      (r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW'
    );

    const availableUnitsCount = equipmentUnits.filter((u) => u.status === 'AVAILABLE').length;
    const onLoanUnitsCount = equipmentUnits.filter((u) => u.status === 'ON_LOAN').length;
    const maintenanceUnitsCount = equipmentUnits.filter((u) => u.status === 'MAINTENANCE').length;
    const damagedUnitsCount = equipmentUnits.filter((u) => u.status === 'DAMAGED').length;
    const retiredUnitsCount = equipmentUnits.filter((u) => u.status === 'RETIRED').length;

    const openFines = fines.filter((f) => f.status === 'OPEN' || f.status === 'DISPUTED');
    const openDisputes = disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW');
    const pendingDamageReports = damageReports.filter((dr) => (dr.status === 'REPORTED' || dr.status === 'UNDER_REVIEW') && !dr.fine_id);
    const totalOutstandingFinesAmount = openFines.reduce(
      (sum, f) => sum + (parseFloat(f.amount) || 0),
      0
    );

    return {
      totalLabs,
      totalComponents,
      bulkComponents,
      individualComponents,
      availableInventoryQuantity,
      totalInventoryQuantity,
      totalEquipmentUnits: equipmentUnits.length,
      activeLoansCount: activeLoans.length,
      overdueLoansCount: overdueLoans.length,
      pendingRequestsCount: pendingRequests.length,
      availableUnitsCount,
      onLoanUnitsCount,
      maintenanceUnitsCount,
      damagedUnitsCount,
      retiredUnitsCount,
      openFinesCount: openFines.length,
      openDisputesCount: openDisputes.length,
      pendingDamageReportsCount: pendingDamageReports.length,
      totalOutstandingFinesAmount,
    };
  }, [labs, components, labStocks, equipmentUnits, loans, borrowRequests, fines, disputes, damageReports, currentTime]);

  // Approved requests ready for physical loan issuance
  const readyToIssueRequests = useMemo(() => {
    return borrowRequests.filter((r) => r.status === 'APPROVED' || r.status === 'PARTIALLY_APPROVED');
  }, [borrowRequests]);

  // Handler: Open Component Modal
  const handleOpenComponentModal = (comp?: ComponentItem) => {
    if (comp) {
      setEditingComponent(comp);
      setComponentForm({
        name: comp.name,
        sku: comp.sku,
        description: comp.description,
        category: comp.category,
        tracking_mode: comp.tracking_mode,
        is_active: comp.is_active,
      });
    } else {
      setEditingComponent(null);
      setComponentForm({
        name: '',
        sku: '',
        description: '',
        category: '',
        tracking_mode: 'BULK',
        is_active: true,
      });
    }
    setComponentModalOpen(true);
  };

  // Handler: Save Component
  const handleSaveComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      if (editingComponent) {
        await catalogueApi.updateComponent(editingComponent.id, componentForm);
        setSuccessMsg(`Component "${componentForm.name}" updated successfully.`);
      } else {
        await catalogueApi.createComponent(componentForm);
        setSuccessMsg(`Component "${componentForm.name}" created successfully.`);
      }
      setComponentModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open Assign Stock Modal
  const handleOpenAssignStockModal = () => {
    const firstLab = labs[0]?.id || 0;
    const firstBulk = components.find((c) => c.tracking_mode === 'BULK')?.id || 0;
    setAssignStockForm({
      lab: firstLab,
      component: firstBulk,
      total_quantity: 10,
    });
    setAssignStockModalOpen(true);
  };

  // Handler: Save Assign Stock
  const handleSaveAssignStock = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      await catalogueApi.assignStock(assignStockForm);
      setSuccessMsg('Stock assigned to laboratory successfully.');
      setAssignStockModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open Adjust Stock Modal
  const handleOpenAdjustStockModal = (stock: LabStock) => {
    setAdjustingStock(stock);
    setAdjustDeltaInput('5');
    setAdjustStockForm({
      quantity_delta: 5,
      transaction_type: 'ADJUSTMENT',
      reason: '',
    });
    setAdjustModalError(null);
    setIsAdjustSubmitting(false);
    setAdjustStockModalOpen(true);
  };

  // Handler: Save Adjust Stock
  const handleSaveAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingStock || isAdjustSubmitting) return;

    const parsedDelta = parseInt(adjustDeltaInput, 10);
    if (isNaN(parsedDelta) || parsedDelta === 0) {
      setAdjustModalError('Adjustment quantity delta must be a non-zero integer.');
      return;
    }

    if (!adjustStockForm.reason.trim()) {
      setAdjustModalError('A mandatory audit reason must be provided for stock adjustments.');
      return;
    }

    const currentTotal = adjustingStock.total_quantity;
    const currentAvailable = adjustingStock.available_quantity;
    const newTotal = currentTotal + parsedDelta;

    if (newTotal < 0) {
      setAdjustModalError(
        `Adjustment would result in negative total quantity (${newTotal}). Current total is ${currentTotal}.`
      );
      return;
    }

    if (newTotal < adjustingStock.unavailable_quantity) {
      setAdjustModalError(
        `Total quantity (${newTotal}) cannot be less than unavailable quantity (${adjustingStock.unavailable_quantity}).`
      );
      return;
    }

    if (parsedDelta < 0 && Math.abs(parsedDelta) > currentAvailable) {
      setAdjustModalError(
        `Cannot reduce stock by ${Math.abs(parsedDelta)}. Only ${currentAvailable} units are available (remaining are reserved or on loan).`
      );
      return;
    }

    setIsAdjustSubmitting(true);
    setAdjustModalError(null);
    try {
      const res = await catalogueApi.adjustStock(adjustingStock.id, {
        quantity_delta: parsedDelta,
        transaction_type: adjustStockForm.transaction_type,
        reason: adjustStockForm.reason.trim(),
      });
      const formattedDelta = parsedDelta > 0 ? `+${parsedDelta}` : `${parsedDelta}`;
      setSuccessMsg(
        `Stock for "${adjustingStock.component_name}" at ${adjustingStock.lab_name} successfully adjusted by ${formattedDelta}. New total: ${res.stock.total_quantity}, available: ${res.stock.available_quantity}.`
      );
      setAdjustStockModalOpen(false);
      await fetchData();
    } catch (err) {
      setAdjustModalError(formatApiErrorMessage(err));
    } finally {
      setIsAdjustSubmitting(false);
    }
  };

  // Handler: Open Equipment Modal
  const handleOpenEquipmentModal = (unit?: EquipmentUnit) => {
    if (unit) {
      setEditingEquipment(unit);
      setEquipmentForm({
        lab: unit.lab,
        component: unit.component,
        asset_tag: unit.asset_tag,
        serial_number: unit.serial_number || '',
        status: unit.status as 'AVAILABLE' | 'MAINTENANCE' | 'DAMAGED',
        condition_notes: unit.condition_notes || '',
      });
    } else {
      setEditingEquipment(null);
      const firstLab = labs[0]?.id || 0;
      const firstIndiv = components.find((c) => c.tracking_mode === 'INDIVIDUAL')?.id || 0;
      setEquipmentForm({
        lab: firstLab,
        component: firstIndiv,
        asset_tag: '',
        serial_number: '',
        status: 'AVAILABLE',
        condition_notes: '',
      });
    }
    setEquipmentModalOpen(true);
  };

  // Handler: Save Equipment
  const handleSaveEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      if (editingEquipment) {
        await equipmentApi.update(editingEquipment.id, {
          status: equipmentForm.status,
          condition_notes: equipmentForm.condition_notes,
          serial_number: equipmentForm.serial_number || null,
        });
        setSuccessMsg(`Equipment unit "${editingEquipment.asset_tag}" updated.`);
      } else {
        await equipmentApi.create(equipmentForm);
        setSuccessMsg(`Equipment unit "${equipmentForm.asset_tag}" registered.`);
      }
      setEquipmentModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open Retire Modal
  const handleOpenRetireModal = (unit: EquipmentUnit) => {
    setRetiringUnit(unit);
    setRetireReason('');
    setRetireModalOpen(true);
  };

  // Handler: Confirm Retire
  const handleConfirmRetire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retiringUnit) return;
    if (!retireReason.trim()) {
      setError('Please provide a reason for unit retirement.');
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      await equipmentApi.retire(retiringUnit.id, retireReason);
      setSuccessMsg(`Unit "${retiringUnit.asset_tag}" retired successfully and logged to audit.`);
      setRetireModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open User Modal
  const handleOpenUserModal = (u: User) => {
    setEditingUser(u);
    setUserRoleForm(u.role);
    setUserStatusForm(u.is_active);
    setUserModalOpen(true);
  };

  // Handler: Save User Role / Status
  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setActionLoading(true);
    setError(null);
    try {
      if (userRoleForm !== editingUser.role) {
        await adminApi.updateUserRole(editingUser.id, userRoleForm);
      }
      if (userStatusForm !== editingUser.is_active) {
        await adminApi.updateUserStatus(editingUser.id, userStatusForm);
      }
      setSuccessMsg(`User "${editingUser.username}" profile updated.`);
      setUserModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open Lab Modal
  const handleOpenLabModal = (lab?: Lab) => {
    if (lab) {
      setEditingLab(lab);
      setLabForm({
        name: lab.name,
        location: lab.location || '',
        is_active: lab.is_active,
      });
    } else {
      setEditingLab(null);
      setLabForm({
        name: '',
        location: '',
        is_active: true,
      });
    }
    setLabModalOpen(true);
  };

  // Handler: Save Lab
  const handleSaveLab = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      if (editingLab) {
        await catalogueApi.updateLab(editingLab.id, labForm);
        setSuccessMsg(`Laboratory "${labForm.name}" updated successfully.`);
      } else {
        await catalogueApi.createLab(labForm);
        setSuccessMsg(`Laboratory "${labForm.name}" registered successfully.`);
      }
      setLabModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Toggle Lab Status
  const handleToggleLabStatus = async (lab: Lab) => {
    setActionLoading(true);
    setError(null);
    try {
      await catalogueApi.updateLab(lab.id, { is_active: !lab.is_active });
      setSuccessMsg(`Laboratory "${lab.name}" status updated to ${!lab.is_active ? 'Active' : 'Inactive'}.`);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  };

  // Handler: Open Decision Modal (Approve or Reject)
  const handleOpenDecision = (req: BorrowRequest, type: 'approve' | 'reject') => {
    setDecisionReq(req);
    setDecisionType(type);
    setDecisionNote(type === 'approve' ? 'Approved by Administrator for laboratory use.' : '');
    setDecisionError(null);
    setDecisionModalOpen(true);
  };

  // Handler: Open Details Modal
  const handleOpenDetails = async (req: BorrowRequest) => {
    setDetailsReq(req);
    setDetailsModalOpen(true);
    setDetailsLoading(true);
    try {
      const fullReq = await borrowRequestsApi.get(req.id);
      setDetailsReq(fullReq);
    } catch {
      // Keep req if full fetch fails
    } finally {
      setDetailsLoading(false);
    }
  };

  // Handler: Submit Decision (Approve or Reject)
  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionReq || isDecisionSubmitting) return;

    if (decisionType === 'reject' && !decisionNote.trim()) {
      setDecisionError('A mandatory rejection reason must be provided.');
      return;
    }

    setIsDecisionSubmitting(true);
    setDecisionError(null);
    try {
      if (decisionType === 'approve') {
        await borrowRequestsApi.approve(decisionReq.id, {
          review_note: decisionNote.trim(),
        });
        setSuccessMsg(`Borrow request REQ#${decisionReq.id} approved successfully. Stock reservations confirmed.`);
      } else {
        await borrowRequestsApi.reject(decisionReq.id, {
          review_note: decisionNote.trim(),
        });
        setSuccessMsg(`Borrow request REQ#${decisionReq.id} has been rejected.`);
      }
      setDecisionModalOpen(false);
      if (detailsReq?.id === decisionReq.id) {
        setDetailsModalOpen(false);
      }
      await fetchData();
    } catch (err) {
      setDecisionError(formatApiErrorMessage(err));
    } finally {
      setIsDecisionSubmitting(false);
    }
  };

  // Filtered Borrow Requests for Admin Review & Assessment
  const filteredRequests = useMemo(() => {
    return borrowRequests.filter((req) => {
      // Lab filter
      if (requestFilterLab !== 'ALL' && req.lab !== Number(requestFilterLab)) {
        return false;
      }
      // Status filter
      if (requestFilterStatus === 'PENDING') {
        if (req.status !== 'SUBMITTED' && req.status !== 'UNDER_REVIEW') return false;
      } else if (requestFilterStatus !== 'ALL') {
        if (req.status !== requestFilterStatus) return false;
      }
      // Search filter
      if (requestSearch.trim()) {
        const q = requestSearch.toLowerCase();
        const matchesId = `req#${req.id}`.includes(q) || `${req.id}`.includes(q);
        const matchesUser =
          (req.requester_name || '').toLowerCase().includes(q) ||
          (req.requester_username || '').toLowerCase().includes(q);
        const matchesLab = (req.lab_name || '').toLowerCase().includes(q);
        const matchesComp = (req.items || []).some((it) => it.component_name.toLowerCase().includes(q));
        if (!matchesId && !matchesUser && !matchesLab && !matchesComp) return false;
      }
      return true;
    });
  }, [borrowRequests, requestFilterLab, requestFilterStatus, requestSearch]);

  // Handler: Waive Fine
  const handleWaiveFine = async (fine: Fine) => {
    const confirmMsg = `Are you sure you want to waive Fine #${fine.id} of ₹${fine.amount} for ${fine.recipient_name || fine.recipient_username}? This consequential action cannot be undone.`;
    if (!window.confirm(confirmMsg)) return;

    setFineActionLoadingId(fine.id);
    setError(null);
    try {
      await finesApi.waive(fine.id);
      setSuccessMsg(`Fine FINE#${fine.id} has been waived.`);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setFineActionLoadingId(null);
    }
  };

  // Handler: Mark Fine Paid
  const handlePayFine = async (fine: Fine) => {
    const confirmMsg = `Record receipt of payment of ₹${fine.amount} for Fine #${fine.id} from ${fine.recipient_name || fine.recipient_username}?`;
    if (!window.confirm(confirmMsg)) return;

    setFineActionLoadingId(fine.id);
    setError(null);
    try {
      await finesApi.pay(fine.id);
      setSuccessMsg(`Fine FINE#${fine.id} marked as paid.`);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setFineActionLoadingId(null);
    }
  };

  // Handler: Open Resolve Dispute Modal
  const handleOpenResolveDispute = (dispute: Dispute) => {
    setSelectedDisputeForResolve(dispute);
    setResolveDisputeStatus('UPHELD');
    setResolveDisputeNote('');
  };

  // Handler: Submit Dispute Resolution
  const handleResolveDisputeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDisputeForResolve) return;
    if (!resolveDisputeNote.trim()) {
      setError('Please provide a formal adjudication note detailing your decision rationale.');
      return;
    }

    setIsResolvingDispute(true);
    setError(null);
    try {
      await disputesApi.resolve(selectedDisputeForResolve.id, {
        status: resolveDisputeStatus,
        resolution_note: resolveDisputeNote.trim(),
      });
      setSuccessMsg(
        `Dispute DISPUTE#${selectedDisputeForResolve.id} resolved as ${resolveDisputeStatus}. ${
          resolveDisputeStatus === 'UPHELD' ? 'Associated fine has been waived.' : 'Fine remains open.'
        }`
      );
      setSelectedDisputeForResolve(null);
      await fetchData();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setIsResolvingDispute(false);
    }
  };

  // Filtered Fines
  const filteredFines = useMemo(() => {
    return fines.filter((fine) => {
      // Status filter
      if (fineFilterStatus !== 'ALL' && fine.status !== fineFilterStatus) {
        return false;
      }
      // Type filter
      if (fineFilterType !== 'ALL' && fine.fine_type !== fineFilterType) {
        return false;
      }
      // Search
      if (fineSearch.trim()) {
        const q = fineSearch.toLowerCase();
        const matchesId = `fine#${fine.id}`.includes(q) || `${fine.id}`.includes(q);
        const matchesBorrower =
          (fine.recipient_name || '').toLowerCase().includes(q) ||
          (fine.recipient_username || '').toLowerCase().includes(q);
        const matchesComponent = (fine.component_name || '').toLowerCase().includes(q);
        const matchesReason = (fine.reason || '').toLowerCase().includes(q);
        const matchesLoan = fine.loan_id ? `loan#${fine.loan_id}`.includes(q) : false;
        if (!matchesId && !matchesBorrower && !matchesComponent && !matchesReason && !matchesLoan) return false;
      }
      return true;
    });
  }, [fines, fineFilterStatus, fineFilterType, fineSearch]);

  // Filtered Disputes
  const filteredDisputes = useMemo(() => {
    if (!fineSearch.trim()) return disputes;
    const q = fineSearch.toLowerCase();
    return disputes.filter((d) => {
      const matchesId = `dispute#${d.id}`.includes(q) || `${d.id}`.includes(q);
      const matchesFine = `fine#${d.fine}`.includes(q) || `${d.fine}`.includes(q);
      const matchesStudent =
        (d.raised_by_name || '').toLowerCase().includes(q) ||
        (d.raised_by_username || '').toLowerCase().includes(q);
      const matchesDesc = (d.description || '').toLowerCase().includes(q);
      return matchesId || matchesFine || matchesStudent || matchesDesc;
    });
  }, [disputes, fineSearch]);

  const [damageFilterStatus, setDamageFilterStatus] = useState<string>('ALL');

  // Filtered Damage Reports
  const filteredDamageReports = useMemo(() => {
    return damageReports.filter((dr) => {
      if (damageFilterStatus === 'PENDING') {
        if (dr.fine_id || dr.status === 'CONFIRMED' || dr.status === 'DISMISSED') return false;
      } else if (damageFilterStatus !== 'ALL') {
        if (dr.status !== damageFilterStatus) return false;
      }
      if (fineSearch.trim()) {
        const q = fineSearch.toLowerCase();
        const matchesId = `dmg#${dr.id}`.includes(q) || `${dr.id}`.includes(q);
        const matchesBorrower =
          (dr.borrower_name || '').toLowerCase().includes(q) ||
          (dr.borrower_username || '').toLowerCase().includes(q);
        const matchesComponent = (dr.component_name || '').toLowerCase().includes(q);
        const matchesDesc = (dr.description || '').toLowerCase().includes(q);
        const matchesLoan = dr.loan_id ? `loan#${dr.loan_id}`.includes(q) : false;
        return matchesId || matchesBorrower || matchesComponent || matchesDesc || matchesLoan;
      }
      return true;
    });
  }, [damageReports, damageFilterStatus, fineSearch]);

  // Handlers for Damage Fine Assessment Modal
  const handleOpenAssessModal = (report: DamageReport) => {
    setSelectedDamageReportForAssess(report);
    setAssessAmount('');
    setAssessReason('');
    setAssessConfirmed(false);
    setIsSubmittingAssess(false);
    setAssessError(null);
  };

  const handleCloseAssessModal = () => {
    setSelectedDamageReportForAssess(null);
    setAssessAmount('');
    setAssessReason('');
    setAssessConfirmed(false);
    setAssessError(null);
    setIsSubmittingAssess(false);
  };

  const handleSubmitAssessFine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDamageReportForAssess || isSubmittingAssess) return;

    const trimmed = assessAmount.trim();
    const parsedAmount = parseFloat(trimmed);
    if (trimmed === '' || isNaN(parsedAmount) || !Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setAssessError('Please enter a valid non-negative fine amount (e.g. 50.00).');
      return;
    }

    if (!assessReason.trim()) {
      setAssessError('Please provide a clear reason for assessing this damage fine.');
      return;
    }

    if (!assessConfirmed) {
      setAssessError('Please check the confirmation box to authorize this damage fine.');
      return;
    }

    setIsSubmittingAssess(true);
    setAssessError(null);
    try {
      const fine = await damageReportsApi.assessFine(selectedDamageReportForAssess.id, {
        amount: parsedAmount.toFixed(2),
        reason: assessReason.trim(),
      });
      setSuccessMsg(`Damage fine FINE#${fine.id} of ₹${fine.amount} assessed successfully against ${fine.recipient_name || fine.recipient_username}.`);
      await fetchData();
      handleCloseAssessModal();
    } catch (err) {
      setAssessError(formatApiErrorMessage(err));
    } finally {
      setIsSubmittingAssess(false);
    }
  };

  // Damage fine assessment validation state derived cleanly at component top level
  const trimmedAssessAmount = assessAmount.trim();
  const parsedAssessAmount = parseFloat(trimmedAssessAmount);
  const isAssessAmountValid =
    trimmedAssessAmount !== '' &&
    !isNaN(parsedAssessAmount) &&
    Number.isFinite(parsedAssessAmount) &&
    parsedAssessAmount >= 0;
  const isAssessReasonValid = assessReason.trim().length > 0;
  const isAssessConfirmed = Boolean(assessConfirmed);
  const canSubmitAssessment =
    !isSubmittingAssess && isAssessAmountValid && isAssessReasonValid && isAssessConfirmed;


  return (
    <div>
      {/* Header Banner: Large text-led serif statement with inward italic sub-statement */}
      <div style={{ marginBottom: '2.5rem' }}>
        <h1 className="statement-lead">
          Lab Administrator Command Hub
        </h1>
        <span className="statement-italic">
          Centralized inventory, serialized equipment custody, and role administration
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', marginTop: '1.25rem', alignItems: 'baseline' }}>
          <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', lineHeight: 'var(--dp-typography-body-leading)', maxWidth: '620px' }}>
            Centralized inventory management, serialized unit tracking, system loans oversight, role control, and audit logs.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'flex-start' }}>
            <button
              onClick={fetchData}
              disabled={loading}
              className="btn btn-secondary"
              style={{ fontSize: '0.85rem' }}
              title="Reload all master data"
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
              {loading ? 'Refreshing...' : 'Refresh Data'}
            </button>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.35rem 0.75rem',
                background: '#fbeeed',
                border: 'var(--dp-border-hairline) solid rgba(153, 43, 37, 0.35)',
                borderRadius: 'var(--dp-radius-corner)',
                fontSize: 'var(--dp-typography-metadata)',
                color: 'var(--status-danger)',
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
              }}
            >
              <Activity size={13} />
              ADMIN PRIVILEGES ACTIVE
            </div>
          </div>
        </div>
        <hr className="gold-rule" />
      </div>

        {/* Global Notifications */}
        {error && (
          <div className="alert alert-danger" style={{ marginTop: '1.25rem' }}>
            <AlertCircle size={18} />
            <div style={{ whiteSpace: 'pre-line' }}>{error}</div>
            <button
              onClick={() => setError(null)}
              style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {successMsg && (
          <div className="alert alert-success" style={{ marginTop: '1.25rem' }}>
            <CheckCircle2 size={18} />
            <span>{successMsg}</span>
            <button
              onClick={() => setSuccessMsg(null)}
              style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>
        )}

      {/* Main Tab Navigation */}
      <div
        style={{
          display: 'flex',
          gap: '0.5rem',
          borderBottom: '1px solid var(--border-subtle)',
          marginBottom: '2rem',
          overflowX: 'auto',
          paddingBottom: '4px',
        }}
      >
        <button
          onClick={() => setActiveTab('overview')}
          className={`btn ${activeTab === 'overview' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Activity size={16} />
          Overview
        </button>

        <button
          onClick={() => setActiveTab('inventory')}
          className={`btn ${activeTab === 'inventory' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Layers size={16} />
          Inventory Management
        </button>

        <button
          onClick={() => setActiveTab('labs')}
          className={`btn ${activeTab === 'labs' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Building2 size={16} />
          Laboratories
          <span style={{ background: 'rgba(255, 255, 255, 0.2)', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem' }}>
            {labs.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('equipment')}
          className={`btn ${activeTab === 'equipment' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Cpu size={16} />
          Equipment Asset Units
          <span style={{ background: 'rgba(255, 255, 255, 0.2)', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem' }}>
            {equipmentUnits.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('loans')}
          className={`btn ${activeTab === 'loans' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Clock size={16} />
          Requests, Loans & Returns
          {metrics.pendingRequestsCount > 0 && (
            <span style={{ background: 'rgba(245, 158, 11, 0.35)', color: '#fef08a', fontWeight: 700, padding: '1px 7px', borderRadius: '10px', fontSize: '0.75rem' }}>
              {metrics.pendingRequestsCount} Pending
            </span>
          )}
          {metrics.overdueLoansCount > 0 && (
            <span style={{ background: 'rgba(239, 68, 68, 0.3)', color: '#fca5a5', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem' }}>
              {metrics.overdueLoansCount} Overdue
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('users')}
          className={`btn ${activeTab === 'users' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <Users size={16} />
          Users & Roles
          <span style={{ background: 'rgba(255, 255, 255, 0.2)', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem' }}>
            {users.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('audit')}
          className={`btn ${activeTab === 'audit' ? 'btn-primary' : 'btn-ghost'}`}
          style={{ fontSize: '0.9rem', padding: '0.6rem 1.15rem' }}
        >
          <History size={16} />
          Audit History
          <span style={{ background: 'rgba(255, 255, 255, 0.2)', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem' }}>
            {auditTransactions.length}
          </span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: OVERVIEW & SYSTEM METRICS                        */}
      {/* ======================================================== */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {/* Top 6 Metric Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem' }}>
            {/* Labs */}
            <div className="glass-panel" style={{ padding: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>LABORATORIES</span>
                <Building2 size={18} color="var(--accent-cyan)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--dp-color-ink)' }}>{metrics.totalLabs}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Active electronic facility rooms
              </div>
            </div>

            {/* Components */}
            <div className="glass-panel" style={{ padding: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>COMPONENTS</span>
                <Layers size={18} color="var(--accent-indigo)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--dp-color-ink)' }}>{metrics.totalComponents}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                {metrics.bulkComponents} bulk • {metrics.individualComponents} serialized
              </div>
            </div>

            {/* Bulk Inventory */}
            <div
              className="glass-panel"
              onClick={() => {
                setActiveTab('inventory');
                setInventorySubTab('stocks');
              }}
              style={{
                padding: '1.25rem',
                cursor: 'pointer',
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              title="Click to view and adjust bulk lab stocks"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>BULK INVENTORY</span>
                <Package size={18} color="var(--status-available)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--status-available)' }}>
                {metrics.availableInventoryQuantity}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Available of {metrics.totalInventoryQuantity} total bulk stock units
              </div>
            </div>

            {/* Serialized Equipment Units */}
            <div
              className="glass-panel"
              onClick={() => setActiveTab('equipment')}
              style={{
                padding: '1.25rem',
                cursor: 'pointer',
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              title="Click to view and manage registered equipment units"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>SERIALIZED EQUIPMENT</span>
                <Cpu size={18} color="var(--accent-cyan)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: metrics.availableUnitsCount > 0 ? 'var(--status-available)' : 'var(--text-dim)' }}>
                {metrics.availableUnitsCount}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Available of {metrics.totalEquipmentUnits} registered physical units
              </div>
            </div>

            {/* Active Loans */}
            <div className="glass-panel" style={{ padding: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>ACTIVE LOANS</span>
                <Clock size={18} color="var(--status-loan)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--status-loan)' }}>
                {metrics.activeLoansCount}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Currently in possession of borrowers
              </div>
            </div>

            {/* Overdue Loans */}
            <div className="glass-panel" style={{ padding: '1.25rem', borderColor: metrics.overdueLoansCount > 0 ? 'rgba(239, 68, 68, 0.4)' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>OVERDUE LOANS</span>
                <AlertTriangle size={18} color="var(--status-danger)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: metrics.overdueLoansCount > 0 ? 'var(--status-danger)' : '#fff' }}>
                {metrics.overdueLoansCount}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Requires return or fine assessment
              </div>
            </div>

            {/* Pending Requests */}
            <div
              className="glass-panel"
              onClick={() => {
                setActiveTab('loans');
                setLoansSubTab('requests');
              }}
              style={{
                padding: '1.25rem',
                cursor: 'pointer',
                borderColor: metrics.pendingRequestsCount > 0 ? 'rgba(245, 158, 11, 0.45)' : undefined,
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              title="Click to review and assess pending borrowing requests"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>PENDING REQUESTS</span>
                <Clock size={18} color="var(--status-reserved)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--status-reserved)' }}>
                {metrics.pendingRequestsCount}
              </div>
              <div style={{ fontSize: '0.75rem', color: metrics.pendingRequestsCount > 0 ? '#fef08a' : 'var(--text-muted)', marginTop: '0.25rem' }}>
                {metrics.pendingRequestsCount > 0 ? 'Action required: Review requests →' : 'All requests assessed'}
              </div>
            </div>

            {/* Outstanding Fines & Disputes */}
            <div
              className="glass-panel"
              onClick={() => {
                setActiveTab('loans');
                setLoansSubTab('fines');
              }}
              style={{
                padding: '1.25rem',
                cursor: 'pointer',
                borderColor: metrics.openFinesCount > 0 ? 'rgba(239, 68, 68, 0.45)' : undefined,
                transition: 'border-color 0.2s ease, transform 0.2s ease',
              }}
              title="Click to manage fines and resolve disputes"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)', fontWeight: 600 }}>OUTSTANDING FINES</span>
                <Scale size={18} color="var(--accent-indigo)" />
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: metrics.openFinesCount > 0 ? '#f87171' : '#fff' }}>
                {metrics.openFinesCount}
              </div>
              <div style={{ fontSize: '0.75rem', color: metrics.openDisputesCount > 0 ? '#fef08a' : 'var(--text-muted)', marginTop: '0.25rem' }}>
                {metrics.openDisputesCount > 0
                  ? `${metrics.openDisputesCount} dispute(s) under review →`
                  : `Total: ₹${metrics.totalOutstandingFinesAmount.toFixed(2)} →`}
              </div>
            </div>
          </div>

          {/* Quick Action Bar & Equipment Breakdown */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
            {/* Quick Actions Panel */}
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--dp-color-ink)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sliders size={18} color="var(--accent-cyan)" />
                Quick Administrator Actions
              </h3>
              <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
                Immediate workflows for master data management, request approvals, and stock balancing:
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <button
                  onClick={() => {
                    setActiveTab('loans');
                    setLoansSubTab('requests');
                  }}
                  className="btn btn-secondary"
                  style={{
                    fontSize: '0.85rem',
                    padding: '0.75rem 1rem',
                    borderColor: metrics.pendingRequestsCount > 0 ? 'rgba(245, 158, 11, 0.5)' : undefined,
                  }}
                >
                  <Clock size={16} />
                  Review Requests ({metrics.pendingRequestsCount})
                </button>

                <button
                  onClick={() => {
                    handleOpenComponentModal();
                  }}
                  className="btn btn-primary"
                  style={{ fontSize: '0.85rem', padding: '0.75rem 1rem' }}
                >
                  <Plus size={16} />
                  New Component
                </button>

                <button
                  onClick={handleOpenAssignStockModal}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.85rem', padding: '0.75rem 1rem' }}
                >
                  <Layers size={16} />
                  Assign Lab Stock
                </button>

                <button
                  onClick={() => {
                    handleOpenEquipmentModal();
                  }}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.85rem', padding: '0.75rem 1rem' }}
                >
                  <Cpu size={16} />
                  Register Unit
                </button>

                <button
                  onClick={() => setActiveTab('audit')}
                  className="btn btn-ghost"
                  style={{ fontSize: '0.85rem', padding: '0.75rem 1rem' }}
                >
                  <History size={16} />
                  Inspect Audit Log
                </button>
              </div>
            </div>

            {/* Serialized Equipment Status Distribution */}
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--dp-color-ink)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Cpu size={18} color="var(--accent-indigo)" />
                Serialized Equipment Asset Units ({equipmentUnits.length})
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className="badge badge-available">Available</span>
                    <span style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Ready for borrowing</span>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>{metrics.availableUnitsCount}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className="badge badge-loan">On Loan</span>
                    <span style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>With borrower</span>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>{metrics.onLoanUnitsCount}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className="badge badge-reserved">Maintenance</span>
                    <span style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Service / calibration</span>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>{metrics.maintenanceUnitsCount}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span className="badge badge-danger">Damaged / Retired</span>
                    <span style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Non-operational</span>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>
                    {metrics.damagedUnitsCount + metrics.retiredUnitsCount}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Recent Audit Transactions Preview */}
          <div className="glass-panel" style={{ padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--dp-color-ink)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <History size={18} color="var(--accent-cyan)" />
                Recent Inventory Transactions
              </h3>
              <button
                onClick={() => setActiveTab('audit')}
                className="btn btn-ghost"
                style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
              >
                View Complete Log →
              </button>
            </div>

            {auditTransactions.length === 0 ? (
              <p style={{ color: 'var(--text-dim)', fontSize: '0.875rem' }}>No inventory transactions recorded yet.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Timestamp</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Type</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Item</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Delta</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Reason</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Performed By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditTransactions.slice(0, 5).map((tx) => (
                      <tr key={tx.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.6rem 0.75rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                          {new Date(tx.occurred_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td style={{ padding: '0.6rem 0.75rem' }}>
                          <span
                            className="badge"
                            style={{
                              background:
                                tx.transaction_type === 'RECEIPT'
                                  ? 'rgba(16, 185, 129, 0.15)'
                                  : tx.transaction_type === 'WRITE_OFF'
                                  ? 'rgba(239, 68, 68, 0.15)'
                                  : 'rgba(99, 102, 241, 0.15)',
                              color:
                                tx.transaction_type === 'RECEIPT'
                                  ? '#34d399'
                                  : tx.transaction_type === 'WRITE_OFF'
                                  ? '#fca5a5'
                                  : '#a5b4fc',
                              fontSize: '0.7rem',
                            }}
                          >
                            {tx.transaction_type_display || tx.transaction_type}
                          </span>
                        </td>
                        <td style={{ padding: '0.6rem 0.75rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                          {tx.component_name} {tx.equipment_asset_tag && `(${tx.equipment_asset_tag})`}
                        </td>
                        <td style={{ padding: '0.6rem 0.75rem', fontWeight: 700, color: tx.quantity_delta > 0 ? '#34d399' : '#f87171' }}>
                          {tx.quantity_delta > 0 ? `+${tx.quantity_delta}` : tx.quantity_delta}
                        </td>
                        <td style={{ padding: '0.6rem 0.75rem', color: 'var(--text-muted)' }}>{tx.reason}</td>
                        <td style={{ padding: '0.6rem 0.75rem', color: 'var(--text-dim)' }}>{tx.performed_by_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: INVENTORY MANAGEMENT                             */}
      {/* ======================================================== */}
      {activeTab === 'inventory' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Sub-tab selection */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', background: 'rgba(255, 255, 255, 0.04)', padding: '4px', borderRadius: '8px' }}>
              <button
                onClick={() => setInventorySubTab('stocks')}
                className={`btn ${inventorySubTab === 'stocks' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}
              >
                <Layers size={15} />
                Bulk Stock Distribution ({labStocks.length})
              </button>
              <button
                onClick={() => setInventorySubTab('components')}
                className={`btn ${inventorySubTab === 'components' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '0.45rem 1rem', fontSize: '0.85rem' }}
              >
                <Package size={15} />
                Component Catalogue ({components.length})
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              {inventorySubTab === 'stocks' ? (
                <button onClick={handleOpenAssignStockModal} className="btn btn-primary" style={{ fontSize: '0.85rem' }}>
                  <Plus size={16} />
                  Assign Stock to Lab
                </button>
              ) : (
                <button onClick={() => handleOpenComponentModal()} className="btn btn-primary" style={{ fontSize: '0.85rem' }}>
                  <Plus size={16} />
                  Create New Component
                </button>
              )}
            </div>
          </div>

          {/* Subview 1: Lab Stocks */}
          {inventorySubTab === 'stocks' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              {/* Lab Filter */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <Filter size={16} color="var(--text-dim)" />
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)', fontWeight: 600 }}>FILTER BY LAB:</span>
                  <select
                    className="form-control"
                    value={stockLabFilter}
                    onChange={(e) => setStockLabFilter(e.target.value)}
                    style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
                  >
                    <option value="ALL">All Laboratories</option>
                    {labs.map((l) => (
                      <option key={l.id} value={l.id.toString()}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Total Bulk Stocks: {labStocks.filter((s) => stockLabFilter === 'ALL' || s.lab.toString() === stockLabFilter).length}
                </div>
              </div>

              {/* Lab Stocks Table */}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                      <th style={{ padding: '0.75rem 1rem' }}>Laboratory</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Component</th>
                      <th style={{ padding: '0.75rem 1rem' }}>SKU</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Mode</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Total Qty</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Unavailable</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Available</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Stock Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {labStocks
                      .filter((s) => stockLabFilter === 'ALL' || s.lab.toString() === stockLabFilter)
                      .map((stock) => (
                        <tr key={stock.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Building2 size={15} color="var(--accent-cyan)" />
                              {stock.lab_name}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{stock.component_name}</td>
                          <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            {stock.component_sku}
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <span className={`badge ${stock.component_tracking_mode === 'BULK' ? 'badge-faculty' : 'badge-student'}`}>
                              {stock.component_tracking_mode}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700 }}>
                            {stock.total_quantity}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'center', color: stock.unavailable_quantity > 0 ? 'var(--status-danger)' : 'var(--text-dim)' }}>
                            {stock.unavailable_quantity}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, color: stock.available_quantity > 0 ? 'var(--status-available)' : 'var(--text-dim)' }}>
                            {stock.available_quantity}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                            <button
                              onClick={() => handleOpenAdjustStockModal(stock)}
                              className="btn btn-secondary"
                              style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                              title="Record stock addition or removal with transactional reason"
                            >
                              <Sliders size={14} />
                              Adjust Stock
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Subview 2: Components Catalogue */}
          {inventorySubTab === 'components' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              {/* Search and Category Filter */}
              <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.25rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ flex: '1', minWidth: '240px', position: 'relative' }}>
                  <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Search by component name or SKU..."
                    value={compSearch}
                    onChange={(e) => setCompSearch(e.target.value)}
                    style={{ paddingLeft: '36px' }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Filter size={16} color="var(--text-dim)" />
                  <select
                    className="form-control"
                    value={compCategoryFilter}
                    onChange={(e) => setCompCategoryFilter(e.target.value)}
                    style={{ width: 'auto' }}
                  >
                    <option value="ALL">All Categories</option>
                    {Array.from(new Set(components.map((c) => c.category).filter(Boolean))).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Components Table */}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                      <th style={{ padding: '0.75rem 1rem' }}>SKU</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Component Name</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Category</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Tracking Mode</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {components
                      .filter((c) => {
                        const matchesSearch =
                          c.name.toLowerCase().includes(compSearch.toLowerCase()) ||
                          c.sku.toLowerCase().includes(compSearch.toLowerCase());
                        const matchesCat = compCategoryFilter === 'ALL' || c.category === compCategoryFilter;
                        return matchesSearch && matchesCat;
                      })
                      .map((comp) => (
                        <tr key={comp.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>
                            {comp.sku}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                            {comp.name}
                            {comp.description && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '2px', maxWidth: '350px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                                {comp.description}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>{comp.category || '—'}</td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <span className={`badge ${comp.tracking_mode === 'BULK' ? 'badge-faculty' : 'badge-student'}`}>
                              {comp.tracking_mode === 'BULK' ? 'Bulk Stock' : 'Serialized Unit'}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <span className={`badge ${comp.is_active ? 'badge-available' : 'badge-danger'}`}>
                              {comp.is_active ? 'Active' : 'Archived'}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                            <button
                              onClick={() => handleOpenComponentModal(comp)}
                              className="btn btn-secondary"
                              style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                            >
                              <Edit2 size={13} />
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB: LABORATORIES & FACILITIES                           */}
      {/* ======================================================== */}
      {activeTab === 'labs' && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Building2 size={20} color="var(--accent-cyan)" />
                University Laboratories & Facilities
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.2rem' }}>
                Configure lab rooms, locations, and operational statuses across academic departments.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search lab name or location..."
                  style={{ paddingLeft: '2.1rem', fontSize: '0.825rem', width: '240px' }}
                  value={labSearch}
                  onChange={(e) => setLabSearch(e.target.value)}
                />
              </div>
              <button onClick={() => handleOpenLabModal()} className="btn btn-primary" style={{ fontSize: '0.85rem' }}>
                <Plus size={15} />
                Register Laboratory
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                  <th style={{ padding: '0.75rem 1rem' }}>ID</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Laboratory Facility</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Physical Location</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Assigned Stocks</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Equipment Units</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {labs
                  .filter((l) => {
                    if (!labSearch.trim()) return true;
                    const q = labSearch.toLowerCase();
                    return l.name.toLowerCase().includes(q) || (l.location && l.location.toLowerCase().includes(q));
                  })
                  .map((lab) => {
                    const assignedStocksCount = labStocks.filter((s) => s.lab === lab.id).length;
                    const assignedEquipCount = equipmentUnits.filter((e) => e.lab === lab.id).length;

                    return (
                      <tr key={lab.id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.05)' }}>
                        <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                          #{lab.id}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--text-main)' }}>
                          {lab.name}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-dim)' }}>
                          {lab.location || '—'}
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span className={`badge ${lab.is_active ? 'badge-available' : 'badge-danger'}`}>
                            {lab.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span className="badge badge-neutral">
                            {assignedStocksCount} stock record{assignedStocksCount === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span className="badge badge-student">
                            {assignedEquipCount} unit{assignedEquipCount === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                            <button
                              onClick={() => {
                                setStockLabFilter(String(lab.id));
                                setActiveTab('inventory');
                              }}
                              className="btn btn-secondary"
                              style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                              title="View lab inventory"
                            >
                              View Stock
                            </button>
                            <button
                              onClick={() => handleToggleLabStatus(lab)}
                              className="btn btn-secondary"
                              style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                              title={lab.is_active ? 'Deactivate lab' : 'Activate lab'}
                            >
                              {lab.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              onClick={() => handleOpenLabModal(lab)}
                              className="btn btn-primary"
                              style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                            >
                              <Edit2 size={13} />
                              Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: EQUIPMENT MANAGEMENT (SERIALIZED UNITS)          */}
      {/* ======================================================== */}
      {activeTab === 'equipment' && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Building2 size={16} color="var(--text-dim)" />
                <select
                  className="form-control"
                  value={equipLabFilter}
                  onChange={(e) => setEquipLabFilter(e.target.value)}
                  style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                >
                  <option value="ALL">All Laboratories</option>
                  {labs.map((l) => (
                    <option key={l.id} value={l.id.toString()}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Filter size={16} color="var(--text-dim)" />
                <select
                  className="form-control"
                  value={equipStatusFilter}
                  onChange={(e) => setEquipStatusFilter(e.target.value)}
                  style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="AVAILABLE">Available</option>
                  <option value="ON_LOAN">On Loan</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="DAMAGED">Damaged</option>
                  <option value="RETIRED">Retired</option>
                </select>
              </div>
            </div>

            <button onClick={() => handleOpenEquipmentModal()} className="btn btn-primary" style={{ fontSize: '0.85rem' }}>
              <Plus size={16} />
              Register Equipment Unit
            </button>
          </div>

          {/* Equipment Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                  <th style={{ padding: '0.75rem 1rem' }}>Asset Tag</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Component</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Laboratory</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Serial Number</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Condition Notes</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {equipmentUnits
                  .filter((u) => {
                    const matchesLab = equipLabFilter === 'ALL' || u.lab.toString() === equipLabFilter;
                    const matchesStatus = equipStatusFilter === 'ALL' || u.status === equipStatusFilter;
                    return matchesLab && matchesStatus;
                  })
                  .map((unit) => (
                    <tr key={unit.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                        {unit.asset_tag}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>{unit.component_name}</td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>{unit.lab_name}</td>
                      <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                        {unit.serial_number || '—'}
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <span
                          className={`badge ${
                            unit.status === 'AVAILABLE'
                              ? 'badge-available'
                              : unit.status === 'ON_LOAN'
                              ? 'badge-loan'
                              : unit.status === 'MAINTENANCE'
                              ? 'badge-reserved'
                              : 'badge-danger'
                          }`}
                        >
                          {unit.status_display || unit.status}
                        </span>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontSize: '0.8rem', maxWidth: '240px' }}>
                        {unit.condition_notes || 'Good working condition'}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => handleOpenEquipmentModal(unit)}
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem' }}
                            title="Update unit condition or notes"
                          >
                            <Edit2 size={13} />
                            Edit
                          </button>
                          {unit.status !== 'RETIRED' && (
                            <button
                              onClick={() => handleOpenRetireModal(unit)}
                              disabled={unit.status === 'ON_LOAN'}
                              className="btn btn-ghost"
                              style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem', color: 'var(--status-danger)' }}
                              title={unit.status === 'ON_LOAN' ? 'Cannot retire unit while on loan' : 'Retire unit from service'}
                            >
                              <Wrench size={13} />
                              Retire
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: BORROWING REQUESTS, SYSTEM LOANS & RETURNS        */}
      {/* ======================================================== */}
      {activeTab === 'loans' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Sub Navigation */}
          <div
            style={{
              display: 'flex',
              gap: '0.5rem',
              borderBottom: '1px solid var(--border-subtle)',
              paddingBottom: '0.75rem',
              flexWrap: 'wrap',
            }}
          >
            <button
              onClick={() => setLoansSubTab('requests')}
              className={`btn ${loansSubTab === 'requests' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '0.875rem', padding: '0.5rem 1.15rem' }}
            >
              <Clock size={16} />
              Pending Borrowing Requests
              <span
                style={{
                  background: metrics.pendingRequestsCount > 0 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(255, 255, 255, 0.15)',
                  color: metrics.pendingRequestsCount > 0 ? '#fef08a' : 'inherit',
                  fontWeight: 700,
                  padding: '1px 8px',
                  borderRadius: '10px',
                  fontSize: '0.75rem',
                  marginLeft: '6px',
                }}
              >
                {metrics.pendingRequestsCount}
              </span>
            </button>

            <button
              onClick={() => setLoansSubTab('loans')}
              className={`btn ${loansSubTab === 'loans' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '0.875rem', padding: '0.5rem 1.15rem' }}
            >
              <RotateCcw size={16} />
              Active Loans & Returns
              <span style={{ background: 'rgba(255, 255, 255, 0.15)', padding: '1px 8px', borderRadius: '10px', fontSize: '0.75rem', marginLeft: '6px' }}>
                {loans.length}
              </span>
              {metrics.overdueLoansCount > 0 && (
                <span style={{ background: 'rgba(239, 68, 68, 0.35)', color: '#fca5a5', padding: '1px 6px', borderRadius: '10px', fontSize: '0.75rem', marginLeft: '4px' }}>
                  {metrics.overdueLoansCount} Overdue
                </span>
              )}
            </button>

            <button
              onClick={() => setLoansSubTab('all-requests')}
              className={`btn ${loansSubTab === 'all-requests' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '0.875rem', padding: '0.5rem 1.15rem' }}
            >
              <History size={16} />
              All Request Records
              <span style={{ background: 'rgba(255, 255, 255, 0.15)', padding: '1px 8px', borderRadius: '10px', fontSize: '0.75rem', marginLeft: '6px' }}>
                {borrowRequests.length}
              </span>
            </button>

            <button
              onClick={() => setLoansSubTab('fines')}
              className={`btn ${loansSubTab === 'fines' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontSize: '0.875rem', padding: '0.5rem 1.15rem' }}
            >
              <Scale size={16} />
              Fines & Disputes
              <span
                style={{
                  background: metrics.openFinesCount > 0 ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.15)',
                  color: metrics.openFinesCount > 0 ? '#fca5a5' : 'inherit',
                  padding: '1px 8px',
                  borderRadius: '10px',
                  fontSize: '0.75rem',
                  marginLeft: '6px',
                  fontWeight: 700,
                }}
              >
                {fines.length}
              </span>
              {metrics.openDisputesCount > 0 && (
                <span
                  style={{
                    background: 'rgba(245, 158, 11, 0.35)',
                    color: '#fef08a',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontSize: '0.75rem',
                    marginLeft: '4px',
                    fontWeight: 700,
                  }}
                >
                  {metrics.openDisputesCount} Disputed
                </span>
              )}
            </button>
          </div>

          {/* SUB-TAB A: PENDING BORROWING REQUESTS */}
          {loansSubTab === 'requests' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              {/* Header and Filter Controls */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {/* Search Bar */}
                  <div style={{ position: 'relative', minWidth: '220px' }}>
                    <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Search request or requester..."
                      value={requestSearch}
                      onChange={(e) => setRequestSearch(e.target.value)}
                      style={{ paddingLeft: '34px', fontSize: '0.85rem' }}
                    />
                  </div>

                  {/* Laboratory Filter */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Building2 size={15} color="var(--text-dim)" />
                    <select
                      className="form-control"
                      value={requestFilterLab}
                      onChange={(e) => setRequestFilterLab(e.target.value)}
                      style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
                    >
                      <option value="ALL">All Laboratories</option>
                      {labs.map((lab) => (
                        <option key={lab.id} value={lab.id}>
                          {lab.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Status Filter */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Filter size={15} color="var(--text-dim)" />
                    <select
                      className="form-control"
                      value={requestFilterStatus}
                      onChange={(e) => setRequestFilterStatus(e.target.value)}
                      style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
                    >
                      <option value="PENDING">Pending Review (Submitted / Under Review)</option>
                      <option value="ALL">All Statuses</option>
                      <option value="APPROVED">Approved Only</option>
                      <option value="REJECTED">Rejected Only</option>
                    </select>
                  </div>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Showing {filteredRequests.length} borrowing requests
                </div>
              </div>

              {/* Requests List */}
              {filteredRequests.length === 0 ? (
                <div style={{ padding: '3rem 1rem', textAlign: 'center' }}>
                  <CheckCircle2 size={36} color="var(--status-available)" style={{ margin: '0 auto 0.75rem' }} />
                  <h3 style={{ fontSize: '1.15rem', color: 'var(--dp-color-ink)', fontWeight: 700 }}>
                    {requestFilterStatus === 'PENDING' ? 'No Pending Borrowing Requests' : 'No Requests Found'}
                  </h3>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
                    {requestFilterStatus === 'PENDING'
                      ? 'All submitted borrowing requests have been reviewed and assessed.'
                      : 'Try clearing your search query or choosing a different laboratory.'}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {filteredRequests.map((req) => {
                    const isPending = req.status === 'SUBMITTED' || req.status === 'UNDER_REVIEW';

                    return (
                      <div
                        key={req.id}
                        style={{
                          background: 'rgba(255, 255, 255, 0.02)',
                          border: isPending ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          padding: '1.25rem',
                          transition: 'border-color 0.2s ease',
                        }}
                      >
                        {/* Top Summary Bar */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)', fontSize: '1rem' }}>
                              REQ#{req.id}
                            </span>
                            <span
                              className={`badge ${
                                req.status === 'APPROVED'
                                  ? 'badge-available'
                                  : req.status === 'REJECTED'
                                  ? 'badge-danger'
                                  : req.status === 'CANCELLED'
                                  ? 'badge-ghost'
                                  : 'badge-reserved'
                              }`}
                            >
                              {req.status_display || req.status}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                              <Building2 size={14} color="var(--accent-cyan)" />
                              {req.lab_name}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.8rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                            <span>
                              <Clock size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                              Submitted: {new Date(req.submitted_at).toLocaleString()}
                            </span>
                            {req.needed_by && (
                              <span>
                                Needed by: <strong style={{ color: 'var(--text-muted)' }}>{new Date(req.needed_by).toLocaleDateString()}</strong>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Middle Info: Requester and Purpose */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                          <div>
                            Requester:{' '}
                            <strong style={{ color: 'var(--dp-color-ink)' }}>
                              {req.requester_name || req.requester_username}
                            </strong>{' '}
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                              (@{req.requester_username})
                            </span>
                          </div>
                          <div>
                            Purpose:{' '}
                            <span style={{ color: 'var(--dp-color-ink)', fontWeight: 500 }}>
                              {req.purpose_display || req.purpose}
                            </span>
                          </div>
                        </div>

                        {req.purpose_description && (
                          <div style={{ fontSize: '0.825rem', color: 'var(--text-dim)', fontStyle: 'italic', marginBottom: '0.85rem' }}>
                            "{req.purpose_description}"
                          </div>
                        )}

                        {/* Requested Line Items */}
                        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem', marginTop: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600 }}>
                              Requested Items:
                            </span>
                            {(req.items && req.items.length > 0) ? (
                              req.items.map((it) => (
                                <span
                                  key={it.id}
                                  style={{
                                    background: 'var(--bg-surface-elevated)',
                                    border: '1px solid var(--border-subtle)',
                                    borderRadius: 'var(--radius-sm)',
                                    padding: '0.25rem 0.65rem',
                                    fontSize: '0.8rem',
                                    color: 'var(--dp-color-ink)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  <strong>{it.component_name}</strong>: {it.requested_quantity} unit(s)
                                  <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>
                                    ({it.component_tracking_mode})
                                  </span>
                                </span>
                              ))
                            ) : (
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                                {req.total_items_count || 1} component item(s)
                              </span>
                            )}
                          </div>

                          {/* Action Buttons */}
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <button
                              onClick={() => handleOpenDetails(req)}
                              className="btn btn-secondary"
                              style={{ fontSize: '0.8rem', padding: '0.4rem 0.85rem' }}
                              title="View full request breakdown and audit notes"
                            >
                              <FileText size={14} />
                              View Details
                            </button>

                            {isPending ? (
                              <>
                                <button
                                  onClick={() => handleOpenDecision(req, 'approve')}
                                  className="btn btn-primary"
                                  style={{ background: 'linear-gradient(135deg, #059669, #10b981)', fontSize: '0.8rem', padding: '0.4rem 0.95rem' }}
                                  title="Assess and approve borrowing request"
                                >
                                  <ThumbsUp size={14} />
                                  Approve
                                </button>

                                <button
                                  onClick={() => handleOpenDecision(req, 'reject')}
                                  className="btn btn-danger"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.95rem' }}
                                  title="Reject borrowing request with required reason"
                                >
                                  <ThumbsDown size={14} />
                                  Reject
                                </button>
                              </>
                            ) : req.status === 'APPROVED' || req.status === 'PARTIALLY_APPROVED' ? (
                              <button
                                onClick={() => setIssuingReq(req)}
                                className="btn btn-primary"
                                style={{ background: 'linear-gradient(135deg, #059669, #10b981)', fontSize: '0.8rem', padding: '0.4rem 0.95rem' }}
                                title="Issue physical loan for this approved request"
                              >
                                <PackageCheck size={14} />
                                Issue Loan
                              </button>
                            ) : req.reviewed_at ? (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontStyle: 'italic' }}>
                                Assessed by {req.reviewed_by_name || 'Staff'} on {new Date(req.reviewed_at).toLocaleDateString()}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB B: ACTIVE LOANS & RETURNS */}
          {loansSubTab === 'loans' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <Filter size={16} color="var(--text-dim)" />
                  <select
                    className="form-control"
                    value={loanStatusFilter}
                    onChange={(e) => setLoanStatusFilter(e.target.value)}
                    style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
                  >
                    <option value="ALL">All Loan Statuses</option>
                    <option value="OPEN">Open (Active)</option>
                    <option value="PARTIALLY_RETURNED">Partially Returned</option>
                    <option value="RETURNED">Fully Returned</option>
                    <option value="OVERDUE">Overdue Only</option>
                  </select>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Showing {loans.length} recorded loans across all university laboratories.
                </div>
              </div>

              {/* Ready to Issue Banner if approved requests waiting */}
              {readyToIssueRequests.length > 0 && (
                <div
                  style={{
                    background: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem 1.25rem',
                    marginBottom: '1.25rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.75rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <PackageCheck size={20} color="var(--status-available)" />
                    <div>
                      <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)', fontSize: '0.9rem' }}>
                        {readyToIssueRequests.length} Approved Request{readyToIssueRequests.length > 1 ? 's' : ''} Ready for Loan Issuance
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                        Approved requests have active inventory reservations and can be checked out to borrowers.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      onClick={() => setIssuingReq(readyToIssueRequests[0])}
                      className="btn btn-primary"
                      style={{ fontSize: '0.8rem', padding: '0.4rem 0.85rem', background: 'linear-gradient(135deg, #059669, #10b981)' }}
                    >
                      <PackageCheck size={14} /> Issue REQ#{readyToIssueRequests[0].id}
                    </button>
                    {readyToIssueRequests.length > 1 && (
                      <button
                        onClick={() => setLoansSubTab('all-requests')}
                        className="btn btn-secondary"
                        style={{ fontSize: '0.8rem', padding: '0.4rem 0.85rem' }}
                      >
                        View All Approved
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Loans Table */}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                      <th style={{ padding: '0.75rem 1rem' }}>Loan ID</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Borrower</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Issued Date</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Components & Units</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loans.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '3rem 1rem' }}>
                          <CheckCircle2 size={36} color="var(--status-available)" style={{ margin: '0 auto 0.75rem' }} />
                          <h3 style={{ fontSize: '1.15rem', color: 'var(--dp-color-ink)', fontWeight: 700 }}>
                            No Active Loans Recorded
                          </h3>
                          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem', maxWidth: '480px', margin: '0.25rem auto 0' }}>
                            {readyToIssueRequests.length > 0
                              ? `${readyToIssueRequests.length} approved borrowing request(s) are awaiting physical loan issuance. Click "Issue Loan" to check out hardware to the borrower.`
                              : 'There are currently no active loans or overdue returns across university facilities.'}
                          </p>
                        </td>
                      </tr>
                    ) : (
                      loans
                      .filter((loan) => {
                        if (loanStatusFilter === 'ALL') return true;
                        if (loanStatusFilter === 'OVERDUE') {
                          return (
                            (loan.status === 'OPEN' || loan.status === 'PARTIALLY_RETURNED') &&
                            loan.items.some((i) => new Date(i.due_at).getTime() < currentTime && i.return_status !== 'RETURNED')
                          );
                        }
                        return loan.status === loanStatusFilter;
                      })
                      .map((loan) => {
                        const isOverdue =
                          (loan.status === 'OPEN' || loan.status === 'PARTIALLY_RETURNED') &&
                          loan.items.some((i) => new Date(i.due_at).getTime() < currentTime && i.return_status !== 'RETURNED');

                        return (
                          <tr key={loan.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                            <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                              LOAN#{loan.id}
                            </td>
                            <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                              {loan.requester_name}
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>REQ#{loan.borrow_request_id}</div>
                            </td>
                            <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>
                              {new Date(loan.issued_at).toLocaleDateString()}
                            </td>
                            <td style={{ padding: '0.75rem 1rem' }}>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <span
                                  className={`badge ${
                                    loan.status === 'RETURNED'
                                      ? 'badge-available'
                                      : loan.status === 'OPEN'
                                      ? 'badge-loan'
                                      : 'badge-reserved'
                                  }`}
                                >
                                  {loan.status_display || loan.status}
                                </span>
                                {isOverdue && <span className="badge badge-danger">OVERDUE</span>}
                              </div>
                            </td>
                            <td style={{ padding: '0.75rem 1rem' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {loan.items.map((item) => (
                                  <div key={item.id} style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                    <strong style={{ color: 'var(--dp-color-ink)' }}>{item.component_name}</strong>: {item.quantity_returned}/{item.quantity_issued} returned
                                    {item.quantity_damaged > 0 && <span style={{ color: '#fca5a5' }}> ({item.quantity_damaged} damaged)</span>}
                                    {item.equipment_assignments.length > 0 && (
                                      <span style={{ color: 'var(--accent-cyan)', marginLeft: '4px' }}>
                                        [{item.equipment_assignments.map((eq) => eq.asset_tag).join(', ')}]
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                {loan.items.some((i) => i.quantity_damaged > 0) && (
                                  <button
                                    onClick={() => {
                                      setLoansSubTab('fines');
                                      setFineActiveView('damage-reports');
                                    }}
                                    className="btn btn-secondary"
                                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', borderColor: 'rgba(239, 68, 68, 0.4)', color: '#fca5a5' }}
                                    title="View Damage Reports & Assess Fines"
                                  >
                                    <AlertTriangle size={13} color="#fca5a5" />
                                    Damage Reports
                                  </button>
                                )}
                                {loan.status !== 'RETURNED' && (
                                  <button
                                    onClick={() => {
                                      setReturningLoan(loan);
                                      setReturnModalOpen(true);
                                    }}
                                    className="btn btn-primary"
                                    style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}
                                  >
                                    <RotateCcw size={14} />
                                    Process Return
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB C: ALL REQUEST RECORDS */}
          {loansSubTab === 'all-requests' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--dp-color-ink)', margin: 0 }}>
                  System-Wide Borrowing Request Audit Log
                </h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Total of {borrowRequests.length} requests recorded
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                      <th style={{ padding: '0.75rem 1rem' }}>Request ID</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Requester</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Laboratory</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Purpose</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Items</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                      <th style={{ padding: '0.75rem 1rem' }}>Submitted</th>
                      <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {borrowRequests.map((req) => (
                      <tr key={req.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                          REQ#{req.id}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                          {req.requester_name || req.requester_username}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>
                          {req.lab_name}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-dim)' }}>
                          {req.purpose_display || req.purpose}
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          {req.items && req.items.length > 0 ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--dp-color-ink)' }}>
                              {req.items.map((i) => `${i.component_name} (${i.requested_quantity})`).join(', ')}
                            </span>
                          ) : (
                            <span>{req.total_items_count || 1} item(s)</span>
                          )}
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span
                            className={`badge ${
                              req.status === 'APPROVED'
                                ? 'badge-available'
                                : req.status === 'REJECTED'
                                ? 'badge-danger'
                                : req.status === 'CANCELLED'
                                ? 'badge-ghost'
                                : 'badge-reserved'
                            }`}
                          >
                            {req.status_display || req.status}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                          {new Date(req.submitted_at).toLocaleDateString()}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                            {(req.status === 'APPROVED' || req.status === 'PARTIALLY_APPROVED') && (
                              <button
                                onClick={() => setIssuingReq(req)}
                                className="btn btn-primary"
                                style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem', background: 'linear-gradient(135deg, #059669, #10b981)' }}
                                title="Issue physical loan for this approved request"
                              >
                                <PackageCheck size={14} /> Issue Loan
                              </button>
                            )}
                            <button
                              onClick={() => handleOpenDetails(req)}
                              className="btn btn-ghost"
                              style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                            >
                              <FileText size={14} /> Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB D: FINES & DISPUTES */}
          {loansSubTab === 'fines' && (
            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              {/* Header and Summary Metrics */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--dp-color-ink)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Scale size={20} color="var(--accent-indigo)" />
                    Laboratory Fines & Dispute Adjudication
                  </h3>
                  <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                    Oversee assessed penalties, resolve student disputes, and record settled fine accounts.
                  </div>
                </div>

                {/* Sub-view switch: All Fines vs Disputes Queue vs Damage Reports */}
                <div style={{ display: 'flex', background: 'rgba(255, 255, 255, 0.05)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border-subtle)', gap: '2px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => setFineActiveView('fines')}
                    className={`btn ${fineActiveView === 'fines' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem' }}
                  >
                    <Receipt size={14} /> All Fines ({filteredFines.length})
                  </button>
                  <button
                    onClick={() => setFineActiveView('disputes')}
                    className={`btn ${fineActiveView === 'disputes' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem' }}
                  >
                    <Scale size={14} /> Disputes Queue ({disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW').length})
                  </button>
                  <button
                    onClick={() => setFineActiveView('damage-reports')}
                    className={`btn ${fineActiveView === 'damage-reports' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <AlertTriangle size={14} color="#f59e0b" /> Damage Reports ({damageReports.length})
                    {metrics.pendingDamageReportsCount > 0 && (
                      <span style={{ background: '#f59e0b', color: '#000', fontSize: '0.7rem', fontWeight: 800, padding: '1px 6px', borderRadius: '10px' }}>
                        {metrics.pendingDamageReportsCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* KPI Mini-Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>OUTSTANDING FINES</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: metrics.openFinesCount > 0 ? '#f87171' : '#fff', marginTop: '0.25rem' }}>
                    ₹{metrics.totalOutstandingFinesAmount.toFixed(2)}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{metrics.openFinesCount} fine(s) pending</div>
                </div>

                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>ACTIVE DISPUTES</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: metrics.openDisputesCount > 0 ? '#fef08a' : '#fff', marginTop: '0.25rem' }}>
                    {metrics.openDisputesCount}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Awaiting staff adjudication</div>
                </div>

                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>PENDING DAMAGE ASSESSMENTS</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: metrics.pendingDamageReportsCount > 0 ? '#f59e0b' : '#fff', marginTop: '0.25rem' }}>
                    {metrics.pendingDamageReportsCount}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {metrics.pendingDamageReportsCount > 0 ? 'Review & assess penalty' : 'All damages assessed'}
                  </div>
                </div>

                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>PAID / SETTLED</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--status-available)', marginTop: '0.25rem' }}>
                    {fines.filter((f) => f.status === 'PAID').length}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Full payment received</div>
                </div>

                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>WAIVED / FORGIVEN</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-dim)', marginTop: '0.25rem' }}>
                    {fines.filter((f) => f.status === 'WAIVED').length}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Resolved by staff or dispute</div>
                </div>
              </div>

              {/* Search & Filter Bar */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1.25rem' }}>
                <div style={{ position: 'relative', minWidth: '240px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Search borrower, fine #, component..."
                    value={fineSearch}
                    onChange={(e) => setFineSearch(e.target.value)}
                    style={{ paddingLeft: '34px', fontSize: '0.85rem' }}
                  />
                </div>

                {fineActiveView === 'fines' && (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Filter size={15} color="var(--text-dim)" />
                      <select
                        className="form-control"
                        value={fineFilterStatus}
                        onChange={(e) => setFineFilterStatus(e.target.value)}
                        style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="OPEN">Open / Pending</option>
                        <option value="DISPUTED">Disputed</option>
                        <option value="PAID">Paid</option>
                        <option value="WAIVED">Waived</option>
                      </select>
                    </div>

                    <select
                      className="form-control"
                      value={fineFilterType}
                      onChange={(e) => setFineFilterType(e.target.value)}
                      style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                    >
                      <option value="ALL">All Fine Types</option>
                      <option value="OVERDUE">Overdue Return</option>
                      <option value="DAMAGE">Hardware Damage</option>
                      <option value="LOSS">Equipment Loss</option>
                      <option value="OTHER">Other Penalty</option>
                    </select>
                  </>
                )}

                {fineActiveView === 'damage-reports' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Filter size={15} color="var(--text-dim)" />
                    <select
                      className="form-control"
                      value={damageFilterStatus}
                      onChange={(e) => setDamageFilterStatus(e.target.value)}
                      style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                    >
                      <option value="ALL">All Reports</option>
                      <option value="PENDING">Pending Assessment Only</option>
                      <option value="REPORTED">Reported</option>
                      <option value="UNDER_REVIEW">Under Review</option>
                      <option value="CONFIRMED">Confirmed / Assessed</option>
                      <option value="DISMISSED">Dismissed</option>
                    </select>
                  </div>
                )}
              </div>

              {/* VIEW 1: FINES TABLE */}
              {fineActiveView === 'fines' && (
                <div style={{ overflowX: 'auto' }}>
                  {filteredFines.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                      <CheckCircle2 size={36} color="var(--status-available)" style={{ margin: '0 auto 0.75rem' }} />
                      <h4 style={{ fontSize: '1.05rem', color: 'var(--dp-color-ink)', margin: '0 0 0.25rem' }}>No Fine Records Found</h4>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-dim)', margin: 0 }}>
                        {fineSearch || fineFilterStatus !== 'ALL' || fineFilterType !== 'ALL'
                          ? 'No fines match the selected filters.'
                          : 'There are currently zero penalties or fines recorded in the system.'}
                      </p>
                    </div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                          <th style={{ padding: '0.75rem 1rem' }}>Fine ID</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Borrower</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Related Loan / Request</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Reason</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Amount</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Assessed Date</th>
                          <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredFines.map((fine) => {
                          const isActionLoading = fineActionLoadingId === fine.id;
                          return (
                            <tr key={fine.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                              <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                                FINE#{fine.id}
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                                  {fine.recipient_name || fine.recipient_username}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                                  @{fine.recipient_username}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>{fine.component_name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                                  {fine.loan_id ? `LOAN#${fine.loan_id}` : 'Loan'} {fine.borrow_request_id ? `(REQ#${fine.borrow_request_id})` : ''}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem', maxWidth: '240px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                {fine.reason}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 800, color: fine.status === 'PAID' ? 'var(--status-available)' : fine.status === 'WAIVED' ? 'var(--text-dim)' : '#f87171' }}>
                                ₹{fine.amount}
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <span
                                  className={`badge ${
                                    fine.status === 'PAID'
                                      ? 'badge-available'
                                      : fine.status === 'WAIVED'
                                      ? 'badge-neutral'
                                      : fine.status === 'DISPUTED'
                                      ? 'badge-faculty'
                                      : 'badge-danger'
                                  }`}
                                >
                                  {fine.status_display}
                                </span>
                              </td>
                              <td style={{ padding: '0.75rem 1rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                {new Date(fine.assessed_at).toLocaleDateString()}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                                <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                                  <button
                                    onClick={() => setSelectedFineForDetail(fine)}
                                    className="btn btn-ghost"
                                    style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                                    title="View Fine Details"
                                  >
                                    <Eye size={13} /> Details
                                  </button>

                                  {fine.status === 'OPEN' && (
                                    <button
                                      disabled={isActionLoading}
                                      onClick={() => handlePayFine(fine)}
                                      className="btn btn-secondary"
                                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem', color: 'var(--status-available)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
                                      title="Record Payment"
                                    >
                                      {isActionLoading ? <Loader2 size={13} className="spin" /> : <CreditCard size={13} />} Mark Paid
                                    </button>
                                  )}

                                  {(fine.status === 'OPEN' || fine.status === 'DISPUTED') && (
                                    <button
                                      disabled={isActionLoading}
                                      onClick={() => handleWaiveFine(fine)}
                                      className="btn btn-secondary"
                                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem', color: 'var(--text-dim)', borderColor: 'var(--border-subtle)' }}
                                      title="Waive Fine"
                                    >
                                      {isActionLoading ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />} Waive
                                    </button>
                                  )}

                                  {fine.status === 'DISPUTED' && (
                                    <button
                                      onClick={() => {
                                        const matchingDispute = disputes.find((d) => d.fine === fine.id && (d.status === 'OPEN' || d.status === 'UNDER_REVIEW'));
                                        if (matchingDispute) {
                                          handleOpenResolveDispute(matchingDispute);
                                        } else {
                                          setFineActiveView('disputes');
                                        }
                                      }}
                                      className="btn btn-primary"
                                      style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem', background: 'linear-gradient(135deg, #d97706, #f59e0b)' }}
                                      title="Adjudicate Dispute"
                                    >
                                      <Scale size={13} /> Adjudicate
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* VIEW 2: DISPUTES QUEUE */}
              {fineActiveView === 'disputes' && (
                <div>
                  {filteredDisputes.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                      <CheckCircle2 size={36} color="var(--status-available)" style={{ margin: '0 auto 0.75rem' }} />
                      <h4 style={{ fontSize: '1.05rem', color: 'var(--dp-color-ink)', margin: '0 0 0.25rem' }}>No Active Disputes</h4>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-dim)', margin: 0 }}>
                        All student fine disputes have been adjudicated.
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {filteredDisputes.map((dispute) => {
                        const isUnderReview = dispute.status === 'OPEN' || dispute.status === 'UNDER_REVIEW';
                        return (
                          <div
                            key={dispute.id}
                            style={{
                              background: 'rgba(255, 255, 255, 0.02)',
                              border: `1px solid ${isUnderReview ? 'rgba(245, 158, 11, 0.4)' : 'var(--border-subtle)'}`,
                              borderRadius: 'var(--radius-md)',
                              padding: '1.25rem',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--accent-cyan)' }}>
                                    DISPUTE#{dispute.id}
                                  </span>
                                  <span
                                    className={`badge ${
                                      dispute.status === 'UPHELD'
                                        ? 'badge-available'
                                        : dispute.status === 'REJECTED'
                                        ? 'badge-danger'
                                        : dispute.status === 'WITHDRAWN'
                                        ? 'badge-neutral'
                                        : 'badge-faculty'
                                    }`}
                                  >
                                    {dispute.status_display}
                                  </span>
                                  <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                                    Targeting FINE#{dispute.fine}
                                  </span>
                                </div>
                                <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                                  Raised by <strong style={{ color: 'var(--dp-color-ink)' }}>{dispute.raised_by_name || dispute.raised_by_username}</strong> on {new Date(dispute.created_at).toLocaleString()}
                                </div>
                              </div>

                              {isUnderReview && (
                                <button
                                  onClick={() => handleOpenResolveDispute(dispute)}
                                  className="btn btn-primary"
                                  style={{ fontSize: '0.8rem', padding: '0.4rem 0.9rem', background: 'linear-gradient(135deg, #4f46e5, #06b6d4)' }}
                                >
                                  <Scale size={14} /> Adjudicate Dispute
                                </button>
                              )}
                            </div>

                            {/* Fine details preview */}
                            {dispute.fine_details && (
                              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.65rem 0.85rem', borderRadius: '6px', marginBottom: '0.75rem', fontSize: '0.8rem', display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
                                <div><span style={{ color: 'var(--text-dim)' }}>Hardware:</span> <strong>{dispute.fine_details.component_name}</strong></div>
                                <div><span style={{ color: 'var(--text-dim)' }}>Fine Amount:</span> <strong style={{ color: '#f87171' }}>₹{dispute.fine_details.amount}</strong></div>
                                <div><span style={{ color: 'var(--text-dim)' }}>Fine Reason:</span> {dispute.fine_details.reason}</div>
                              </div>
                            )}

                            {/* Student explanation */}
                            <div style={{ background: 'rgba(0, 0, 0, 0.25)', padding: '0.75rem 1rem', borderRadius: '6px', fontSize: '0.85rem', borderLeft: '3px solid var(--accent-indigo)' }}>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                                Student's Dispute Grounds
                              </div>
                              <div style={{ color: 'var(--dp-color-ink)', whiteSpace: 'pre-wrap' }}>{dispute.description}</div>
                            </div>

                            {/* Resolution info if resolved */}
                            {dispute.resolved_at && (
                              <div style={{ marginTop: '0.75rem', padding: '0.75rem 1rem', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '6px', fontSize: '0.825rem', border: '1px solid var(--border-subtle)' }}>
                                <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem', textTransform: 'uppercase', fontWeight: 600 }}>
                                  Adjudication Audit Findings
                                </div>
                                <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                                  Resolved by <strong style={{ color: 'var(--dp-color-ink)' }}>{dispute.resolved_by_name || 'Administrator'}</strong> on {new Date(dispute.resolved_at).toLocaleString()}:
                                </div>
                                <div style={{ color: 'var(--dp-color-ink)', fontStyle: 'italic', marginTop: '0.25rem' }}>
                                  "{dispute.resolution_note}"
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

              {/* VIEW 3: DAMAGE REPORTS TABLE */}
              {fineActiveView === 'damage-reports' && (
                <div style={{ overflowX: 'auto' }}>
                  {filteredDamageReports.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
                      <CheckCircle2 size={36} color="var(--status-available)" style={{ margin: '0 auto 0.75rem' }} />
                      <h4 style={{ fontSize: '1.05rem', color: 'var(--dp-color-ink)', margin: '0 0 0.25rem' }}>No Damage Reports Found</h4>
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-dim)', margin: 0 }}>
                        {fineSearch || damageFilterStatus !== 'ALL'
                          ? 'No damage reports match the selected filters.'
                          : 'There are currently zero hardware damage incidents recorded.'}
                      </p>
                    </div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                          <th style={{ padding: '0.75rem 1rem' }}>Damage ID</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Borrower</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Component / Unit</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Loan Ref</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Incident Notes</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Report Status</th>
                          <th style={{ padding: '0.75rem 1rem' }}>Fine Assessment</th>
                          <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredDamageReports.map((report) => {
                          const hasFine = !!report.fine_id;
                          const isPending = !hasFine && report.status !== 'DISMISSED';
                          return (
                            <tr key={report.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                              <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                                DMG#{report.id}
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                                  {report.borrower_name || report.borrower_username || 'Unknown Borrower'}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                                  @{report.borrower_username || 'user'}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                                  {report.component_name || 'Component'}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                                  {report.equipment_tag ? `Asset: ${report.equipment_tag}` : 'Bulk Inventory Pool'}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                {report.loan_id ? (
                                  <div>
                                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>
                                      LOAN#{report.loan_id}
                                    </span>
                                    {report.borrow_request_id && (
                                      <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                                        REQ#{report.borrow_request_id}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span style={{ color: 'var(--text-dim)' }}>N/A</span>
                                )}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', maxWidth: '280px' }}>
                                <div style={{ color: 'var(--dp-color-ink)', fontSize: '0.85rem' }}>
                                  {report.description || 'No notes recorded'}
                                </div>
                                <div style={{ fontSize: '0.725rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                                  Reported: {new Date(report.created_at).toLocaleDateString()}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <span
                                  className={`badge ${
                                    report.status === 'REPORTED'
                                      ? 'badge-danger'
                                      : report.status === 'UNDER_REVIEW'
                                      ? 'badge-faculty'
                                      : report.status === 'CONFIRMED'
                                      ? 'badge-available'
                                      : 'badge-neutral'
                                  }`}
                                >
                                  {report.status_display || report.status}
                                </span>
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                {hasFine ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    <span style={{ fontWeight: 700, color: '#f87171' }}>
                                      ₹{report.fine_amount} Assessed
                                    </span>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--accent-cyan)' }}>
                                      FINE#{report.fine_id} ({report.fine_status})
                                    </span>
                                  </div>
                                ) : isPending ? (
                                  <span className="badge badge-warning" style={{ background: 'rgba(234, 179, 8, 0.15)', color: '#facc15', border: '1px solid rgba(234, 179, 8, 0.3)' }}>
                                    Pending Assessment
                                  </span>
                                ) : (
                                  <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                                    No Fine
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                                {isPending ? (
                                  <button
                                    onClick={() => handleOpenAssessModal(report)}
                                    className="btn btn-primary"
                                    style={{
                                      fontSize: '0.8rem',
                                      padding: '0.4rem 0.85rem',
                                      background: 'linear-gradient(135deg, #ef4444, #f97316)',
                                      boxShadow: '0 2px 8px rgba(239, 68, 68, 0.25)',
                                    }}
                                  >
                                    <Scale size={13} /> Assess Fine
                                  </button>
                                ) : hasFine ? (
                                  <button
                                    onClick={() => {
                                      setFineActiveView('fines');
                                      setFineSearch(`FINE#${report.fine_id}`);
                                    }}
                                    className="btn btn-secondary"
                                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem' }}
                                  >
                                    View Fine
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Resolved</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 5: USERS & ROLES                                     */}
      {/* ======================================================== */}
      {activeTab === 'users' && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', minWidth: '220px' }}>
                <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search user or ID..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  style={{ paddingLeft: '34px', fontSize: '0.85rem' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Filter size={15} color="var(--text-dim)" />
                <select
                  className="form-control"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                >
                  <option value="ALL">All Roles</option>
                  <option value="STUDENT">Student</option>
                  <option value="FACULTY">Faculty</option>
                  <option value="ADMIN">Lab Administrator</option>
                </select>
              </div>
            </div>

            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Total Registered Users: {users.length}
            </div>
          </div>

          {/* Users Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                  <th style={{ padding: '0.75rem 1rem' }}>Username</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Full Name</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Email</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Institutional ID</th>
                  <th style={{ padding: '0.75rem 1rem' }}>System Role</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Account Status</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users
                  .filter((u) => {
                    const matchesRole = userRoleFilter === 'ALL' || u.role === userRoleFilter;
                    const matchesSearch =
                      u.username.toLowerCase().includes(userSearch.toLowerCase()) ||
                      (u.email && u.email.toLowerCase().includes(userSearch.toLowerCase())) ||
                      (u.institutional_id && u.institutional_id.toLowerCase().includes(userSearch.toLowerCase())) ||
                      (u.first_name && u.first_name.toLowerCase().includes(userSearch.toLowerCase())) ||
                      (u.last_name && u.last_name.toLowerCase().includes(userSearch.toLowerCase()));
                    return matchesRole && matchesSearch;
                  })
                  .map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <tr key={u.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                          {u.username}
                          {isSelf && (
                            <span style={{ marginLeft: '6px', fontSize: '0.7rem', color: 'var(--accent-cyan)' }}>
                              (You)
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>
                          {u.first_name || u.last_name ? `${u.first_name} ${u.last_name || ''}` : '—'}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                          {u.email || '—'}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {u.institutional_id || '—'}
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span
                            className={`badge ${
                              u.role === 'ADMIN'
                                ? 'badge-admin'
                                : u.role === 'FACULTY'
                                ? 'badge-faculty'
                                : 'badge-student'
                            }`}
                          >
                            {u.role_display || u.role}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span className={`badge ${u.is_active ? 'badge-available' : 'badge-danger'}`}>
                            {u.is_active ? 'Active' : 'Disabled'}
                          </span>
                        </td>
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                          <button
                            onClick={() => handleOpenUserModal(u)}
                            className="btn btn-secondary"
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                          >
                            <Edit2 size={13} />
                            Change Role / Status
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 6: AUDIT HISTORY VIEW                                */}
      {/* ======================================================== */}
      {activeTab === 'audit' && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Filter size={16} color="var(--text-dim)" />
              <select
                className="form-control"
                value={auditTypeFilter}
                onChange={(e) => setAuditTypeFilter(e.target.value)}
                style={{ width: 'auto', padding: '0.35rem 0.85rem', fontSize: '0.85rem' }}
              >
                <option value="ALL">All Transaction Types</option>
                <option value="RECEIPT">Receipt / Purchase</option>
                <option value="ADJUSTMENT">Stock Adjustment</option>
                <option value="WRITE_OFF">Write-off / Scrap</option>
                <option value="RETURN">Return to Stock</option>
                <option value="DAMAGE">Damage Recorded</option>
                <option value="ISSUE">Issue Movement</option>
              </select>
            </div>

            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Total Log Entries: {auditTransactions.length}
            </div>
          </div>

          {/* Audit Transactions Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-dim)' }}>
                  <th style={{ padding: '0.75rem 1rem' }}>ID</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Timestamp</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Type</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Component / Unit</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Lab</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Quantity Delta</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Reason</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Performed By</th>
                </tr>
              </thead>
              <tbody>
                {auditTransactions
                  .filter((tx) => auditTypeFilter === 'ALL' || tx.transaction_type === auditTypeFilter)
                  .map((tx) => (
                    <tr key={tx.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                        #{tx.id}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {new Date(tx.occurred_at).toLocaleString()}
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <span
                          className="badge"
                          style={{
                            background:
                              tx.transaction_type === 'RECEIPT' || tx.transaction_type === 'RETURN'
                                ? 'rgba(16, 185, 129, 0.15)'
                                : tx.transaction_type === 'WRITE_OFF' || tx.transaction_type === 'DAMAGE'
                                ? 'rgba(239, 68, 68, 0.15)'
                                : 'rgba(99, 102, 241, 0.15)',
                            color:
                              tx.transaction_type === 'RECEIPT' || tx.transaction_type === 'RETURN'
                                ? '#34d399'
                                : tx.transaction_type === 'WRITE_OFF' || tx.transaction_type === 'DAMAGE'
                                ? '#fca5a5'
                                : '#a5b4fc',
                            fontSize: '0.72rem',
                          }}
                        >
                          {tx.transaction_type_display || tx.transaction_type}
                        </span>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                        {tx.component_name}
                        {tx.equipment_asset_tag && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)' }}>
                            Tag: {tx.equipment_asset_tag}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)' }}>{tx.lab_name || '—'}</td>
                      <td
                        style={{
                          padding: '0.75rem 1rem',
                          textAlign: 'center',
                          fontWeight: 700,
                          color: tx.quantity_delta > 0 ? '#34d399' : '#f87171',
                        }}
                      >
                        {tx.quantity_delta > 0 ? `+${tx.quantity_delta}` : tx.quantity_delta}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', maxWidth: '280px' }}>{tx.reason}</td>
                      <td style={{ padding: '0.75rem 1rem', color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                        {tx.performed_by_name}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 1: CREATE / EDIT COMPONENT                         */}
      {/* ======================================================== */}
      {/* ======================================================== */}
      {/* MODAL 1: CREATE / EDIT COMPONENT                         */}
      {/* ======================================================== */}
      {componentModalOpen && (
        <div className="modal-overlay" onClick={() => setComponentModalOpen(false)}>
          <div className="modal-content" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {editingComponent ? 'Edit Component Catalogue' : 'Create New Component'}
              </h2>
              <button onClick={() => setComponentModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveComponent}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Component Name *</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. Raspberry Pi 4 Model B"
                    value={componentForm.name}
                    onChange={(e) => setComponentForm({ ...componentForm, name: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">SKU (Unique Identifier) *</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. SBC-RPI-4B-4GB"
                    value={componentForm.sku}
                    onChange={(e) => setComponentForm({ ...componentForm, sku: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Category</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Microcontrollers, Sensors, Test Equipment"
                    value={componentForm.category}
                    onChange={(e) => setComponentForm({ ...componentForm, category: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Tracking Mode *</label>
                  <select
                    className="form-control"
                    value={componentForm.tracking_mode}
                    onChange={(e) =>
                      setComponentForm({
                        ...componentForm,
                        tracking_mode: e.target.value as 'BULK' | 'INDIVIDUAL',
                      })
                    }
                    disabled={!!editingComponent}
                  >
                    <option value="BULK">Bulk Quantity (Standard parts, dev boards)</option>
                    <option value="INDIVIDUAL">Individually Tracked (Oscilloscopes, expensive equipment)</option>
                  </select>
                  {editingComponent && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '4px', display: 'block' }}>
                      Tracking mode cannot be altered once created to preserve inventory records.
                    </span>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label">Description / Specifications</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    placeholder="Technical description, pinout notes, or lab guidelines..."
                    value={componentForm.description}
                    onChange={(e) => setComponentForm({ ...componentForm, description: e.target.value })}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                  <input
                    type="checkbox"
                    id="isActiveComp"
                    checked={componentForm.is_active}
                    onChange={(e) => setComponentForm({ ...componentForm, is_active: e.target.checked })}
                    style={{ cursor: 'pointer' }}
                  />
                  <label htmlFor="isActiveComp" style={{ fontSize: '0.85rem', color: 'var(--dp-color-ink)', cursor: 'pointer' }}>
                    Component is active in laboratory catalogue
                  </label>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setComponentModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                  {actionLoading ? <Loader2 size={16} className="spin" /> : editingComponent ? 'Save Changes' : 'Create Component'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: ASSIGN STOCK TO LAB                             */}
      {/* ======================================================== */}
      {assignStockModalOpen && (
        <div className="modal-overlay" onClick={() => setAssignStockModalOpen(false)}>
          <div className="modal-content" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Assign Stock to Laboratory</h2>
              <button onClick={() => setAssignStockModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveAssignStock}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Select Laboratory *</label>
                  <select
                    required
                    className="form-control"
                    value={assignStockForm.lab}
                    onChange={(e) => setAssignStockForm({ ...assignStockForm, lab: Number(e.target.value) })}
                  >
                    <option value={0} disabled>
                      Choose a laboratory...
                    </option>
                    {labs.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Select Bulk Component *</label>
                  <select
                    required
                    className="form-control"
                    value={assignStockForm.component}
                    onChange={(e) => setAssignStockForm({ ...assignStockForm, component: Number(e.target.value) })}
                  >
                    <option value={0} disabled>
                      Choose a bulk component...
                    </option>
                    {components
                      .filter((c) => c.tracking_mode === 'BULK')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.sku})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Initial Quantity *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    className="form-control"
                    value={assignStockForm.total_quantity}
                    onChange={(e) => setAssignStockForm({ ...assignStockForm, total_quantity: Number(e.target.value) })}
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '4px', display: 'block' }}>
                    An initial stock receipt audit transaction will automatically be recorded.
                  </span>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setAssignStockModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                  {actionLoading ? <Loader2 size={16} className="spin" /> : 'Assign Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 3: ADJUST STOCK (TRANSACTIONAL DELTA WITH REASON)  */}
      {/* ======================================================== */}
      {/* ======================================================== */}
      {/* MODAL 3: ADJUST STOCK (TRANSACTIONAL DELTA WITH REASON)  */}
      {/* ======================================================== */}
      {adjustStockModalOpen && adjustingStock && (() => {
        const curTotal = adjustingStock.total_quantity;
        const curUnavailable = adjustingStock.unavailable_quantity;
        const curAvailable = adjustingStock.available_quantity;
        const parsed = parseInt(adjustDeltaInput, 10);
        const isNaNVal = isNaN(parsed);
        const effectiveDelta = isNaNVal ? 0 : parsed;
        const projectedTotal = curTotal + effectiveDelta;
        const projectedAvailable = curAvailable + effectiveDelta;
        const isDeltaZero = !isNaNVal && parsed === 0;
        const isNegativeTotal = !isNaNVal && projectedTotal < 0;
        const isBelowUnavailable = !isNaNVal && projectedTotal < curUnavailable;
        const isExcessiveReduction = !isNaNVal && effectiveDelta < 0 && Math.abs(effectiveDelta) > curAvailable;
        const isDeltaInvalid = isNaNVal || isDeltaZero || isNegativeTotal || isBelowUnavailable || isExcessiveReduction;
        const isReasonBlank = !adjustStockForm.reason.trim();

        return (
          <div
            className="modal-overlay"
            onClick={() => !isAdjustSubmitting && setAdjustStockModalOpen(false)}
          >
            <div
              className="modal-content"
              style={{ maxWidth: '540px' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div style={{
                    background: 'rgba(6, 182, 212, 0.15)',
                    border: '1px solid rgba(6, 182, 212, 0.3)',
                    padding: '0.45rem',
                    borderRadius: 'var(--radius-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                    <Sliders size={20} color="var(--accent-cyan)" />
                  </div>
                  <div>
                    <h2 className="modal-title" style={{ fontSize: '1.2rem' }}>
                      Record Stock Adjustment
                    </h2>
                    <div style={{ fontSize: '0.775rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                      Bulk inventory reconciliation & transactional audit
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustStockModalOpen(false)}
                  disabled={isAdjustSubmitting}
                  className="modal-close-btn"
                  title="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Inside Modal Alert Banner */}
              {adjustModalError && (
                <div className="alert alert-danger" style={{ marginBottom: '1.25rem' }}>
                  <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div style={{ flex: 1, fontSize: '0.85rem', lineHeight: '1.4' }}>
                    {adjustModalError}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdjustModalError(null)}
                    style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <form onSubmit={handleSaveAdjustStock}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
                  {/* Stock Information Card */}
                  <div style={{
                    padding: '0.85rem 1rem',
                    background: 'rgba(255, 255, 255, 0.03)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: '0.95rem' }}>
                          {adjustingStock.component_name}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '2px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Building2 size={13} color="var(--accent-cyan)" />
                            {adjustingStock.lab_name}
                          </span>
                          <span>•</span>
                          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>
                            {adjustingStock.component_sku}
                          </span>
                        </div>
                      </div>
                      <span className={`badge ${adjustingStock.component_tracking_mode === 'BULK' ? 'badge-faculty' : 'badge-student'}`}>
                        {adjustingStock.component_tracking_mode}
                      </span>
                    </div>

                    {/* Stock balance counters */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: '0.5rem',
                      marginTop: '0.65rem',
                      paddingTop: '0.65rem',
                      borderTop: '1px solid var(--border-subtle)',
                    }}>
                      <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '0.35rem 0.6rem', borderRadius: '4px', textAlign: 'center' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>Total Units</div>
                        <div style={{ fontWeight: 700, color: 'var(--dp-color-ink)', fontSize: '0.95rem' }}>{curTotal}</div>
                      </div>
                      <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '0.35rem 0.6rem', borderRadius: '4px', textAlign: 'center' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>On Loan / Reserved</div>
                        <div style={{ fontWeight: 700, color: curUnavailable > 0 ? '#fca5a5' : 'var(--text-dim)', fontSize: '0.95rem' }}>
                          {curUnavailable}
                        </div>
                      </div>
                      <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '0.35rem 0.6rem', borderRadius: '4px', textAlign: 'center' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>Available Units</div>
                        <div style={{ fontWeight: 700, color: '#34d399', fontSize: '0.95rem' }}>{curAvailable}</div>
                      </div>
                    </div>
                  </div>

                  {/* Transaction Type */}
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Transaction Type *</label>
                    <select
                      className="form-control"
                      value={adjustStockForm.transaction_type}
                      onChange={(e) => {
                        const newType = e.target.value as 'RECEIPT' | 'ADJUSTMENT' | 'WRITE_OFF';
                        const cur = parseInt(adjustDeltaInput, 10);
                        let updatedDelta = adjustDeltaInput;
                        if (newType === 'RECEIPT' && !isNaN(cur) && cur < 0) {
                          updatedDelta = String(Math.abs(cur));
                        } else if (newType === 'WRITE_OFF' && !isNaN(cur) && cur > 0) {
                          updatedDelta = String(-cur);
                        }
                        setAdjustStockForm({
                          ...adjustStockForm,
                          transaction_type: newType,
                        });
                        setAdjustDeltaInput(updatedDelta);
                        setAdjustModalError(null);
                      }}
                    >
                      <option value="RECEIPT">RECEIPT (+ New shipment / Purchase delivery)</option>
                      <option value="ADJUSTMENT">ADJUSTMENT (Audit count discrepancy balance)</option>
                      <option value="WRITE_OFF">WRITE_OFF (- Defective / Scrapped / Lost write-off)</option>
                    </select>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                      {adjustStockForm.transaction_type === 'RECEIPT' && 'Increases inventory for newly received shipments or deliveries.'}
                      {adjustStockForm.transaction_type === 'ADJUSTMENT' && 'Balances inventory following physical cycle counts or audit discrepancy.'}
                      {adjustStockForm.transaction_type === 'WRITE_OFF' && 'Deducts damaged, obsolete, or decommissioned stock from laboratory totals.'}
                    </span>
                  </div>

                  {/* Quantity Delta */}
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="form-label" style={{ marginBottom: 0 }}>Quantity Delta (+ or -) *</label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                        Non-zero integer
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.4rem' }}>
                      <div style={{ display: 'inline-flex', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)', overflow: 'hidden' }}>
                        <button
                          type="button"
                          disabled={adjustStockForm.transaction_type === 'WRITE_OFF'}
                          onClick={() => {
                            const cur = parseInt(adjustDeltaInput, 10);
                            const mag = isNaN(cur) || cur === 0 ? 5 : Math.abs(cur);
                            setAdjustDeltaInput(String(mag));
                            setAdjustModalError(null);
                          }}
                          className={`btn ${parsed > 0 ? 'btn-primary' : 'btn-ghost'}`}
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', borderRadius: 0 }}
                          title="Set positive delta (add stock)"
                        >
                          + Add
                        </button>
                        <button
                          type="button"
                          disabled={adjustStockForm.transaction_type === 'RECEIPT'}
                          onClick={() => {
                            const cur = parseInt(adjustDeltaInput, 10);
                            const mag = isNaN(cur) || cur === 0 ? 5 : Math.abs(cur);
                            setAdjustDeltaInput(String(-mag));
                            setAdjustModalError(null);
                          }}
                          className={`btn ${parsed < 0 ? 'btn-danger' : 'btn-ghost'}`}
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', borderRadius: 0 }}
                          title="Set negative delta (remove stock)"
                        >
                          - Remove
                        </button>
                      </div>
                      <input
                        type="number"
                        required
                        className="form-control"
                        placeholder="e.g. 5 or -2"
                        value={adjustDeltaInput}
                        onChange={(e) => {
                          setAdjustDeltaInput(e.target.value);
                          setAdjustModalError(null);
                        }}
                        style={{ flex: 1 }}
                      />
                    </div>

                    {/* Projected balance preview */}
                    <div style={{
                      marginTop: '0.5rem',
                      padding: '0.6rem 0.85rem',
                      borderRadius: 'var(--radius-md)',
                      background: isDeltaInvalid ? 'rgba(239, 68, 68, 0.08)' : 'rgba(6, 182, 212, 0.06)',
                      border: `1px solid ${isDeltaInvalid ? 'rgba(239, 68, 68, 0.3)' : 'rgba(6, 182, 212, 0.2)'}`,
                      fontSize: '0.8rem',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Projected Result:</span>
                        <span style={{
                          fontWeight: 700,
                          color: isDeltaInvalid ? '#fca5a5' : '#34d399',
                          fontFamily: 'var(--font-mono)',
                        }}>
                          {parsed > 0 ? `+${parsed}` : parsed} units
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '1.5rem', marginTop: '0.35rem', color: 'var(--text-dim)' }}>
                        <span>New Total: <strong style={{ color: projectedTotal < 0 ? '#fca5a5' : '#fff' }}>{projectedTotal}</strong></span>
                        <span>New Available: <strong style={{ color: projectedAvailable < 0 ? '#fca5a5' : '#34d399' }}>{projectedAvailable}</strong></span>
                      </div>
                      {isDeltaZero && (
                        <div style={{ color: '#fca5a5', marginTop: '0.35rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <AlertTriangle size={13} /> Adjustment delta cannot be zero.
                        </div>
                      )}
                      {isNegativeTotal && (
                        <div style={{ color: '#fca5a5', marginTop: '0.35rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <AlertTriangle size={13} /> Total quantity cannot be negative.
                        </div>
                      )}
                      {isExcessiveReduction && (
                        <div style={{ color: '#fca5a5', marginTop: '0.35rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <AlertTriangle size={13} /> Cannot reduce by {Math.abs(effectiveDelta)}; only {curAvailable} units are available for reduction.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Audit Reason */}
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label className="form-label" style={{ marginBottom: 0 }}>Audit Reason * (Mandatory)</label>
                      <span style={{ fontSize: '0.75rem', color: isReasonBlank ? 'var(--text-dim)' : 'var(--accent-cyan)' }}>
                        {adjustStockForm.reason.trim().length}/500
                      </span>
                    </div>
                    <textarea
                      required
                      rows={3}
                      className="form-control"
                      style={{ marginTop: '0.4rem' }}
                      placeholder="Explain the operational reason for this inventory adjustment (e.g. 'PO-1048 delivery from Newark', 'Annual physical cycle audit count correction', 'Water damage scrap write-off')..."
                      value={adjustStockForm.reason}
                      onChange={(e) => {
                        setAdjustStockForm({ ...adjustStockForm, reason: e.target.value });
                        if (adjustModalError) setAdjustModalError(null);
                      }}
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '4px', display: 'block' }}>
                      An immutable InventoryTransaction log entry with timestamp and administrator signature will be created.
                    </span>
                  </div>
                </div>

                {/* Footer Buttons */}
                <div className="modal-footer" style={{ marginTop: '1.25rem' }}>
                  <button
                    type="button"
                    onClick={() => setAdjustStockModalOpen(false)}
                    className="btn btn-secondary"
                    disabled={isAdjustSubmitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isAdjustSubmitting || isDeltaInvalid || isReasonBlank}
                  >
                    {isAdjustSubmitting ? (
                      <>
                        <Loader2 size={16} className="spin" />
                        <span>Committing Adjustment...</span>
                      </>
                    ) : (
                      <>
                        <Sliders size={16} />
                        <span>Commit Adjustment</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* MODAL 4: EQUIPMENT UNIT (CREATE / EDIT)                 */}
      {/* ======================================================== */}
      {/* ======================================================== */}
      {/* MODAL 4: EQUIPMENT UNIT (CREATE / EDIT)                 */}
      {/* ======================================================== */}
      {equipmentModalOpen && (
        <div className="modal-overlay" onClick={() => setEquipmentModalOpen(false)}>
          <div className="modal-content" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {editingEquipment ? `Edit Unit: ${editingEquipment.asset_tag}` : 'Register Serialized Equipment Unit'}
              </h2>
              <button onClick={() => setEquipmentModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEquipment}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {!editingEquipment ? (
                  <>
                    <div className="form-group">
                      <label className="form-label">Assigned Laboratory *</label>
                      <select
                        required
                        className="form-control"
                        value={equipmentForm.lab}
                        onChange={(e) => setEquipmentForm({ ...equipmentForm, lab: Number(e.target.value) })}
                      >
                        <option value={0} disabled>
                          Choose laboratory...
                        </option>
                        {labs.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label">Select Individual Component *</label>
                      <select
                        required
                        className="form-control"
                        value={equipmentForm.component}
                        onChange={(e) => setEquipmentForm({ ...equipmentForm, component: Number(e.target.value) })}
                      >
                        <option value={0} disabled>
                          Choose individual component...
                        </option>
                        {components
                          .filter((c) => c.tracking_mode === 'INDIVIDUAL')
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.sku})
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label">Asset Tag (Barcode / Label) *</label>
                      <input
                        type="text"
                        required
                        className="form-control"
                        placeholder="e.g. RIGOL-OSC-010"
                        value={equipmentForm.asset_tag}
                        onChange={(e) => setEquipmentForm({ ...equipmentForm, asset_tag: e.target.value })}
                      />
                    </div>
                  </>
                ) : (
                  <div style={{ padding: '0.75rem 1rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '8px' }}>
                    <div style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>{editingEquipment.component_name}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>
                      Tag: {editingEquipment.asset_tag} • Lab: {editingEquipment.lab_name}
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Serial Number</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Manufacturer serial number (optional)"
                    value={equipmentForm.serial_number || ''}
                    onChange={(e) => setEquipmentForm({ ...equipmentForm, serial_number: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Unit Status *</label>
                  <select
                    className="form-control"
                    value={equipmentForm.status}
                    onChange={(e) =>
                      setEquipmentForm({
                        ...equipmentForm,
                        status: e.target.value as 'AVAILABLE' | 'MAINTENANCE' | 'DAMAGED',
                      })
                    }
                  >
                    <option value="AVAILABLE">Available</option>
                    <option value="MAINTENANCE">Maintenance</option>
                    <option value="DAMAGED">Damaged</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Condition Notes</label>
                  <textarea
                    rows={3}
                    className="form-control"
                    placeholder="Physical condition, calibration date, probe attachments..."
                    value={equipmentForm.condition_notes}
                    onChange={(e) => setEquipmentForm({ ...equipmentForm, condition_notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setEquipmentModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                  {actionLoading ? <Loader2 size={16} className="spin" /> : editingEquipment ? 'Save Unit' : 'Register Unit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 5: RETIRE EQUIPMENT UNIT (WITH AUDIT REASON)       */}
      {/* ======================================================== */}
      {retireModalOpen && retiringUnit && (
        <div className="modal-overlay" onClick={() => setRetireModalOpen(false)}>
          <div className="modal-content" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: 'var(--status-danger)' }}>
                Retire Equipment Unit
              </h2>
              <button onClick={() => setRetireModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmRetire}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ padding: '0.75rem 1rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '8px' }}>
                  <div style={{ fontWeight: 700, color: '#fca5a5' }}>
                    Asset Tag: {retiringUnit.asset_tag}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {retiringUnit.component_name} ({retiringUnit.lab_name})
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#fca5a5', marginTop: '6px' }}>
                    Warning: Retiring an equipment unit will permanently take it out of active circulation and write a WRITE_OFF audit record.
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Retirement Reason * (Required)</label>
                  <textarea
                    required
                    rows={3}
                    className="form-control"
                    placeholder="e.g. Mainboard fried beyond repair, end of operational lifecycle..."
                    value={retireReason}
                    onChange={(e) => setRetireReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setRetireModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ background: 'var(--status-danger)', borderColor: 'var(--status-danger)' }}
                  disabled={actionLoading}
                >
                  {actionLoading ? <Loader2 size={16} className="spin" /> : 'Confirm Retirement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 6: USER ROLE & STATUS                             */}
      {/* ======================================================== */}
      {userModalOpen && editingUser && (
        <div className="modal-overlay" onClick={() => setUserModalOpen(false)}>
          <div className="modal-content" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Manage User Role & Access</h2>
              <button onClick={() => setUserModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveUser}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ padding: '0.75rem 1rem', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '8px' }}>
                  <div style={{ fontWeight: 700, color: 'var(--dp-color-ink)' }}>{editingUser.username}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {editingUser.first_name ? `${editingUser.first_name} ${editingUser.last_name || ''}` : 'No display name'} • ID: {editingUser.institutional_id || 'None'}
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Assigned Role *</label>
                  <select
                    className="form-control"
                    value={userRoleForm}
                    onChange={(e) => setUserRoleForm(e.target.value as UserRole)}
                    disabled={currentUser?.id === editingUser.id}
                  >
                    <option value="STUDENT">Student (Catalogue browsing, request submission)</option>
                    <option value="FACULTY">Faculty (Teaching practicals, lab request approvals)</option>
                    <option value="ADMIN">Lab Administrator (Full system privileges)</option>
                  </select>
                  {currentUser?.id === editingUser.id && (
                    <span style={{ fontSize: '0.75rem', color: '#fca5a5', marginTop: '4px', display: 'block' }}>
                      You cannot demote your own administrative role.
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <input
                    type="checkbox"
                    id="isActiveUser"
                    checked={userStatusForm}
                    onChange={(e) => setUserStatusForm(e.target.checked)}
                    disabled={currentUser?.id === editingUser.id}
                    style={{ cursor: 'pointer' }}
                  />
                  <label htmlFor="isActiveUser" style={{ fontSize: '0.85rem', color: 'var(--dp-color-ink)', cursor: 'pointer' }}>
                    User account is active (uncheck to suspend login)
                  </label>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                  {actionLoading ? <Loader2 size={16} className="spin" /> : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 8: LABORATORY FACILITY MODAL                       */}
      {/* ======================================================== */}
      {labModalOpen && (
        <div className="modal-overlay" onClick={() => setLabModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Building2 size={18} color="var(--accent-cyan)" />
                {editingLab ? 'Edit Laboratory Facility' : 'Register New Laboratory'}
              </h2>
              <button onClick={() => setLabModalOpen(false)} className="modal-close-btn" aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveLab}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Laboratory Name *</label>
                  <input
                    type="text"
                    required
                    className="form-control"
                    placeholder="e.g. Microelectronics & VLSI Lab"
                    value={labForm.name}
                    onChange={(e) => setLabForm({ ...labForm, name: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Physical Location</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Science Block B, Room 302"
                    value={labForm.location}
                    onChange={(e) => setLabForm({ ...labForm, location: e.target.value })}
                  />
                </div>

                <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginTop: '0.25rem' }}>
                  <input
                    type="checkbox"
                    id="labIsActive"
                    checked={labForm.is_active}
                    onChange={(e) => setLabForm({ ...labForm, is_active: e.target.checked })}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--accent-cyan)' }}
                  />
                  <label htmlFor="labIsActive" style={{ fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                    Facility is active and operational
                  </label>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setLabModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                  {actionLoading ? <Loader2 size={16} className="spin" /> : editingLab ? 'Update Facility' : 'Register Facility'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 7: LOAN RETURN MODAL (REUSED COMPONENT)            */}
      {/* ======================================================== */}
      {returnModalOpen && returningLoan && (
        <LoanReturnModal
          loan={returningLoan}
          onClose={() => setReturnModalOpen(false)}
          onSuccess={async () => {
            setReturnModalOpen(false);
            setSuccessMsg('Loan return processed successfully.');
            await fetchData();
          }}
        />
      )}

      {/* ======================================================== */}
      {/* MODAL 9: REQUEST DECISION MODAL (APPROVE / REJECT)       */}
      {/* ======================================================== */}
      {decisionModalOpen && decisionReq && (
        <div className="modal-overlay" onClick={() => !isDecisionSubmitting && setDecisionModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {decisionType === 'approve' ? (
                  <>
                    <ThumbsUp size={18} color="var(--status-available)" />
                    Approve Borrowing Request REQ#{decisionReq.id}
                  </>
                ) : (
                  <>
                    <ThumbsDown size={18} color="var(--status-danger)" />
                    Reject Borrowing Request REQ#{decisionReq.id}
                  </>
                )}
              </h2>
              <button
                onClick={() => !isDecisionSubmitting && setDecisionModalOpen(false)}
                className="modal-close-btn"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleDecisionSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {decisionError && (
                  <div className="alert alert-danger">
                    <AlertCircle size={16} />
                    <span>{decisionError}</span>
                  </div>
                )}

                {/* Summary Info */}
                <div style={{ background: 'var(--bg-surface-elevated)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.85rem' }}>
                  <div>
                    <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>REQUESTER</span>
                    <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>{decisionReq.requester_name || decisionReq.requester_username}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>LABORATORY</span>
                    <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>{decisionReq.lab_name}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>PURPOSE</span>
                    <div style={{ color: 'var(--text-muted)' }}>{decisionReq.purpose_display || decisionReq.purpose}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>SUBMISSION DATE</span>
                    <div style={{ color: 'var(--text-muted)' }}>{new Date(decisionReq.submitted_at).toLocaleDateString()}</div>
                  </div>
                </div>

                {/* Items to be Approved / Rejected */}
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                    Requested Line Items:
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {(decisionReq.items || []).map((it) => (
                      <div
                        key={it.id}
                        style={{
                          background: 'rgba(255, 255, 255, 0.03)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '0.6rem 0.85rem',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '0.85rem',
                        }}
                      >
                        <div>
                          <strong style={{ color: 'var(--dp-color-ink)' }}>{it.component_name}</strong>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                            SKU: {it.component_sku} • {it.component_tracking_mode}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span className="badge badge-loan">{it.requested_quantity} unit(s)</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Review Note / Rejection Reason Input */}
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    {decisionType === 'approve' ? 'Administrative Review Note (Optional)' : 'Rejection Reason (Required) *'}
                  </label>
                  <textarea
                    rows={3}
                    className="form-control"
                    placeholder={
                      decisionType === 'approve'
                        ? 'e.g. Approved by Administrator for laboratory coursework.'
                        : 'e.g. Component is unavailable or reserved for scheduled academic examinations.'
                    }
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    required={decisionType === 'reject'}
                    style={{ resize: 'vertical', fontSize: '0.85rem' }}
                  />
                  {decisionType === 'approve' ? (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.35rem' }}>
                      Approving will check live stock availability and create transactional inventory reservations.
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: '0.35rem' }}>
                      Rejection will cancel all reservations and record the decision note for audit history.
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  onClick={() => setDecisionModalOpen(false)}
                  className="btn btn-secondary"
                  disabled={isDecisionSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={decisionType === 'approve' ? 'btn btn-primary' : 'btn btn-danger'}
                  disabled={isDecisionSubmitting || (decisionType === 'reject' && !decisionNote.trim())}
                  style={decisionType === 'approve' ? { background: 'linear-gradient(135deg, #059669, #10b981)' } : undefined}
                >
                  {isDecisionSubmitting ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      {decisionType === 'approve' ? 'Approving...' : 'Rejecting...'}
                    </>
                  ) : decisionType === 'approve' ? (
                    <>
                      <ThumbsUp size={16} />
                      Commit Approval
                    </>
                  ) : (
                    <>
                      <ThumbsDown size={16} />
                      Confirm Rejection
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 10: REQUEST DETAILS MODAL                          */}
      {/* ======================================================== */}
      {detailsModalOpen && detailsReq && (
        <div className="modal-overlay" onClick={() => setDetailsModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '640px' }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileText size={18} color="var(--accent-cyan)" />
                Borrowing Request REQ#{detailsReq.id} Details
              </h2>
              <button
                onClick={() => setDetailsModalOpen(false)}
                className="modal-close-btn"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {detailsLoading && (
                <div style={{ textAlign: 'center', padding: '0.5rem' }}>
                  <Loader2 size={20} className="spin" color="var(--accent-cyan)" />
                </div>
              )}

              {/* Status and Timestamp Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)' }}>Status:</span>
                  <span
                    className={`badge ${
                      detailsReq.status === 'APPROVED'
                        ? 'badge-available'
                        : detailsReq.status === 'REJECTED'
                        ? 'badge-danger'
                        : detailsReq.status === 'CANCELLED'
                        ? 'badge-ghost'
                        : 'badge-reserved'
                    }`}
                  >
                    {detailsReq.status_display || detailsReq.status}
                  </span>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Submitted: {new Date(detailsReq.submitted_at).toLocaleString()}
                </div>
              </div>

              {/* Overview Details Grid */}
              <div style={{ background: 'var(--bg-surface-elevated)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', fontSize: '0.85rem' }}>
                <div>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 600 }}>Requester</span>
                  <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                    {detailsReq.requester_name || detailsReq.requester_username}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--accent-cyan)' }}>
                    @{detailsReq.requester_username}
                  </div>
                </div>

                <div>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 600 }}>Laboratory Facility</span>
                  <div style={{ fontWeight: 600, color: 'var(--dp-color-ink)' }}>{detailsReq.lab_name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Lab ID: #{detailsReq.lab}</div>
                </div>

                <div>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 600 }}>Purpose</span>
                  <div style={{ color: 'var(--dp-color-ink)', fontWeight: 500 }}>{detailsReq.purpose_display || detailsReq.purpose}</div>
                </div>

                <div>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', textTransform: 'uppercase', fontWeight: 600 }}>Needed By</span>
                  <div style={{ color: 'var(--text-muted)' }}>
                    {detailsReq.needed_by ? new Date(detailsReq.needed_by).toLocaleDateString() : 'Immediate / Not Specified'}
                  </div>
                </div>
              </div>

              {/* Purpose Description */}
              {detailsReq.purpose_description && (
                <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '0.85rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.25rem' }}>
                    Purpose Description
                  </div>
                  <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', margin: 0, fontStyle: 'italic' }}>
                    "{detailsReq.purpose_description}"
                  </p>
                </div>
              )}

              {/* Line Items Table */}
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                  Requested Component Line Items:
                </div>
                <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.825rem' }}>
                    <thead>
                      <tr style={{ background: 'rgba(255, 255, 255, 0.04)', textAlign: 'left', color: 'var(--text-dim)', borderBottom: '1px solid var(--border-subtle)' }}>
                        <th style={{ padding: '0.6rem 0.85rem' }}>Component</th>
                        <th style={{ padding: '0.6rem 0.85rem' }}>Tracking</th>
                        <th style={{ padding: '0.6rem 0.85rem', textAlign: 'center' }}>Requested</th>
                        <th style={{ padding: '0.6rem 0.85rem', textAlign: 'center' }}>Approved</th>
                        <th style={{ padding: '0.6rem 0.85rem' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detailsReq.items || []).map((it) => (
                        <tr key={it.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '0.6rem 0.85rem' }}>
                            <strong style={{ color: 'var(--dp-color-ink)' }}>{it.component_name}</strong>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                              {it.component_sku}
                            </div>
                          </td>
                          <td style={{ padding: '0.6rem 0.85rem' }}>
                            <span className="badge badge-ghost" style={{ fontSize: '0.7rem' }}>
                              {it.component_tracking_mode}
                            </span>
                          </td>
                          <td style={{ padding: '0.6rem 0.85rem', textAlign: 'center', fontWeight: 600, color: 'var(--dp-color-ink)' }}>
                            {it.requested_quantity}
                          </td>
                          <td style={{ padding: '0.6rem 0.85rem', textAlign: 'center', fontWeight: 600, color: it.approved_quantity > 0 ? 'var(--status-available)' : 'var(--text-dim)' }}>
                            {it.approved_quantity}
                          </td>
                          <td style={{ padding: '0.6rem 0.85rem' }}>
                            <span
                              className={`badge ${
                                it.status === 'APPROVED'
                                  ? 'badge-available'
                                  : it.status === 'REJECTED'
                                  ? 'badge-danger'
                                  : 'badge-reserved'
                              }`}
                              style={{ fontSize: '0.7rem' }}
                            >
                              {it.status_display || it.status}
                            </span>
                            {it.decision_note && (
                              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                {it.decision_note}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Review Audit Info (if reviewed) */}
              {detailsReq.reviewed_at && (
                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.85rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', fontSize: '0.825rem' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.25rem' }}>
                    Staff Assessment Audit Record
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    Reviewed by <strong style={{ color: 'var(--dp-color-ink)' }}>{detailsReq.reviewed_by_name || 'Administrator'}</strong> on {new Date(detailsReq.reviewed_at).toLocaleString()}
                  </div>
                  {detailsReq.review_note && (
                    <div style={{ marginTop: '0.35rem', color: 'var(--dp-color-ink)' }}>
                      Review Note: <em>"{detailsReq.review_note}"</em>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                {(detailsReq.status === 'SUBMITTED' || detailsReq.status === 'UNDER_REVIEW') && (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => handleOpenDecision(detailsReq, 'approve')}
                      className="btn btn-primary"
                      style={{ background: 'linear-gradient(135deg, #059669, #10b981)', fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                    >
                      <ThumbsUp size={15} /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenDecision(detailsReq, 'reject')}
                      className="btn btn-danger"
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                    >
                      <ThumbsDown size={15} /> Reject
                    </button>
                  </div>
                )}
                {(detailsReq.status === 'APPROVED' || detailsReq.status === 'PARTIALLY_APPROVED') && (
                  <button
                    type="button"
                    onClick={() => {
                      setIssuingReq(detailsReq);
                    }}
                    className="btn btn-primary"
                    style={{ background: 'linear-gradient(135deg, #059669, #10b981)', fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                  >
                    <PackageCheck size={15} /> Issue Loan
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailsModalOpen(false)}
                className="btn btn-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 11: ISSUE LOAN MODAL                               */}
      {/* ======================================================== */}
      {issuingReq && (
        <IssueLoanModal
          borrowRequest={issuingReq}
          onClose={() => setIssuingReq(null)}
          onSuccess={async (loan) => {
            setIssuingReq(null);
            setDetailsModalOpen(false);
            setSuccessMsg(`Loan LOAN#${loan.id} issued successfully to ${loan.requester_name || 'borrower'}. Inventory reservations converted to active loan.`);
            await fetchData();
            setLoansSubTab('loans');
          }}
        />
      )}

      {/* ======================================================== */}
      {/* MODAL 12: FINE DETAILS MODAL                             */}
      {/* ======================================================== */}
      {selectedFineForDetail && (
        <div className="modal-backdrop">
          <div className="modal-content glass-panel" style={{ maxWidth: '620px', width: '95%' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Receipt size={18} color="var(--accent-cyan)" />
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--dp-color-ink)' }}>
                  Fine Record Details - FINE#{selectedFineForDetail.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFineForDetail(null)}
                className="btn btn-ghost"
                style={{ padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600 }}>Borrower Account</div>
                  <div style={{ fontWeight: 700, color: 'var(--dp-color-ink)', marginTop: '2px' }}>
                    {selectedFineForDetail.recipient_name || selectedFineForDetail.recipient_username}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Username: @{selectedFineForDetail.recipient_username}
                  </div>
                </div>

                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600 }}>Fine Status</div>
                  <div style={{ marginTop: '4px' }}>
                    <span
                      className={`badge ${
                        selectedFineForDetail.status === 'PAID'
                          ? 'badge-available'
                          : selectedFineForDetail.status === 'WAIVED'
                          ? 'badge-neutral'
                          : selectedFineForDetail.status === 'DISPUTED'
                          ? 'badge-faculty'
                          : 'badge-danger'
                      }`}
                    >
                      {selectedFineForDetail.status_display}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Type: {selectedFineForDetail.fine_type_display}
                  </div>
                </div>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600 }}>Hardware Component & Loan</div>
                    <div style={{ fontWeight: 700, color: 'var(--dp-color-ink)', marginTop: '2px' }}>{selectedFineForDetail.component_name}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      Loan Item #{selectedFineForDetail.loan_item} | Loan #{selectedFineForDetail.loan_id ?? '—'} | Req #{selectedFineForDetail.borrow_request_id ?? '—'}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600 }}>Assessed Amount</div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: selectedFineForDetail.status === 'PAID' ? 'var(--status-available)' : '#f87171' }}>
                      ₹{selectedFineForDetail.amount}
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 600, marginBottom: '0.25rem' }}>Fine Assessment Reason</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--dp-color-ink)' }}>{selectedFineForDetail.reason}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                <div>Assessed on: <strong style={{ color: 'var(--dp-color-ink)' }}>{new Date(selectedFineForDetail.assessed_at).toLocaleString()}</strong></div>
                <div>Assessed by: <strong style={{ color: 'var(--dp-color-ink)' }}>{selectedFineForDetail.assessed_by_name || 'System / Staff'}</strong></div>
                {selectedFineForDetail.resolved_at && (
                  <div style={{ gridColumn: 'span 2' }}>
                    Resolved on: <strong style={{ color: 'var(--dp-color-ink)' }}>{new Date(selectedFineForDetail.resolved_at).toLocaleString()}</strong>
                  </div>
                )}
                <div style={{ gridColumn: 'span 2', fontSize: '0.72rem', color: 'var(--text-dim)', wordBreak: 'break-all' }}>
                  Idempotency Key: {selectedFineForDetail.idempotency_key}
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {selectedFineForDetail.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() => {
                      const fine = selectedFineForDetail;
                      setSelectedFineForDetail(null);
                      handlePayFine(fine);
                    }}
                    className="btn btn-secondary"
                    style={{ color: 'var(--status-available)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
                  >
                    <CreditCard size={15} /> Mark as Paid
                  </button>
                )}
                {(selectedFineForDetail.status === 'OPEN' || selectedFineForDetail.status === 'DISPUTED') && (
                  <button
                    type="button"
                    onClick={() => {
                      const fine = selectedFineForDetail;
                      setSelectedFineForDetail(null);
                      handleWaiveFine(fine);
                    }}
                    className="btn btn-secondary"
                    style={{ color: 'var(--text-dim)', borderColor: 'var(--border-subtle)' }}
                  >
                    <RotateCcw size={15} /> Waive Fine
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedFineForDetail(null)}
                className="btn btn-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 13: ADJUDICATE DISPUTE MODAL                       */}
      {/* ======================================================== */}
      {selectedDisputeForResolve && (
        <div className="modal-backdrop">
          <div className="modal-content glass-panel" style={{ maxWidth: '580px', width: '95%' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Scale size={18} color="var(--accent-indigo)" />
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--dp-color-ink)' }}>
                  Adjudicate Fine Dispute - DISPUTE#{selectedDisputeForResolve.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDisputeForResolve(null)}
                className="btn btn-ghost"
                style={{ padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleResolveDisputeSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Student's claim summary */}
                <div style={{ background: 'rgba(0, 0, 0, 0.3)', padding: '0.85rem', borderRadius: '6px', borderLeft: '3px solid var(--accent-indigo)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-dim)', marginBottom: '0.35rem' }}>
                    <span>Dispute by: <strong style={{ color: 'var(--dp-color-ink)' }}>{selectedDisputeForResolve.raised_by_name || selectedDisputeForResolve.raised_by_username}</strong></span>
                    <span>Target: FINE#{selectedDisputeForResolve.fine}</span>
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--dp-color-ink)' }}>
                    "{selectedDisputeForResolve.description}"
                  </div>
                </div>

                {/* Decision selector */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: '0.5rem' }}>
                    Adjudication Decision
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={() => setResolveDisputeStatus('UPHELD')}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '6px',
                        border: `1px solid ${resolveDisputeStatus === 'UPHELD' ? '#10b981' : 'var(--border-subtle)'}`,
                        background: resolveDisputeStatus === 'UPHELD' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                        textAlign: 'left',
                        cursor: 'pointer',
                        color: resolveDisputeStatus === 'UPHELD' ? '#6ee7b7' : 'var(--text-muted)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <ThumbsUp size={15} /> Uphold Dispute
                      </div>
                      <div style={{ fontSize: '0.725rem', marginTop: '0.25rem' }}>
                        Absolve student. Fine is automatically WAIVED.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setResolveDisputeStatus('REJECTED')}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '6px',
                        border: `1px solid ${resolveDisputeStatus === 'REJECTED' ? '#ef4444' : 'var(--border-subtle)'}`,
                        background: resolveDisputeStatus === 'REJECTED' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                        textAlign: 'left',
                        cursor: 'pointer',
                        color: resolveDisputeStatus === 'REJECTED' ? '#fca5a5' : 'var(--text-muted)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <ThumbsDown size={15} /> Reject Dispute
                      </div>
                      <div style={{ fontSize: '0.725rem', marginTop: '0.25rem' }}>
                        Enforce penalty. Fine returns to OPEN.
                      </div>
                    </button>
                  </div>
                </div>

                {/* Resolution note */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: '0.35rem' }}>
                    Adjudication Finding & Notes <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <textarea
                    rows={3}
                    className="form-control"
                    placeholder="Provide justification for upholding or rejecting the student's dispute..."
                    value={resolveDisputeNote}
                    onChange={(e) => setResolveDisputeNote(e.target.value)}
                    required
                    style={{ fontSize: '0.85rem' }}
                  />
                  <div style={{ fontSize: '0.725rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
                    This finding will be recorded to the permanent audit record and made visible to the student.
                  </div>
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setSelectedDisputeForResolve(null)}
                  className="btn btn-secondary"
                  disabled={isResolvingDispute}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResolvingDispute}
                  className={`btn ${resolveDisputeStatus === 'UPHELD' ? 'btn-primary' : 'btn-danger'}`}
                  style={{
                    background: resolveDisputeStatus === 'UPHELD' ? 'linear-gradient(135deg, #059669, #10b981)' : undefined,
                  }}
                >
                  {isResolvingDispute && <Loader2 size={15} className="spin" />}
                  {resolveDisputeStatus === 'UPHELD' ? 'Confirm: Uphold & Waive Fine' : 'Confirm: Reject & Enforce Fine'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 14: ASSESS DAMAGE FINE                             */}
      {/* ======================================================== */}
      {selectedDamageReportForAssess && (
        <div key={`assess-modal-${selectedDamageReportForAssess.id}`} className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '580px', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', padding: '8px', borderRadius: '8px', display: 'flex' }}>
                  <Scale size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--dp-color-ink)' }}>Assess Damage Fine</h3>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                    DMG#{selectedDamageReportForAssess.id} • {selectedDamageReportForAssess.component_name}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={handleCloseAssessModal}
                disabled={isSubmittingAssess}
              >
                <X size={18} />
              </button>
            </div>

            <form key={`assess-form-${selectedDamageReportForAssess.id}`} onSubmit={handleSubmitAssessFine}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                {assessError && (
                  <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', padding: '0.75rem 1rem', borderRadius: '6px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <AlertTriangle size={16} />
                    <span>{assessError}</span>
                  </div>
                )}

                {/* Damage & Borrower incident review summary */}
                <div style={{ background: 'rgba(255, 255, 255, 0.03)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', fontSize: '0.825rem' }}>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Borrower</span>
                    <strong style={{ color: 'var(--dp-color-ink)' }}>{selectedDamageReportForAssess.borrower_name || selectedDamageReportForAssess.borrower_username}</strong>
                    <div style={{ fontSize: '0.725rem', color: 'var(--accent-cyan)' }}>@{selectedDamageReportForAssess.borrower_username}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Component / Unit</span>
                    <strong style={{ color: 'var(--dp-color-ink)' }}>{selectedDamageReportForAssess.component_name}</strong>
                    <div style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                      {selectedDamageReportForAssess.equipment_tag ? `Asset: ${selectedDamageReportForAssess.equipment_tag}` : 'Bulk Inventory'}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Loan / Request Ref</span>
                    <strong style={{ color: 'var(--accent-cyan)' }}>LOAN#{selectedDamageReportForAssess.loan_id}</strong>
                    {selectedDamageReportForAssess.borrow_request_id && (
                      <span style={{ color: 'var(--text-dim)', marginLeft: '6px' }}>(REQ#{selectedDamageReportForAssess.borrow_request_id})</span>
                    )}
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Report Date</span>
                    <strong style={{ color: 'var(--dp-color-ink)' }}>{new Date(selectedDamageReportForAssess.created_at).toLocaleString()}</strong>
                  </div>
                  <div style={{ gridColumn: 'span 2', marginTop: '0.25rem', borderTop: '1px solid rgba(255, 255, 255, 0.05)', paddingTop: '0.5rem' }}>
                    <span style={{ color: 'var(--text-dim)', display: 'block', fontSize: '0.75rem' }}>Recorded Damage Notes:</span>
                    <div style={{ color: '#fca5a5', fontStyle: 'italic', marginTop: '2px' }}>
                      "{selectedDamageReportForAssess.description || 'Hardware marked damaged upon return.'}"
                    </div>
                  </div>
                </div>

                {/* Fine Amount Input */}
                <div>
                  <label htmlFor="assess-fine-amount" style={{ display: 'block', fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: '0.35rem' }}>
                    Damage Fine Amount (₹) <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', fontWeight: 700, color: 'var(--text-dim)' }}>₹</span>
                    <input
                      id="assess-fine-amount"
                      name="amount"
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-control"
                      placeholder="0.00"
                      value={assessAmount}
                      onChange={(e) => {
                        setAssessAmount(e.target.value);
                        if (assessError) setAssessError(null);
                      }}
                      required
                      style={{ paddingLeft: '28px', fontSize: '0.95rem', fontWeight: 700 }}
                    />
                  </div>
                  <div style={{ fontSize: '0.725rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
                    Amount must be non-negative. Zero indicates damage verified without monetary penalty.
                  </div>
                </div>

                {/* Reason / Justification */}
                <div>
                  <label htmlFor="assess-fine-reason" style={{ display: 'block', fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: '0.35rem' }}>
                    Assessment Justification & Findings <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <textarea
                    id="assess-fine-reason"
                    name="reason"
                    rows={3}
                    className="form-control"
                    placeholder="Enter detailed reason for the penalty (e.g. PCB burn trace observed, bent pins on bench inspection, replacement cost share)..."
                    value={assessReason}
                    onChange={(e) => {
                      setAssessReason(e.target.value);
                      if (assessError) setAssessError(null);
                    }}
                    required
                    style={{ fontSize: '0.85rem' }}
                  />
                  <div style={{ fontSize: '0.725rem', color: 'var(--text-dim)', marginTop: '0.25rem' }}>
                    This reason is recorded in the permanent audit trail and made visible to the student on their portal.
                  </div>
                </div>

                {/* Confirmation Checkbox */}
                <div
                  style={{
                    background: 'rgba(239, 68, 68, 0.06)',
                    border: '1px solid rgba(239, 68, 68, 0.2)',
                    padding: '0.75rem 1rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.65rem',
                  }}
                >
                  <input
                    id="assess-confirm-checkbox"
                    name="confirmAssessment"
                    type="checkbox"
                    checked={assessConfirmed}
                    onChange={(e) => {
                      setAssessConfirmed(e.target.checked);
                      if (assessError) setAssessError(null);
                    }}
                    style={{ marginTop: '3px', cursor: 'pointer' }}
                  />
                  <label
                    htmlFor="assess-confirm-checkbox"
                    style={{ cursor: 'pointer', fontSize: '0.825rem', color: 'var(--dp-color-ink)', margin: 0, userSelect: 'none', flex: 1 }}
                  >
                    I confirm that I have reviewed this damage report and authorize this fine assessment against student{' '}
                    <strong>{selectedDamageReportForAssess.borrower_name || selectedDamageReportForAssess.borrower_username}</strong>.
                  </label>
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={handleCloseAssessModal}
                  className="btn btn-secondary"
                  disabled={isSubmittingAssess}
                >
                  Cancel
                </button>
                <button
                  id="assess-fine-submit-btn"
                  type="submit"
                  disabled={!canSubmitAssessment}
                  className="btn btn-danger"
                  style={{
                    background: canSubmitAssessment
                      ? 'linear-gradient(135deg, #ef4444, #dc2626)'
                      : undefined,
                    boxShadow: canSubmitAssessment
                      ? '0 2px 10px rgba(239, 68, 68, 0.3)'
                      : undefined,
                  }}
                >
                  {isSubmittingAssess && <Loader2 size={15} className="spin" />}
                  Confirm Damage Fine Assessment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export type UserRole = 'STUDENT' | 'FACULTY' | 'ADMIN';

export interface User {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: UserRole;
  role_display: string;
  institutional_id: string | null;
  is_active: boolean;
  date_joined: string;
}

export interface AuthTokens {
  access: string;
  refresh: string;
  user: User;
}

export interface Lab {
  id: number;
  name: string;
  location: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ComponentItem {
  id: number;
  name: string;
  sku: string;
  description: string;
  category: string;
  tracking_mode: 'BULK' | 'INDIVIDUAL';
  tracking_mode_display: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface LabStock {
  id: number;
  lab: number;
  lab_name: string;
  component: number;
  component_name: string;
  component_sku: string;
  component_tracking_mode: 'BULK' | 'INDIVIDUAL';
  total_quantity: number;
  unavailable_quantity: number;
  available_quantity: number;
  created_at: string;
  updated_at: string;
}

export interface EquipmentUnit {
  id: number;
  component: number;
  component_name: string;
  lab: number;
  lab_name: string;
  asset_tag: string;
  serial_number: string | null;
  status: 'AVAILABLE' | 'RESERVED' | 'ON_LOAN' | 'MAINTENANCE' | 'DAMAGED' | 'RETIRED';
  status_display: string;
  condition_notes: string;
  created_at: string;
  updated_at: string;
}

export interface RequestItem {
  id: number;
  component: number;
  component_name: string;
  component_sku: string;
  component_tracking_mode: 'BULK' | 'INDIVIDUAL';
  requested_quantity: number;
  approved_quantity: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  status_display: string;
  decision_note: string;
  created_at?: string;
  updated_at?: string;
}

export interface BorrowRequest {
  id: number;
  requester: number;
  requester_username: string;
  requester_name: string;
  requester_role?: string;
  lab: number;
  lab_name: string;
  purpose: 'LAB_PRACTICAL' | 'RESEARCH' | 'COURSEWORK' | 'TEACHING' | 'OTHER';
  purpose_display: string;
  purpose_description?: string;
  needed_by: string | null;
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'PARTIALLY_APPROVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'FULFILLED';
  status_display: string;
  submitted_at: string;
  reviewed_by?: number | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_note?: string;
  total_items_count?: number;
  items?: RequestItem[];
  loan_id?: number | null;
}

export interface BorrowRequestCreatePayload {
  lab: number;
  purpose: string;
  purpose_description?: string;
  needed_by?: string | null;
  lab_session?: number | null;
  items: Array<{
    component: number;
    requested_quantity: number;
  }>;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type LoanStatus = 'OPEN' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'CANCELLED';

export interface LoanEquipment {
  id: number;
  equipment_unit: number;
  asset_tag: string;
  serial_number: string | null;
  assigned_at: string;
  returned_at: string | null;
  condition_on_issue: string;
  condition_on_return: string;
}

export interface LoanItem {
  id: number;
  request_item: number;
  component_name: string;
  component_sku: string;
  quantity_issued: number;
  quantity_returned: number;
  quantity_damaged: number;
  quantity_lost: number;
  due_at: string;
  renewal_count: number;
  return_status: 'NOT_RETURNED' | 'PARTIALLY_RETURNED' | 'RETURNED';
  return_status_display: string;
  equipment_assignments: LoanEquipment[];
}

export interface Loan {
  id: number;
  borrow_request_id: number;
  requester_name: string;
  issued_by: number;
  issued_by_name: string;
  issued_at: string;
  status: LoanStatus;
  status_display: string;
  issue_note: string;
  items: LoanItem[];
  created_at: string;
}

export interface LoanReturnItemPayload {
  loan_item_id: number;
  quantity_returned: number;
  quantity_damaged: number;
  quantity_lost: number;
  returned_unit_ids?: number[];
  damaged_unit_ids?: number[];
  lost_unit_ids?: number[];
  return_note?: string;
}

export interface LoanReturnPayload {
  items?: LoanReturnItemPayload[];
  loan_item_id?: number;
  quantity_returned?: number;
  quantity_damaged?: number;
  quantity_lost?: number;
  returned_unit_ids?: number[];
  damaged_unit_ids?: number[];
  lost_unit_ids?: number[];
  return_note?: string;
}

export type FineType = 'OVERDUE' | 'DAMAGE' | 'LOSS';
export type FineStatus = 'OPEN' | 'DISPUTED' | 'WAIVED' | 'PAID';

export interface Fine {
  id: number;
  loan_item: number;
  loan_id?: number | null;
  borrow_request_id?: number | null;
  damage_report_id?: number | null;
  component_name: string;
  fine_type: FineType;
  fine_type_display: string;
  amount: string;
  status: FineStatus;
  status_display: string;
  reason: string;
  assessed_by: number;
  assessed_by_name: string;
  recipient_id: number;
  recipient_username: string;
  recipient_name: string;
  billing_period_start: string | null;
  billing_period_end: string | null;
  idempotency_key: string;
  assessed_at: string;
  resolved_at: string | null;
}

export type DamageReportStatus = 'REPORTED' | 'UNDER_REVIEW' | 'CONFIRMED' | 'DISMISSED';

export interface DamageReport {
  id: number;
  loan_item: number | null;
  equipment_unit: number | null;
  equipment_tag: string | null;
  component_name: string;
  borrower_id?: number | null;
  borrower_username?: string | null;
  borrower_name?: string | null;
  loan_id?: number | null;
  borrow_request_id?: number | null;
  reported_by: number;
  reported_by_name: string;
  reported_by_username: string;
  description: string;
  status: DamageReportStatus;
  status_display: string;
  resolution_note: string;
  resolved_by: number | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  fine_id?: number | null;
  fine_amount?: string | null;
  fine_status?: FineStatus | null;
  created_at: string;
}

export interface DamageFineAssessPayload {
  amount: number | string;
  reason: string;
}

export type DisputeStatus = 'OPEN' | 'UNDER_REVIEW' | 'UPHELD' | 'REJECTED' | 'WITHDRAWN';

export interface Dispute {
  id: number;
  fine: number;
  fine_details?: Fine;
  raised_by: number;
  raised_by_username: string;
  raised_by_name: string;
  description: string;
  status: DisputeStatus;
  status_display: string;
  resolved_by: number | null;
  resolved_by_name: string | null;
  resolution_note: string;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type TransactionType =
  | 'RECEIPT'
  | 'ADJUSTMENT'
  | 'WRITE_OFF'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'RETURN'
  | 'DAMAGE'
  | 'ISSUE';

export interface InventoryTransaction {
  id: number;
  lab_stock: number | null;
  lab_name: string | null;
  equipment_unit: number | null;
  equipment_asset_tag: string | null;
  component_name: string;
  transaction_type: TransactionType;
  transaction_type_display: string;
  quantity_delta: number;
  reason: string;
  performed_by: number | null;
  performed_by_name: string;
  related_loan_item: number | null;
  occurred_at: string;
}

export interface StockAdjustmentPayload {
  quantity_delta: number;
  transaction_type: 'RECEIPT' | 'ADJUSTMENT' | 'WRITE_OFF';
  reason: string;
}

export interface ComponentCreatePayload {
  name: string;
  sku: string;
  description?: string;
  category?: string;
  tracking_mode: 'BULK' | 'INDIVIDUAL';
  is_active?: boolean;
}

export interface LabStockCreatePayload {
  lab: number;
  component: number;
  total_quantity: number;
}

export interface EquipmentUnitCreatePayload {
  lab: number;
  component: number;
  asset_tag: string;
  serial_number?: string | null;
  status?: 'AVAILABLE' | 'MAINTENANCE' | 'DAMAGED';
  condition_notes?: string;
}

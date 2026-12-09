import type {
  AuthTokens,
  BorrowRequest,
  BorrowRequestCreatePayload,
  ComponentCreatePayload,
  ComponentItem,
  DamageFineAssessPayload,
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
  LoanReturnPayload,
  PaginatedResponse,
  StockAdjustmentPayload,
  User,
} from './types';

const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api/v1';

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function formatApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (typeof error.data === 'string') {
      return error.data;
    }
    if (error.data && typeof error.data === 'object') {
      const data = error.data as Record<string, unknown>;
      if (typeof data.detail === 'string') {
        return data.detail;
      }
      if (typeof data.error === 'string') {
        return data.error;
      }
      if (typeof data.message === 'string') {
        return data.message;
      }

      // Collect field errors
      const messages: string[] = [];
      for (const [key, val] of Object.entries(data)) {
        const fieldName = key === 'non_field_errors' ? '' : `${key}: `;
        if (Array.isArray(val)) {
          messages.push(`${fieldName}${val.join(', ')}`);
        } else if (typeof val === 'string') {
          messages.push(`${fieldName}${val}`);
        } else if (val && typeof val === 'object') {
          messages.push(`${fieldName}${JSON.stringify(val)}`);
        }
      }
      if (messages.length > 0) {
        return messages.join('\n');
      }
    }
    return error.message || `Request failed with status ${error.status}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected network error occurred.';
}

class ApiClient {
  private isRefreshing = false;
  private refreshSubscribers: ((token: string) => void)[] = [];

  private getAccessToken(): string | null {
    return localStorage.getItem('smart_lab_access_token');
  }

  private getRefreshToken(): string | null {
    return localStorage.getItem('smart_lab_refresh_token');
  }

  setTokens(access: string, refresh: string) {
    localStorage.setItem('smart_lab_access_token', access);
    localStorage.setItem('smart_lab_refresh_token', refresh);
  }

  clearTokens() {
    localStorage.removeItem('smart_lab_access_token');
    localStorage.removeItem('smart_lab_refresh_token');
    localStorage.removeItem('smart_lab_user');
  }

  private onRefreshed(token: string) {
    this.refreshSubscribers.forEach((cb) => cb(token));
    this.refreshSubscribers = [];
  }

  private addRefreshSubscriber(cb: (token: string) => void) {
    this.refreshSubscribers.push(cb);
  }

  async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
    const headers = new Headers(options.headers || {});

    if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    const token = this.getAccessToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let response = await fetch(url, {
      ...options,
      headers,
    });

    // Handle token expiration & automatic refresh
    if (response.status === 401 && token && !endpoint.includes('/auth/token/')) {
      const refreshToken = this.getRefreshToken();
      if (refreshToken) {
        let retryToken: string | null = null;
        if (!this.isRefreshing) {
          this.isRefreshing = true;
          try {
            const refreshRes = await fetch(`${API_BASE}/auth/token/refresh/`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh: refreshToken }),
            });

            if (refreshRes.ok) {
              const refreshData = (await refreshRes.json()) as { access: string };
              retryToken = refreshData.access;
              localStorage.setItem('smart_lab_access_token', refreshData.access);
              this.onRefreshed(refreshData.access);
            } else {
              this.clearTokens();
              window.dispatchEvent(new Event('auth:unauthorized'));
              throw new ApiError('Session expired. Please log in again.', 401, null);
            }
          } catch (err) {
            this.clearTokens();
            window.dispatchEvent(new Event('auth:unauthorized'));
            throw err;
          } finally {
            this.isRefreshing = false;
          }
        } else {
          // Wait for active token refresh to complete
          retryToken = await new Promise<string>((resolve) => {
            this.addRefreshSubscriber(resolve);
          });
        }

        const tokenToUse = retryToken || this.getAccessToken();
        if (tokenToUse) {
          headers.set('Authorization', `Bearer ${tokenToUse}`);
          response = await fetch(url, {
            ...options,
            headers,
          });
        }
      }
    }

    if (!response.ok) {
      let errData: unknown;
      try {
        errData = await response.json();
      } catch {
        errData = await response.text();
      }
      throw new ApiError(response.statusText || 'Request failed', response.status, errData);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return (await response.json()) as T;
  }

  get<T>(endpoint: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          searchParams.append(key, String(val));
        }
      });
      const qs = searchParams.toString();
      if (qs) {
        endpoint += `${endpoint.includes('?') ? '&' : '?'}${qs}`;
      }
    }
    return this.request<T>(endpoint, { method: 'GET' });
  }

  post<T>(endpoint: string, body?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  put<T>(endpoint: string, body?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  patch<T>(endpoint: string, body?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();

// Dedicated API endpoints
export const authApi = {
  login: (credentials: { username: string; password: string }) =>
    apiClient.post<AuthTokens>('/auth/token/', credentials),
  register: (payload: {
    username: string;
    email?: string;
    password: string;
    password_confirm: string;
    first_name?: string;
    last_name?: string;
    role: 'STUDENT' | 'FACULTY';
    institutional_id?: string;
  }) => apiClient.post<User>('/auth/register/', payload),
  getProfile: () => apiClient.get<User>('/auth/me/'),
};

export const catalogueApi = {
  getLabs: () => apiClient.get<PaginatedResponse<Lab> | Lab[]>('/labs/'),
  getComponents: (params?: { category?: string; tracking_mode?: string; search?: string }) =>
    apiClient.get<PaginatedResponse<ComponentItem> | ComponentItem[]>('/components/', params),
  createComponent: (payload: ComponentCreatePayload) =>
    apiClient.post<ComponentItem>('/components/', payload),
  updateComponent: (id: number, payload: Partial<ComponentCreatePayload>) =>
    apiClient.patch<ComponentItem>(`/components/${id}/`, payload),
  getLabStocks: (params?: { lab?: number; component?: number }) =>
    apiClient.get<PaginatedResponse<LabStock> | LabStock[]>('/lab-stocks/', params),
  assignStock: (payload: LabStockCreatePayload) =>
    apiClient.post<LabStock>('/lab-stocks/', payload),
  createLab: (payload: { name: string; location?: string; is_active?: boolean }) =>
    apiClient.post<Lab>('/labs/', payload),
  updateLab: (id: number, payload: Partial<{ name: string; location: string; is_active: boolean }>) =>
    apiClient.patch<Lab>(`/labs/${id}/`, payload),
  adjustStock: (id: number, payload: StockAdjustmentPayload) =>
    apiClient.post<{ message: string; stock: LabStock; transaction: InventoryTransaction }>(
      `/lab-stocks/${id}/adjust/`,
      payload
    ),
};

export const borrowRequestsApi = {
  list: (params?: { status?: string; lab?: number }) =>
    apiClient.get<PaginatedResponse<BorrowRequest> | BorrowRequest[]>('/borrow-requests/', params),
  get: (id: number) => apiClient.get<BorrowRequest>(`/borrow-requests/${id}/`),
  create: (payload: BorrowRequestCreatePayload) =>
    apiClient.post<BorrowRequest>('/borrow-requests/', payload),
  cancel: (id: number) => apiClient.post<{ message: string; status: string }>(`/borrow-requests/${id}/cancel/`),
  approve: (id: number, data: { review_note?: string; items?: Array<{ item_id: number; approved_quantity: number; decision_note?: string; unit_ids?: number[] }> }) =>
    apiClient.post<BorrowRequest>(`/borrow-requests/${id}/approve/`, data),
  reject: (id: number, data: { review_note: string }) =>
    apiClient.post<{ message: string; status: string }>(`/borrow-requests/${id}/reject/`, data),
  issueLoan: (id: number, data?: { issue_note?: string }) =>
    apiClient.post<Loan>(`/borrow-requests/${id}/issue-loan/`, data),
};

export const equipmentApi = {
  list: (params?: { lab?: number; component?: number; status?: string }) =>
    apiClient.get<PaginatedResponse<EquipmentUnit> | EquipmentUnit[]>('/equipment/', params),
  create: (payload: EquipmentUnitCreatePayload) =>
    apiClient.post<EquipmentUnit>('/equipment/', payload),
  update: (id: number, payload: Partial<EquipmentUnit>) =>
    apiClient.patch<EquipmentUnit>(`/equipment/${id}/`, payload),
  retire: (id: number, reason: string) =>
    apiClient.post<{ message: string; equipment: EquipmentUnit; transaction: InventoryTransaction }>(
      `/equipment/${id}/retire/`,
      { reason }
    ),
};

export const loansApi = {
  list: (params?: { status?: string; lab?: number }) =>
    apiClient.get<PaginatedResponse<Loan> | Loan[]>('/loans/', params),
  get: (id: number) => apiClient.get<Loan>(`/loans/${id}/`),
  return: (id: number, payload: LoanReturnPayload) =>
    apiClient.post<Loan>(`/loans/${id}/return/`, payload),
};

export const finesApi = {
  list: (params?: { status?: string; fine_type?: string; loan_item?: number }) =>
    apiClient.get<PaginatedResponse<Fine> | Fine[]>('/fines/', params),
  get: (id: number) => apiClient.get<Fine>(`/fines/${id}/`),
  waive: (id: number) => apiClient.post<Fine>(`/fines/${id}/waive/`),
  pay: (id: number) => apiClient.post<Fine>(`/fines/${id}/pay/`),
  assessDamageFine: (payload: { damage_report_id: number; amount: number | string; reason: string }) =>
    apiClient.post<Fine>('/fines/assess-damage/', payload),
};

export const damageReportsApi = {
  list: (params?: { status?: string; loan_item?: number; equipment_unit?: number }) =>
    apiClient.get<PaginatedResponse<DamageReport> | DamageReport[]>('/damage-reports/', params),
  get: (id: number) => apiClient.get<DamageReport>(`/damage-reports/${id}/`),
  resolve: (id: number, payload: { status: 'UNDER_REVIEW' | 'CONFIRMED' | 'DISMISSED'; resolution_note: string }) =>
    apiClient.post<DamageReport>(`/damage-reports/${id}/resolve/`, payload),
  assessFine: (id: number, payload: DamageFineAssessPayload) =>
    apiClient.post<Fine>(`/damage-reports/${id}/assess-fine/`, payload),
};

export const disputesApi = {
  list: (params?: { status?: string; fine?: number }) =>
    apiClient.get<PaginatedResponse<Dispute> | Dispute[]>('/disputes/', params),
  get: (id: number) => apiClient.get<Dispute>(`/disputes/${id}/`),
  create: (payload: { fine: number; description: string }) =>
    apiClient.post<Dispute>('/disputes/', payload),
  resolve: (id: number, payload: { status: 'UPHELD' | 'REJECTED'; resolution_note: string }) =>
    apiClient.post<Dispute>(`/disputes/${id}/resolve/`, payload),
  withdraw: (id: number) => apiClient.post<Dispute>(`/disputes/${id}/withdraw/`),
};

export const adminApi = {
  getUsers: (params?: { role?: string; is_active?: boolean; search?: string }) =>
    apiClient.get<PaginatedResponse<User> | User[]>('/users/', params),
  updateUserRole: (id: number, role: 'STUDENT' | 'FACULTY' | 'ADMIN') =>
    apiClient.patch<User>(`/users/${id}/`, { role }),
  updateUserStatus: (id: number, is_active: boolean) =>
    apiClient.patch<User>(`/users/${id}/`, { is_active }),
  getInventoryTransactions: (params?: { lab?: number; component?: number; transaction_type?: string }) =>
    apiClient.get<PaginatedResponse<InventoryTransaction> | InventoryTransaction[]>(
      '/inventory-transactions/',
      params
    ),
};

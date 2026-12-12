import { demoRequest, isDemoMode } from './demo';

/**
 * Same-origin by default so the Vite dev proxy (`/api` -> :3000) avoids CORS.
 * A full URL can be supplied at build time for split deployments.
 */
const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1';

const TOKEN_KEY = 'sbdma_token';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function newIdempotencyKey(prefix = 'key'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

interface RequestOptions {
  body?: unknown;
  idempotencyKey?: string;
  auth?: boolean;
}

async function request<T>(
  method: string,
  path: string,
  opts: RequestOptions = {},
): Promise<T> {
  if (isDemoMode()) {
    return demoRequest<T>(method, path, opts.body);
  }
  const headers: Record<string, string> = {};
  const token = opts.auth === false ? null : getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE_URL}${path}`, { method, headers, body });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    const errObj = (
      parsed as { error?: { code?: string; message?: string } } | null
    )?.error;
    const code =
      errObj?.code ??
      (parsed as { code?: string } | null)?.code ??
      'HTTP_ERROR';
    throw new ApiError(res.status, code, errObj?.message ?? code);
  }
  return parsed as T;
}

export const api = {
  get<T>(path: string): Promise<T> {
    return request<T>('GET', path);
  },
  post<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T> {
    return request<T>('POST', path, { ...opts, body });
  },
  patch<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T> {
    return request<T>('PATCH', path, { ...opts, body });
  },
  del<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T> {
    return request<T>('DELETE', path, { ...opts, body });
  },
};

export interface ActorDto {
  userId: string;
  staffId: string;
  permissions: string[];
}

export type LoginResult =
  | {
      status: 'SUCCESS';
      accessToken: string;
      userId: string;
      staffId: string;
      mustChangePassword: boolean;
    }
  | { status: 'MFA_REQUIRED'; mfaToken: string };

type Row = Record<string, unknown>;

export const authApi = {
  login: (username: string, password: string, mfaCode?: string) =>
    request<LoginResult>('POST', '/auth/login', {
      body: { username, password, mfaCode },
      auth: false,
    }),
  completeMfa: (mfaToken: string, code: string) =>
    request<Extract<LoginResult, { status: 'SUCCESS' }>>(
      'POST',
      '/auth/login/mfa',
      { body: { mfaToken, code }, auth: false },
    ),
  logout: () => api.post('/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post('/auth/change-password', { currentPassword, newPassword }),
  enrollMfa: () =>
    api.post<{ secret: string; otpauthUrl: string }>('/auth/mfa/enroll'),
  confirmMfa: (code: string) => api.post('/auth/mfa/confirm', { code }),
  disableMfa: (password: string, code: string) =>
    api.post('/auth/mfa/disable', { password, code }),
  redeemReset: (token: string, newPassword: string) =>
    request('POST', '/auth/password-reset/redeem', {
      body: { token, newPassword },
      auth: false,
    }),
};

export const meApi = {
  me: () => api.get<ActorDto>('/me'),
  permissions: () => api.get<{ permissions: string[] }>('/me/permissions'),
};

export const masterDataApi = {
  organizations: () => api.get<Row[]>('/master-data/organizations'),
  facilities: () => api.get<Row[]>('/master-data/facilities'),
  importers: () => api.get<Row[]>('/master-data/importers'),
  products: () => api.get<Row[]>('/master-data/products'),
  registrations: () => api.get<Row[]>('/master-data/registrations'),
  createManufacturer: (body: unknown) => api.post('/master-data/manufacturers', body),
  createImporter: (body: unknown) => api.post('/master-data/importers', body),
  createProduct: (body: unknown) => api.post('/master-data/products', body),
  createRegistration: (body: unknown) => api.post('/master-data/registrations', body),
  updateRegistration: (id: string, body: unknown) =>
    api.patch(`/master-data/registrations/${id}`, body),
};

export const inventoryApi = {
  accounts: (params: { lot_id?: string; location_id?: string }) => {
    const qs = new URLSearchParams();
    if (params.lot_id) qs.set('lot_id', params.lot_id);
    if (params.location_id) qs.set('location_id', params.location_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return api.get<{ data: Row[]; meta: Record<string, unknown> }>(
      `/inventory/accounts${suffix}`,
    );
  },
  receive: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/receipts', body, { idempotencyKey }),
  placeHold: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/holds', body, { idempotencyKey }),
  partialRelease: (holdId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/holds/${holdId}/partial-release`, body, { idempotencyKey }),
  shipments: () => api.get<Row[]>('/inventory/shipments'),
  createShipment: (body: unknown) => api.post('/inventory/shipments', body),
  listLocations: (params: { locationType?: string; search?: string } = {}) =>
    api.get<Row[]>(`/inventory/locations${importQuery(params)}`),
  createLocation: (body: unknown) => api.post('/inventory/locations', body),
  listLots: (params: { search?: string } = {}) =>
    api.get<Row[]>(`/inventory/lots${importQuery(params)}`),
  createLot: (body: unknown) => api.post('/inventory/lots', body),
  issue: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/issues', body, { idempotencyKey }),
  transfer: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/transfers', body, { idempotencyKey }),
  adjust: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/adjustments', body, { idempotencyKey }),
  ledger: (params: { lotId?: string; locationId?: string; movementType?: string } = {}) =>
    api.get<Row[]>(`/inventory/ledger${importQuery(params)}`),
  lotTrace: (lotId: string) => api.get<Row>(`/inventory/lots/${lotId}/trace`),
  listHolds: (params: { lotId?: string; locationId?: string; status?: string } = {}) =>
    api.get<Row[]>(`/inventory/holds${importQuery(params)}`),
  getHold: (holdId: string) => api.get<Row>(`/inventory/holds/${holdId}`),
  approveHold: (holdId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/holds/${holdId}/approve`, body, { idempotencyKey }),
  rejectHold: (holdId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/holds/${holdId}/reject`, body, { idempotencyKey }),
  releaseHoldFull: (holdId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/holds/${holdId}/release`, body, { idempotencyKey }),
  listQuarantines: (params: { lotId?: string; locationId?: string; status?: string } = {}) =>
    api.get<Row[]>(`/inventory/quarantines${importQuery(params)}`),
  quarantine: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/quarantines', body, { idempotencyKey }),
  releaseQuarantine: (quarantineId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/quarantines/${quarantineId}/release`, body, { idempotencyKey }),
  createStockCount: (body: unknown, idempotencyKey: string) =>
    api.post('/inventory/stock-counts', body, { idempotencyKey }),
  listStockCounts: (params: { locationId?: string; status?: string } = {}) =>
    api.get<Row[]>(`/inventory/stock-counts${importQuery(params)}`),
  getStockCount: (stockCountId: string) =>
    api.get<Row>(`/inventory/stock-counts/${stockCountId}`),
  recordStockCountLine: (stockCountId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/stock-counts/${stockCountId}/lines`, body, { idempotencyKey }),
  reviewStockCount: (stockCountId: string, idempotencyKey: string) =>
    api.post(`/inventory/stock-counts/${stockCountId}/review`, undefined, { idempotencyKey }),
  applyStockCount: (stockCountId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/inventory/stock-counts/${stockCountId}/apply`, body, { idempotencyKey }),
};

export const transportApi = {
  approveAndReserve: (permitId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/transport/permits/${permitId}/approve-and-reserve`, body, {
      idempotencyKey,
    }),
  createManifest: (permitId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/transport/permits/${permitId}/manifests`, body, { idempotencyKey }),
  dispatch: (manifestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/transport/manifests/${manifestId}/dispatch`, body, { idempotencyKey }),
  receipt: (body: unknown, idempotencyKey: string) =>
    api.post('/transport/receipts', body, { idempotencyKey }),
  unreserve: (lineId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/transport/permit-lines/${lineId}/unreserve`, body, { idempotencyKey }),
};

export const laboratoryApi = {
  createResult: (body: unknown) => api.post('/laboratory/results', body),
  review: (resultId: string, body?: unknown) =>
    api.post(`/laboratory/results/${resultId}/review`, body ?? {}),
  approve: (resultId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/laboratory/results/${resultId}/approve`, body, { idempotencyKey }),
  disposition: (resultId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/laboratory/results/${resultId}/disposition`, body, { idempotencyKey }),
};

export const workflowApi = {
  decide: (approvalId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/workflow/approvals/${approvalId}/decide`, body, { idempotencyKey }),
  tasks: () => api.get<Row[]>('/workflow/tasks'),
  approvals: () => api.get<Row[]>('/workflow/approvals'),
};

export const inspectionApi = {
  list: () => api.get<Row[]>('/inspection/inspections'),
  get: (id: string) => api.get<Row>(`/inspection/inspections/${id}`),
  create: (body: unknown) => api.post('/inspection/inspections', body),
  start: (id: string) => api.post(`/inspection/inspections/${id}/start`),
  team: (id: string, body: unknown) =>
    api.post(`/inspection/inspections/${id}/team`, body),
  violation: (id: string, body: unknown) =>
    api.post(`/inspection/inspections/${id}/violations`, body),
  complete: (id: string) => api.post(`/inspection/inspections/${id}/complete`),
};

export const complaintsApi = {
  list: () => api.get<Row[]>('/complaints/cases'),
  create: (body: unknown) => api.post('/complaints/cases', body),
};

export const documentsApi = {
  list: () => api.get<Row[]>('/documents'),
  create: (body: unknown) => api.post('/documents', body),
};

function importQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) qs.set(key, value);
  });
  return qs.toString() ? `?${qs.toString()}` : '';
}

export const importApi = {
  summary: () => api.get<Row[]>('/import/summary'),
  listRequests: (params: {
    status?: string;
    direction?: string;
    importerId?: string;
    search?: string;
  } = {}) => api.get<Row[]>(`/import/requests${importQuery(params)}`),
  getRequest: (id: string) => api.get<Row>(`/import/requests/${id}`),
  createRequest: (body: unknown, idempotencyKey: string) =>
    api.post('/import/requests', body, { idempotencyKey }),
  updateRequest: (id: string, body: unknown, idempotencyKey: string) =>
    api.patch(`/import/requests/${id}`, body, { idempotencyKey }),
  submit: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/submit`, body, { idempotencyKey }),
  review: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/review`, body, { idempotencyKey }),
  approve: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/approve`, body, { idempotencyKey }),
  reject: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/reject`, body, { idempotencyKey }),
  cancel: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/cancel`, body, { idempotencyKey }),
  close: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/close`, body, { idempotencyKey }),
  remove: (id: string, body: unknown, idempotencyKey: string) =>
    api.del(`/import/requests/${id}`, body, { idempotencyKey }),
  issuePermit: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${id}/permits`, body, { idempotencyKey }),
  listPermits: (params: { status?: string; requestId?: string } = {}) =>
    api.get<Row[]>(`/import/permits${importQuery(params)}`),
  revokePermit: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/permits/${id}/revoke`, body, { idempotencyKey }),
  listDocuments: (params: { status?: string; requestId?: string } = {}) =>
    api.get<Row[]>(`/import/documents${importQuery(params)}`),
  addDocument: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/documents`, body, { idempotencyKey }),
  verifyDocument: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/documents/${id}/verify`, body, { idempotencyKey }),
  recordCustoms: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/customs-declarations`, body, {
      idempotencyKey,
    }),
  recordArrival: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/arrivals`, body, { idempotencyKey }),
  recordInspection: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/inspections`, body, { idempotencyKey }),
  recordReconciliation: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/reconciliations`, body, {
      idempotencyKey,
    }),
  recordRelease: (requestId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/import/requests/${requestId}/releases`, body, { idempotencyKey }),
};

export const registrationApi = {
  summary: () => api.get<Row[]>('/registration/summary'),
  listApplications: (params: {
    status?: string;
    applicationType?: string;
    productId?: string;
    search?: string;
  } = {}) => api.get<Row[]>(`/registration/applications${importQuery(params)}`),
  getApplication: (id: string) => api.get<Row>(`/registration/applications/${id}`),
  createApplication: (body: unknown, idempotencyKey: string) =>
    api.post('/registration/applications', body, { idempotencyKey }),
  updateApplication: (id: string, body: unknown, idempotencyKey: string) =>
    api.patch(`/registration/applications/${id}`, body, { idempotencyKey }),
  submit: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/submit`, body, { idempotencyKey }),
  review: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/review`, body, { idempotencyKey }),
  approve: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/approve`, body, { idempotencyKey }),
  reject: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/reject`, body, { idempotencyKey }),
  cancel: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/cancel`, body, { idempotencyKey }),
  close: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/close`, body, { idempotencyKey }),
  remove: (id: string, body: unknown, idempotencyKey: string) =>
    api.del(`/registration/applications/${id}`, body, { idempotencyKey }),
  issueCertificate: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${id}/certificates`, body, { idempotencyKey }),
  listCertificates: (params: { status?: string; applicationId?: string } = {}) =>
    api.get<Row[]>(`/registration/certificates${importQuery(params)}`),
  revokeCertificate: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/certificates/${id}/revoke`, body, { idempotencyKey }),
  listDocuments: (params: { status?: string; applicationId?: string } = {}) =>
    api.get<Row[]>(`/registration/documents${importQuery(params)}`),
  addDocument: (applicationId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${applicationId}/documents`, body, {
      idempotencyKey,
    }),
  verifyDocument: (id: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/documents/${id}/verify`, body, { idempotencyKey }),
  recordTechnicalReview: (applicationId: string, body: unknown, idempotencyKey: string) =>
    api.post(`/registration/applications/${applicationId}/technical-reviews`, body, {
      idempotencyKey,
    }),
};

export const securityApi = {
  listUsers: () => api.get<Row[]>('/security/users'),
  createUser: (body: unknown) => api.post('/security/users', body),
  effectivePermissions: (userId: string) =>
    api.get<Row>(`/security/users/${userId}/effective-permissions`),
  assignRoles: (userId: string, body: unknown) =>
    api.post(`/security/users/${userId}/roles`, body),
  revokeRole: (userId: string, body: unknown) =>
    api.post(`/security/users/${userId}/roles/revoke`, body),
  setStatus: (userId: string, body: unknown) =>
    api.patch(`/security/users/${userId}/status`, body),
  issueReset: (userId: string) =>
    api.post(`/security/users/${userId}/password-reset`),
  listRoles: () => api.get<Row[]>('/security/roles'),
  createRole: (body: unknown) => api.post('/security/roles', body),
  setRolePermissions: (roleId: string, body: unknown) =>
    api.post(`/security/roles/${roleId}/permissions`, body),
  matrixScreens: () => api.get<Row[]>('/security/matrix/screens'),
  matrixVersions: () => api.get<Row[]>('/security/matrix/versions'),
};

export const integrationApi = {
  createBatch: (body: unknown) => api.post('/integration/siamed/batches', body),
  listBatches: () => api.get<Row[]>('/integration/siamed/batches'),
  getBatch: (id: string) => api.get<Row>(`/integration/siamed/batches/${id}`),
  stageRows: (id: string, body: unknown) =>
    api.post(`/integration/siamed/batches/${id}/rows`, body),
  listRows: (id: string) =>
    api.get<Row[]>(`/integration/siamed/batches/${id}/rows?limit=100`),
  validate: (id: string) => api.post(`/integration/siamed/batches/${id}/validate`),
  dryRun: (id: string) => api.post(`/integration/siamed/batches/${id}/dry-run`),
  reviewRow: (id: string, rowId: string, body: unknown) =>
    api.post(`/integration/siamed/batches/${id}/rows/${rowId}/review`, body),
  approve: (id: string) => api.post(`/integration/siamed/batches/${id}/approve`),
  commit: (id: string) => api.post(`/integration/siamed/batches/${id}/commit`),
  rollback: (id: string) => api.post(`/integration/siamed/batches/${id}/rollback`),
  notifications: () => api.get<Row[]>('/integration/notifications'),
  markRead: (id: string) => api.post(`/integration/notifications/${id}/read`),
  publishOutbox: (body?: unknown) => api.post('/integration/outbox/publish', body ?? {}),
};

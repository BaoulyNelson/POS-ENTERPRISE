import {
  DEMO_ACCOUNTING_ENTRIES,
  DEMO_ACCOUNTS,
  DEMO_AUDIT_LOGS,
  DEMO_BRANCHES,
  DEMO_BRANDS,
  DEMO_CASH_MOVEMENTS,
  DEMO_CASH_SESSIONS,
  DEMO_CATEGORIES,
  DEMO_CONFLICTS,
  DEMO_COUNTS,
  DEMO_CUSTOMERS,
  DEMO_DEVICES,
  DEMO_EXCHANGE_RATES,
  DEMO_EXPENSES,
  DEMO_NOTIFICATIONS,
  DEMO_ORGANIZATIONS,
  DEMO_PRICE_LISTS,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
  DEMO_PURCHASE_ORDERS,
  DEMO_REFUNDS,
  DEMO_REGISTERS,
  DEMO_SALES,
  DEMO_STOCK_BALANCES,
  DEMO_STOCK_MOVEMENTS,
  DEMO_SUPPLIERS,
  DEMO_TRANSFERS,
  DEMO_USERS,
  DEMO_WAREHOUSES,
  ROLE_PERMISSION_MAP,
} from '@/src/data/demoSeed';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  AccountingAccount,
  AccountingEntry,
  AccountingPeriod,
  AppNotification,
  AuditLog,
  Branch,
  Brand,
  CashMovement,
  CashRegister,
  CashSession,
  Category,
  Customer,
  CustomerPayment,
  Device,
  ExchangeRate,
  ExpenseRecord,
  InventoryCount,
  NotificationPreference,
  Organization,
  PaymentMethodConfig,
  PaymentRecord,
  PermissionCode,
  PriceList,
  Product,
  Promotion,
  PurchaseOrder,
  PurchaseReturn,
  RefundRecord,
  RoleCode,
  RoleDefinition,
  Sale,
  StockBalance,
  StockMovement,
  StockTransfer,
  Supplier,
  SupplierInvoice,
  SupplierPayment,
  SyncConflict,
  User,
  Warehouse,
} from '@/src/types/domain';

export interface ApiError {
  code: string;
  message: string;
  status: number;
  details?: Record<string, string[]>;
}

const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Super Administrateur',
  COMPANY_ADMIN: 'Administrateur Société',
  BRANCH_MANAGER: 'Directeur de Succursale',
  SALES_MANAGER: 'Responsable Ventes',
  CASHIER: 'Caissier',
  INVENTORY_MANAGER: 'Gestionnaire Stock',
  PURCHASING_MANAGER: 'Responsable Achats',
  ACCOUNTANT: 'Comptable',
  AUDITOR: 'Auditeur',
};

function buildDefaultPaymentMethodConfigs(): PaymentMethodConfig[] {
  const methods: Array<{ method: PaymentMethodConfig['method']; label: string; fee: string }> = [
    { method: 'CASH', label: 'Espèces (Tiroir-caisse)', fee: '0.00' },
    { method: 'CARD', label: 'Carte Bancaire (TPE)', fee: '2.25' },
    { method: 'MONCASH', label: 'MonCash (Digicel)', fee: '1.50' },
    { method: 'NATCASH', label: 'NatCash (Natcom)', fee: '1.50' },
    { method: 'BANK_TRANSFER', label: 'Virement Bancaire', fee: '0.00' },
    { method: 'CUSTOMER_CREDIT', label: 'Compte Crédit Client', fee: '0.00' },
  ];
  return DEMO_ORGANIZATIONS.flatMap((org) =>
    methods.map((m) => ({
      id: `pmc-${org.id}-${m.method.toLowerCase()}`,
      organizationId: org.id,
      method: m.method,
      label: m.label,
      isEnabled: true,
      requiresReference: m.method !== 'CASH' && m.method !== 'CUSTOMER_CREDIT',
      feePercent: m.fee,
      supportedCurrencies: [...org.supportedCurrencies],
    }))
  );
}

function buildDefaultAccountingPeriods(): AccountingPeriod[] {
  return DEMO_ORGANIZATIONS.flatMap((org) => [
    {
      id: `per-${org.id}-2026-11`,
      organizationId: org.id,
      code: '2026-11',
      name: 'Novembre 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      status: 'CLOSED',
      closedAt: '2026-12-02T09:00:00Z',
      closedBy: 'Direction Financière',
    },
    {
      id: `per-${org.id}-2026-12`,
      organizationId: org.id,
      code: '2026-12',
      name: 'Décembre 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'OPEN',
    },
  ]);
}

function buildDefaultRoleDefinitions(): RoleDefinition[] {
  const roles = Object.keys(ROLE_PERMISSION_MAP) as RoleCode[];
  return roles.map((code) => ({
    id: `role-${code.toLowerCase()}`,
    code,
    name: ROLE_LABELS[code] || code,
    description: `Rôle système ${code}`,
    permissions: [...ROLE_PERMISSION_MAP[code]],
    isSystem: true,
    isActive: true,
  }));
}

/**
 * In-memory mutable demonstration state isolated strictly by organizationId.
 * When apiMode === 'django' | 'edge', HTTP requests route to /api/v1/* with Bearer token,
 * X-Organization-ID, X-Branch-ID, and Idempotency-Key headers.
 */
export class DemoStateEngine {
  organizations: Organization[] = structuredClone(DEMO_ORGANIZATIONS);
  branches: Branch[] = structuredClone(DEMO_BRANCHES);
  warehouses: Warehouse[] = structuredClone(DEMO_WAREHOUSES);
  registers: CashRegister[] = structuredClone(DEMO_REGISTERS).map((r) => ({ ...r, isActive: r.isActive ?? true }));
  devices: Device[] = structuredClone(DEMO_DEVICES);
  users: User[] = structuredClone(DEMO_USERS);
  categories: Category[] = structuredClone(DEMO_CATEGORIES).map((c) => ({ ...c, isActive: c.isActive ?? true }));
  brands: Brand[] = structuredClone(DEMO_BRANDS).map((b) => ({ ...b, isActive: b.isActive ?? true }));
  products: Product[] = structuredClone(DEMO_PRODUCTS);
  stockBalances: StockBalance[] = structuredClone(DEMO_STOCK_BALANCES);
  stockMovements: StockMovement[] = structuredClone(DEMO_STOCK_MOVEMENTS);
  customers: Customer[] = structuredClone(DEMO_CUSTOMERS);
  customerPayments: CustomerPayment[] = [];
  suppliers: Supplier[] = structuredClone(DEMO_SUPPLIERS);
  supplierInvoices: SupplierInvoice[] = [];
  supplierPayments: SupplierPayment[] = [];
  sales: Sale[] = structuredClone(DEMO_SALES);
  refunds: RefundRecord[] = structuredClone(DEMO_REFUNDS);
  exchangeRates: ExchangeRate[] = structuredClone(DEMO_EXCHANGE_RATES);
  cashSessions: CashSession[] = structuredClone(DEMO_CASH_SESSIONS);
  cashMovements: CashMovement[] = structuredClone(DEMO_CASH_MOVEMENTS);
  paymentMethodConfigs: PaymentMethodConfig[] = buildDefaultPaymentMethodConfigs();
  paymentRecords: PaymentRecord[] = [];
  expenses: ExpenseRecord[] = structuredClone(DEMO_EXPENSES);
  purchaseOrders: PurchaseOrder[] = structuredClone(DEMO_PURCHASE_ORDERS);
  purchaseReturns: PurchaseReturn[] = [];
  transfers: StockTransfer[] = structuredClone(DEMO_TRANSFERS);
  counts: InventoryCount[] = structuredClone(DEMO_COUNTS);
  accounts: AccountingAccount[] = structuredClone(DEMO_ACCOUNTS).map((a) => ({ ...a, isActive: a.isActive ?? true }));
  accountingEntries: AccountingEntry[] = structuredClone(DEMO_ACCOUNTING_ENTRIES);
  accountingPeriods: AccountingPeriod[] = buildDefaultAccountingPeriods();
  priceLists: PriceList[] = structuredClone(DEMO_PRICE_LISTS);
  promotions: Promotion[] = structuredClone(DEMO_PROMOTIONS);
  conflicts: SyncConflict[] = structuredClone(DEMO_CONFLICTS);
  auditLogs: AuditLog[] = structuredClone(DEMO_AUDIT_LOGS);
  notifications: AppNotification[] = structuredClone(DEMO_NOTIFICATIONS);
  notificationPreferences: NotificationPreference[] = [];
  roleDefinitions: RoleDefinition[] = buildDefaultRoleDefinitions();
  processedIdempotencyKeys = new Set<string>(DEMO_SALES.map((s) => s.idempotencyKey));
  outboxSeq = 4824;
}

let demoDb = new DemoStateEngine();

export function getDemoDb(): DemoStateEngine {
  return demoDb;
}

export function resetDemoState(): void {
  demoDb = new DemoStateEngine();
}

export function validateSafeApiBaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Invalid scheme');
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    throw {
      code: 'INVALID_API_URL',
      message: 'URL serveur API invalide : protocole http:// ou https:// requis.',
      status: 400,
    } satisfies ApiError;
  }
}

export function isStrictFiniteNumeric(raw: string): boolean {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return false;
  return /^-?\d+(\.\d+)?$/.test(cleaned);
}

export function isValidImageUrlOrDataUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return true;
  const val = raw.trim();
  if (val.startsWith('/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val)) {
    return val.length <= 2_000_000;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function djangoFetch<T>(
  endpoint: string,
  options: RequestInit & { idempotencyKey?: string; skipAuth?: boolean } = {}
): Promise<T> {
  const state = useAppStore.getState();
  const rawBase = state.apiMode === 'edge' ? state.edgeApiUrl : state.djangoApiUrl;
  const baseUrl = validateSafeApiBaseUrl(rawBase);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Organization-ID': state.activeOrganizationId,
    'X-Branch-ID': state.activeBranchId,
    ...(state.authToken && !options.skipAuth ? { Authorization: `Bearer ${state.authToken}` } : {}),
    ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    ...(options.headers as Record<string, string>),
  };

  const timeoutSignal =
    typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(15000)
      : undefined;

  const res = await fetch(`${baseUrl}${endpoint}`, {
    ...options,
    headers,
    signal: options.signal || timeoutSignal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw {
      code: errBody.code || 'API_ERROR',
      message: errBody.detail || errBody.message || `Erreur HTTP ${res.status}`,
      status: res.status,
      details: errBody.errors,
    } satisfies ApiError;
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function requireTenantAndPermission(
  organizationId: string,
  permission?: PermissionCode
): ReturnType<typeof useAppStore.getState> {
  const state = useAppStore.getState();
  if (organizationId !== state.activeOrganizationId) {
    throw {
      code: 'TENANT_ERROR',
      message: 'Isolation multi-société violée.',
      status: 403,
    } satisfies ApiError;
  }
  if (permission && !state.hasPermission(permission)) {
    throw {
      code: 'FORBIDDEN',
      message: `Permission ${permission} requise pour cette opération.`,
      status: 403,
    } satisfies ApiError;
  }
  return state;
}

export function pushAuditLog(params: {
  organizationId: string;
  branchId?: string;
  branchName?: string;
  deviceId?: string;
  action: string;
  entity: string;
  entityId: string;
  previousState?: string;
  newState?: string;
  reason?: string;
}): void {
  const state = useAppStore.getState();
  demoDb.auditLogs.unshift({
    id: createUuid(),
    correlationId: `corr-${createUuid().slice(0, 8)}`,
    organizationId: params.organizationId,
    branchId: params.branchId || state.activeBranchId,
    branchName: params.branchName,
    deviceId: params.deviceId || 'BO-ADMIN',
    userId: state.currentUser.id,
    userName: state.currentUser.fullName,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    previousState: params.previousState,
    newState: params.newState,
    reason: params.reason,
    createdAt: new Date().toISOString(),
  });
}

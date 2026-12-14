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
import { offlineDb } from '@/src/services/offlineDb';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  AccountingAccount,
  AccountingEntry,
  AppNotification,
  AuditLog,
  Branch,
  Brand,
  CashMovement,
  CashRegister,
  CashSession,
  Category,
  CurrencyCode,
  Customer,
  Device,
  ExchangeRate,
  ExpenseRecord,
  InventoryCount,
  Organization,
  PaymentEntry,
  PaymentMethod,
  PriceList,
  Product,
  Promotion,
  PurchaseOrder,
  RefundRecord,
  RoleCode,
  Sale,
  SaleItem,
  StockBalance,
  StockMovement,
  StockTransfer,
  Supplier,
  SyncConflict,
  SyncOutboxEvent,
  User,
  Warehouse,
} from '@/src/types/domain';
import {
  addMoney,
  calculateCartTotals,
  compareMoney,
  convertCurrency,
  findActiveRate,
  subMoney,
  toDecimal,
} from '@/src/utils/money';

export interface ApiError {
  code: string;
  message: string;
  status: number;
  details?: Record<string, string[]>;
}

/**
 * In-memory mutable demonstration state isolated strictly by organizationId.
 * When apiMode === 'django' | 'edge', HTTP requests route to /api/v1/* with Bearer token,
 * X-Organization-ID, X-Branch-ID, and Idempotency-Key headers.
 */
class DemoStateEngine {
  organizations: Organization[] = structuredClone(DEMO_ORGANIZATIONS);
  branches: Branch[] = structuredClone(DEMO_BRANCHES);
  warehouses: Warehouse[] = structuredClone(DEMO_WAREHOUSES);
  registers: CashRegister[] = structuredClone(DEMO_REGISTERS);
  devices: Device[] = structuredClone(DEMO_DEVICES);
  users: User[] = structuredClone(DEMO_USERS);
  categories: Category[] = structuredClone(DEMO_CATEGORIES);
  brands: Brand[] = structuredClone(DEMO_BRANDS);
  products: Product[] = structuredClone(DEMO_PRODUCTS);
  stockBalances: StockBalance[] = structuredClone(DEMO_STOCK_BALANCES);
  stockMovements: StockMovement[] = structuredClone(DEMO_STOCK_MOVEMENTS);
  customers: Customer[] = structuredClone(DEMO_CUSTOMERS);
  suppliers: Supplier[] = structuredClone(DEMO_SUPPLIERS);
  sales: Sale[] = structuredClone(DEMO_SALES);
  refunds: RefundRecord[] = structuredClone(DEMO_REFUNDS);
  exchangeRates: ExchangeRate[] = structuredClone(DEMO_EXCHANGE_RATES);
  cashSessions: CashSession[] = structuredClone(DEMO_CASH_SESSIONS);
  cashMovements: CashMovement[] = structuredClone(DEMO_CASH_MOVEMENTS);
  expenses: ExpenseRecord[] = structuredClone(DEMO_EXPENSES);
  purchaseOrders: PurchaseOrder[] = structuredClone(DEMO_PURCHASE_ORDERS);
  transfers: StockTransfer[] = structuredClone(DEMO_TRANSFERS);
  counts: InventoryCount[] = structuredClone(DEMO_COUNTS);
  accounts: AccountingAccount[] = structuredClone(DEMO_ACCOUNTS);
  accountingEntries: AccountingEntry[] = structuredClone(DEMO_ACCOUNTING_ENTRIES);
  priceLists: PriceList[] = structuredClone(DEMO_PRICE_LISTS);
  promotions: Promotion[] = structuredClone(DEMO_PROMOTIONS);
  conflicts: SyncConflict[] = structuredClone(DEMO_CONFLICTS);
  auditLogs: AuditLog[] = structuredClone(DEMO_AUDIT_LOGS);
  notifications: AppNotification[] = structuredClone(DEMO_NOTIFICATIONS);
  processedIdempotencyKeys = new Set<string>(DEMO_SALES.map((s) => s.idempotencyKey));
  outboxSeq = 4824;
}

let demoDb = new DemoStateEngine();

export function resetDemoState(): void {
  demoDb = new DemoStateEngine();
}

function validateSafeApiBaseUrl(rawUrl: string): string {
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

function isStrictFiniteNumeric(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned) return false;
  return /^-?\d+(\.\d+)?$/.test(cleaned);
}

/**
 * HTTP Transport helper for real Django REST Framework (/api/v1/) & Edge API integration.
 */
async function djangoFetch<T>(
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

function createUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export interface CreateSaleInput {
  idempotencyKey: string;
  organizationId: string;
  branchId: string;
  registerId: string;
  customerId?: string;
  currency: CurrencyCode;
  promoCode?: string;
  items: Array<{
    productId: string;
    variantId?: string;
    quantity: number;
    overrideUnitPrice?: string;
    discountPercent: string;
  }>;
  payments: Array<{
    method: PaymentMethod;
    currency: CurrencyCode;
    amount: string;
    reference?: string;
  }>;
}

export interface CreateProductInput {
  organizationId: string;
  sku: string;
  barcode: string;
  name: string;
  description: string;
  categoryId: string;
  brandId: string;
  unitName: string;
  basePrice: string;
  costPrice: string;
  taxRate: string;
  minStock: number;
  maxStock: number;
  initialStock: number;
  warehouseId: string;
}

export const apiClient = {
  // === AUTHENTICATION ===
  async authenticate(params: {
    email: string;
    password: string;
    mfaCode?: string;
  }): Promise<{ user: User; token: string | null }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<{ user: User; token: string }>('/auth/token/', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          email: params.email.trim(),
          password: params.password,
          mfa_code: params.mfaCode?.trim() || undefined,
        }),
      });
    }

    const matched = demoDb.users.find(
      (u) => u.email.toLowerCase() === params.email.trim().toLowerCase() && u.isActive
    );
    if (!matched) {
      throw {
        code: 'INVALID_CREDENTIALS',
        message: 'Aucun compte actif ne correspond à cette adresse e-mail dans le jeu de démonstration.',
        status: 401,
      } satisfies ApiError;
    }
    return { user: matched, token: null };
  },

  // === TENANT CONTEXT & READS ===
  async getOrganizations(): Promise<Organization[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Organization[]>('/organizations/');
    }
    return demoDb.organizations;
  },

  async getBranches(organizationId: string): Promise<Branch[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Branch[]>(`/branches/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.branches.filter((b) => b.organizationId === organizationId);
  },

  async getWarehouses(organizationId: string): Promise<Warehouse[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Warehouse[]>(`/warehouses/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.warehouses.filter((w) => w.organizationId === organizationId);
  },

  async getRegisters(organizationId: string): Promise<CashRegister[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<CashRegister[]>(`/registers/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.registers.filter((r) => r.organizationId === organizationId);
  },

  async getDevices(organizationId: string): Promise<Device[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Device[]>(`/devices/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.devices.filter((d) => d.organizationId === organizationId);
  },

  async getUsers(organizationId: string): Promise<User[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<User[]>(`/users/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.users.filter((u) => u.organizationId === organizationId);
  },

  async getProducts(organizationId: string): Promise<Product[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      const items = await djangoFetch<Product[]>(`/products/?organization=${encodeURIComponent(organizationId)}`);
      void offlineDb.cacheProducts(items);
      return items;
    }
    const items = demoDb.products.filter((p) => p.organizationId === organizationId);
    void offlineDb.cacheProducts(items);
    return items;
  },

  async getCategories(organizationId: string): Promise<Category[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Category[]>(`/categories/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.categories.filter((c) => c.organizationId === organizationId);
  },

  async getBrands(organizationId: string): Promise<Brand[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Brand[]>(`/brands/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.brands.filter((b) => b.organizationId === organizationId);
  },

  async getStockBalances(organizationId: string, branchId?: string): Promise<StockBalance[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      const q = new URLSearchParams({ organization: organizationId });
      if (branchId) q.set('branch', branchId);
      return djangoFetch<StockBalance[]>(`/stock-balances/?${q.toString()}`);
    }
    return demoDb.stockBalances.filter(
      (s) => s.organizationId === organizationId && (!branchId || s.branchId === branchId)
    );
  },

  async getStockMovements(organizationId: string): Promise<StockMovement[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<StockMovement[]>(`/stock-movements/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.stockMovements
      .filter((m) => m.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getCustomers(organizationId: string): Promise<Customer[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Customer[]>(`/customers/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.customers.filter((c) => c.organizationId === organizationId);
  },

  async getSuppliers(organizationId: string): Promise<Supplier[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Supplier[]>(`/suppliers/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.suppliers.filter((s) => s.organizationId === organizationId);
  },

  async getSales(organizationId: string): Promise<Sale[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Sale[]>(`/sales/?organization=${encodeURIComponent(organizationId)}`);
    }
    const localSales = await offlineDb.getLocalSales(organizationId);
    const mergedMap = new Map<string, Sale>();
    for (const s of demoDb.sales.filter((x) => x.organizationId === organizationId)) {
      mergedMap.set(s.id, s);
    }
    for (const s of localSales) {
      mergedMap.set(s.id, s);
    }
    return Array.from(mergedMap.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  },

  async getRefunds(organizationId: string): Promise<RefundRecord[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<RefundRecord[]>(`/refunds/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.refunds
      .filter((r) => r.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getExchangeRates(organizationId: string): Promise<ExchangeRate[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<ExchangeRate[]>(`/exchange-rates/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.exchangeRates.filter((r) => r.organizationId === organizationId);
  },

  async getCashSessions(organizationId: string): Promise<CashSession[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<CashSession[]>(`/cash-sessions/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.cashSessions.filter((s) => s.organizationId === organizationId);
  },

  async getCashMovements(organizationId: string): Promise<CashMovement[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<CashMovement[]>(`/cash-movements/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.cashMovements
      .filter((m) => m.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getExpenses(organizationId: string): Promise<ExpenseRecord[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<ExpenseRecord[]>(`/expenses/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.expenses.filter((e) => e.organizationId === organizationId);
  },

  async getPurchaseOrders(organizationId: string): Promise<PurchaseOrder[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder[]>(`/purchase-orders/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.purchaseOrders.filter((p) => p.organizationId === organizationId);
  },

  async getStockTransfers(organizationId: string): Promise<StockTransfer[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<StockTransfer[]>(`/stock-transfers/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.transfers.filter((t) => t.organizationId === organizationId);
  },

  async getInventoryCounts(organizationId: string): Promise<InventoryCount[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<InventoryCount[]>(`/inventory-counts/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.counts.filter((c) => c.organizationId === organizationId);
  },

  async getAccounts(organizationId: string): Promise<AccountingAccount[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<AccountingAccount[]>(`/accounting/accounts/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.accounts.filter((a) => a.organizationId === organizationId);
  },

  async getAccountingEntries(organizationId: string): Promise<AccountingEntry[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<AccountingEntry[]>(`/accounting/entries/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.accountingEntries.filter((e) => e.organizationId === organizationId);
  },

  async getPriceLists(organizationId: string): Promise<PriceList[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<PriceList[]>(`/price-lists/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.priceLists.filter((p) => p.organizationId === organizationId);
  },

  async getPromotions(organizationId: string): Promise<Promotion[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<Promotion[]>(`/promotions/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.promotions.filter((p) => p.organizationId === organizationId);
  },

  async getAuditLogs(organizationId: string): Promise<AuditLog[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<AuditLog[]>(`/audit-logs/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.auditLogs
      .filter((a) => a.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getNotifications(organizationId: string): Promise<AppNotification[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<AppNotification[]>(`/notifications/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.notifications.filter((n) => n.organizationId === organizationId);
  },

  async getOutboxEvents(organizationId: string): Promise<SyncOutboxEvent[]> {
    await offlineDb.ensureSeeded();
    return offlineDb.getOutboxEvents(organizationId);
  },

  async getSyncConflicts(organizationId: string): Promise<SyncConflict[]> {
    if (useAppStore.getState().apiMode !== 'demo') {
      return djangoFetch<SyncConflict[]>(`/sync/conflicts/?organization=${encodeURIComponent(organizationId)}`);
    }
    return demoDb.conflicts.filter((c) => c.organizationId === organizationId);
  },

  // === MUTATIONS WITH SERVER-SIDE STYLE VALIDATION, IDEMPOTENCY & OUTBOX ===
  async createSale(input: CreateSaleInput): Promise<Sale> {
    const state = useAppStore.getState();

    if (state.apiMode !== 'demo' && state.isOnline) {
      return djangoFetch<Sale>('/sales/', {
        method: 'POST',
        body: JSON.stringify(input),
        idempotencyKey: input.idempotencyKey,
      });
    }

    // 1. Idempotency check
    if (demoDb.processedIdempotencyKeys.has(input.idempotencyKey)) {
      const existing = demoDb.sales.find((s) => s.idempotencyKey === input.idempotencyKey);
      if (existing) return existing;
    }

    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }

    const org = demoDb.organizations.find((o) => o.id === input.organizationId);
    const branch = demoDb.branches.find(
      (b) => b.id === input.branchId && b.organizationId === input.organizationId
    );
    const register = demoDb.registers.find(
      (r) =>
        r.id === input.registerId &&
        r.organizationId === input.organizationId &&
        r.branchId === input.branchId
    );
    if (!org || !branch || !register) {
      throw { code: 'TENANT_ERROR', message: 'Société, succursale ou caisse invalide.', status: 403 } satisfies ApiError;
    }

    const customer = input.customerId
      ? demoDb.customers.find((c) => c.id === input.customerId && c.organizationId === org.id)
      : undefined;
    if (input.customerId && !customer) {
      throw { code: 'TENANT_ERROR', message: 'Client introuvable dans cette société.', status: 403 } satisfies ApiError;
    }

    if (input.items.length === 0) {
      throw { code: 'EMPTY_CART', message: 'Le panier ne contient aucun article.', status: 400 } satisfies ApiError;
    }

    const rates = demoDb.exchangeRates.filter((r) => r.organizationId === org.id);
    const txToBaseRate = findActiveRate(rates, input.currency, org.baseCurrency);

    // 2. Validate stock & prepare authoritative lines
    const canDiscount = state.hasPermission('pos.discount');
    const canOverridePrice = state.hasPermission('pos.price_override');

    const preparedLines: Array<{
      product: Product;
      variantId?: string;
      sku: string;
      name: string;
      quantity: number;
      unitPrice: string;
      discountPercent: string;
      taxRate: string;
    }> = [];

    for (const line of input.items) {
      const product = demoDb.products.find(
        (p) => p.id === line.productId && p.organizationId === org.id
      );
      if (!product) {
        throw { code: 'PRODUCT_NOT_FOUND', message: 'Produit introuvable dans cette société.', status: 404 } satisfies ApiError;
      }
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw { code: 'INVALID_QTY', message: 'La quantité doit être un entier positif.', status: 400 } satisfies ApiError;
      }

      // Check branch stock across all warehouses belonging to this branch & organization
      const branchRows = demoDb.stockBalances.filter(
        (s) => s.productId === product.id && s.branchId === branch.id && s.organizationId === org.id
      );
      const available = branchRows.reduce((sum, r) => sum + r.quantityAvailable, 0);
      if (available < line.quantity) {
        throw {
          code: 'INSUFFICIENT_STOCK',
          message: `Stock insuffisant pour ${product.name} (${available} disponible).`,
          status: 409,
        } satisfies ApiError;
      }

      let baseUnitPrice = product.basePrice;
      let displayName = product.name;
      let lineSku = product.sku;
      if (line.variantId) {
        const variant = product.variants.find((v) => v.id === line.variantId);
        if (!variant) {
          throw { code: 'VARIANT_NOT_FOUND', message: 'Variante produit invalide.', status: 400 } satisfies ApiError;
        }
        baseUnitPrice = addMoney(baseUnitPrice, variant.priceDelta);
        displayName = `${product.name} (${variant.label})`;
        lineSku = variant.sku;
      }

      let authoritativeUnit = convertCurrency(baseUnitPrice, product.currency, input.currency, rates).convertedAmount;
      if (line.overrideUnitPrice !== undefined && canOverridePrice) {
        if (!isStrictFiniteNumeric(line.overrideUnitPrice) || toDecimal(line.overrideUnitPrice).lt(0)) {
          throw { code: 'INVALID_PRICE', message: 'Le prix unitaire modifié est invalide.', status: 400 } satisfies ApiError;
        }
        authoritativeUnit = toDecimal(line.overrideUnitPrice).toFixed(2);
      }

      let effectiveDiscount = '0.00';
      if (canDiscount && line.discountPercent) {
        if (!isStrictFiniteNumeric(line.discountPercent)) {
          throw { code: 'INVALID_DISCOUNT', message: 'Remise invalide.', status: 400 } satisfies ApiError;
        }
        const disc = toDecimal(line.discountPercent);
        if (disc.lt(0) || disc.gt(50)) {
          throw { code: 'INVALID_DISCOUNT', message: 'La remise ligne doit être comprise entre 0% et 50%.', status: 400 } satisfies ApiError;
        }
        effectiveDiscount = disc.toFixed(2);
      }

      preparedLines.push({
        product,
        variantId: line.variantId,
        sku: lineSku,
        name: displayName,
        quantity: line.quantity,
        unitPrice: authoritativeUnit,
        discountPercent: effectiveDiscount,
        taxRate: product.taxRate,
      });
    }

    const promoObj =
      canDiscount && input.promoCode
        ? demoDb.promotions.find(
            (p) =>
              p.organizationId === org.id &&
              p.code.toUpperCase() === input.promoCode!.trim().toUpperCase()
          ) || null
        : null;

    if (canDiscount && input.promoCode && !promoObj) {
      throw { code: 'INVALID_PROMO', message: `Code promotionnel inconnu : ${input.promoCode}`, status: 400 } satisfies ApiError;
    }

    const cartCalc = calculateCartTotals({
      lines: preparedLines.map((l) => ({
        unitPrice: l.unitPrice,
        quantity: l.quantity,
        discountPercent: l.discountPercent,
        taxRate: l.taxRate,
      })),
      txCurrency: input.currency,
      rates,
      promotion: promoObj,
    });

    if (promoObj && cartCalc.promoEvaluation && !cartCalc.promoEvaluation.applied) {
      const msg =
        cartCalc.promoEvaluation.reason === 'EXPIRED'
          ? `Le code promotionnel ${promoObj.code} est expiré ou inactif.`
          : `Montant minimum requis pour ${promoObj.code} : ${cartCalc.promoEvaluation.minRequiredInTx} ${input.currency}.`;
      throw { code: 'PROMO_NOT_ELIGIBLE', message: msg, status: 400 } satisfies ApiError;
    }

    const saleItems: SaleItem[] = preparedLines.map((l, idx) => {
      const calc = cartCalc.lineResults[idx];
      const effDiscPct =
        promoObj && promoObj.type === 'PERCENTAGE' && toDecimal(l.discountPercent).lt(toDecimal(promoObj.value))
          ? toDecimal(promoObj.value).toFixed(2)
          : l.discountPercent;
      return {
        id: createUuid(),
        productId: l.product.id,
        variantId: l.variantId,
        sku: l.sku,
        name: l.name,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPercent: effDiscPct,
        discountAmount: calc.discountAmount,
        taxRate: l.taxRate,
        taxAmount: calc.taxAmount,
        lineTotal: calc.lineTotal,
      };
    });

    const { subtotal, totalDiscount, totalTax, grandTotal } = cartCalc;

    // 3. Validate split payments (before committing credit limit mutations)
    let paidInTxCurrency = '0.00';
    const paymentEntries: PaymentEntry[] = [];
    let pendingCustomerCreditDelta = '0.00';

    for (const p of input.payments) {
      if (!isStrictFiniteNumeric(p.amount) || toDecimal(p.amount).lt(0)) {
        throw { code: 'INVALID_PAYMENT', message: 'Montant de paiement invalide.', status: 400 } satisfies ApiError;
      }
      if (compareMoney(p.amount, '0') <= 0) continue;

      if (p.method === 'CUSTOMER_CREDIT') {
        if (!customer) {
          throw { code: 'CUSTOMER_REQUIRED', message: 'Veuillez sélectionner un client pour une vente à crédit.', status: 400 } satisfies ApiError;
        }
        const creditInOrg = convertCurrency(p.amount, p.currency, customer.currency, rates).convertedAmount;
        pendingCustomerCreditDelta = addMoney(pendingCustomerCreditDelta, creditInOrg);
        const projected = addMoney(customer.currentBalance, pendingCustomerCreditDelta);
        if (compareMoney(projected, customer.creditLimit) > 0) {
          throw { code: 'CREDIT_LIMIT_EXCEEDED', message: `Plafond de crédit dépassé pour ${customer.name}.`, status: 409 } satisfies ApiError;
        }
      }

      const convertedToTx = convertCurrency(p.amount, p.currency, input.currency, rates).convertedAmount;
      const convertedToBase = convertCurrency(p.amount, p.currency, org.baseCurrency, rates);
      paidInTxCurrency = addMoney(paidInTxCurrency, convertedToTx);

      paymentEntries.push({
        id: createUuid(),
        method: p.method,
        currency: p.currency,
        amount: toDecimal(p.amount).toFixed(2),
        exchangeRateToBase: convertedToBase.rateUsed,
        baseAmount: convertedToBase.convertedAmount,
        reference: p.reference,
        paidAt: new Date().toISOString(),
      });
    }

    if (compareMoney(paidInTxCurrency, grandTotal) < 0) {
      throw {
        code: 'UNDERPAID',
        message: 'Le montant encaissé est inférieur au total TTC de la vente.',
        status: 400,
      } satisfies ApiError;
    }

    // Commit customer credit balance only after full payment verification succeeds
    if (customer && compareMoney(pendingCustomerCreditDelta, '0') > 0) {
      customer.currentBalance = addMoney(customer.currentBalance, pendingCustomerCreditDelta);
    }

    const changeDue = subMoney(paidInTxCurrency, grandTotal);
    const baseGrandTotal = convertCurrency(grandTotal, input.currency, org.baseCurrency, rates).convertedAmount;

    const nowIso = new Date().toISOString();
    const saleId = createUuid();
    const seqNum = demoDb.sales.length + 420;
    const receiptNumber = `FAC-${branch.code.split('-')[0]}-2026-${String(seqNum).padStart(4, '0')}`;
    const isOffline = !state.isOnline;

    const newSale: Sale = {
      id: saleId,
      idempotencyKey: input.idempotencyKey,
      receiptNumber,
      organizationId: org.id,
      branchId: branch.id,
      branchName: branch.name,
      registerId: register.id,
      registerName: register.name,
      cashierId: state.currentUser.id,
      cashierName: state.currentUser.fullName,
      customerId: customer?.id,
      customerName: customer?.name || 'Client de passage',
      currency: input.currency,
      baseCurrency: org.baseCurrency,
      exchangeRate: txToBaseRate,
      subtotal,
      totalDiscount,
      totalTax,
      grandTotal,
      baseGrandTotal,
      paidAmount: paidInTxCurrency,
      changeDue,
      status: 'COMPLETED',
      syncStatus: isOffline ? 'WAITING_SYNC' : 'SYNCHRONIZED',
      items: saleItems,
      payments: paymentEntries,
      createdAt: nowIso,
    };

    // 4. Atomic multi-warehouse branch stock deduction + immutable movement ledger
    for (const item of saleItems) {
      const branchRows = demoDb.stockBalances.filter(
        (s) => s.productId === item.productId && s.branchId === branch.id && s.organizationId === org.id
      );
      const product = demoDb.products.find((p) => p.id === item.productId)!;
      let remaining = item.quantity;
      for (const stockRow of branchRows) {
        if (remaining <= 0) break;
        const deduct = Math.min(stockRow.quantityAvailable, remaining);
        if (deduct <= 0) continue;
        stockRow.quantityOnHand -= deduct;
        stockRow.quantityAvailable -= deduct;
        stockRow.updatedAt = nowIso;
        remaining -= deduct;
        demoDb.stockMovements.unshift({
          id: createUuid(),
          organizationId: org.id,
          branchId: branch.id,
          warehouseId: stockRow.warehouseId,
          warehouseName: stockRow.warehouseName,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          movementType: 'SALE_OUT',
          quantityDelta: -deduct,
          balanceAfter: stockRow.quantityOnHand,
          unitCost: product.costPrice,
          currency: product.currency,
          referenceType: 'SALE',
          referenceCode: receiptNumber,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
    }

    // 5. Update cash session expected balances
    const openSession = demoDb.cashSessions.find(
      (s) => s.registerId === register.id && s.organizationId === org.id && s.status === 'OPEN'
    );
    if (openSession) {
      for (const p of paymentEntries) {
        if (p.method === 'CASH' || p.method === 'MONCASH' || p.method === 'NATCASH') {
          openSession.expectedBalances[p.currency] = addMoney(
            openSession.expectedBalances[p.currency] || '0.00',
            p.amount
          );
          demoDb.cashMovements.unshift({
            id: createUuid(),
            organizationId: org.id,
            branchId: branch.id,
            sessionId: openSession.id,
            registerName: openSession.registerName,
            type: 'SALE_IN',
            currency: p.currency,
            amount: p.amount,
            reason: `Vente ${receiptNumber} (${p.method})`,
            performedBy: state.currentUser.fullName,
            createdAt: nowIso,
          });
        }
      }
    }

    // 6. Audit Log & Outbox Event
    demoDb.processedIdempotencyKeys.add(input.idempotencyKey);
    demoDb.sales.unshift(newSale);
    await offlineDb.saveLocalSale(newSale);

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-${saleId.slice(0, 8)}`,
      organizationId: org.id,
      branchId: branch.id,
      branchName: branch.name,
      deviceId: register.deviceId || 'POS-WEB',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: isOffline ? 'SALE_RECORDED_OFFLINE' : 'SALE_COMPLETED',
      entity: 'Sale',
      entityId: receiptNumber,
      newState: `${grandTotal} ${input.currency}`,
      createdAt: nowIso,
    });

    const outboxEvent: SyncOutboxEvent = {
      id: `out-${saleId}`,
      eventUuid: createUuid(),
      sequenceNumber: ++demoDb.outboxSeq,
      organizationId: org.id,
      branchId: branch.id,
      entityType: 'SALE',
      entityId: saleId,
      summary: `Vente ${receiptNumber} (${branch.name})`,
      amountLabel: `${grandTotal} ${input.currency}`,
      status: isOffline ? 'WAITING_SYNC' : 'SYNCHRONIZED',
      retryCount: 0,
      payload: {
        receiptNumber,
        grandTotal,
        currency: input.currency,
        idempotencyKey: input.idempotencyKey,
      },
      createdAt: nowIso,
      ...(isOffline ? {} : { lastAttemptAt: nowIso }),
    };
    await offlineDb.enqueueOutboxEvent(outboxEvent);

    const pending = (await offlineDb.getOutboxEvents(org.id)).filter(
      (e) => e.status === 'WAITING_SYNC' || e.status === 'LOCALLY_RECORDED' || e.status === 'CONFLICT'
    );
    state.setPendingOutboxCount(pending.length);

    return newSale;
  },

  async createProduct(input: CreateProductInput): Promise<Product> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Product>('/products/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }

    const org = demoDb.organizations.find((o) => o.id === input.organizationId);
    if (!org) {
      throw { code: 'TENANT_ERROR', message: 'Société invalide.', status: 403 } satisfies ApiError;
    }

    if (
      !isStrictFiniteNumeric(input.basePrice) ||
      toDecimal(input.basePrice).lte(0) ||
      !isStrictFiniteNumeric(input.costPrice) ||
      toDecimal(input.costPrice).lte(0) ||
      !isStrictFiniteNumeric(input.taxRate) ||
      toDecimal(input.taxRate).lt(0)
    ) {
      throw { code: 'INVALID_PRICING', message: 'Prix, coût ou taxe invalide.', status: 400 } satisfies ApiError;
    }
    if (input.minStock < 0 || input.maxStock < input.minStock || input.initialStock < 0) {
      throw { code: 'INVALID_STOCK_RULES', message: 'Seuils de stock incohérents (max >= min >= 0).', status: 400 } satisfies ApiError;
    }

    const category = demoDb.categories.find(
      (c) => c.id === input.categoryId && c.organizationId === input.organizationId
    );
    const brand = demoDb.brands.find(
      (b) => b.id === input.brandId && b.organizationId === input.organizationId
    );
    const warehouse =
      demoDb.warehouses.find((w) => w.id === input.warehouseId && w.organizationId === input.organizationId) ||
      demoDb.warehouses.find((w) => w.organizationId === input.organizationId);

    if (
      demoDb.products.some(
        (p) => p.organizationId === input.organizationId && p.sku.toLowerCase() === input.sku.trim().toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_SKU', message: `Le SKU "${input.sku}" existe déjà dans cette société.`, status: 409 } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    const product: Product = {
      id: createUuid(),
      organizationId: input.organizationId,
      sku: input.sku.trim(),
      barcode: input.barcode.trim(),
      name: input.name.trim(),
      description: input.description.trim(),
      categoryId: category?.id || input.categoryId,
      categoryName: category?.name || 'Général',
      brandId: brand?.id || input.brandId,
      brandName: brand?.name || 'Standard',
      unitName: input.unitName.trim(),
      basePrice: toDecimal(input.basePrice).toFixed(2),
      costPrice: toDecimal(input.costPrice).toFixed(2),
      taxRate: toDecimal(input.taxRate).toFixed(2),
      currency: org.baseCurrency,
      minStock: input.minStock,
      maxStock: input.maxStock,
      trackBatches: false,
      trackSerials: false,
      variants: [],
      isActive: true,
      version: 1,
    };
    demoDb.products.unshift(product);

    if (warehouse) {
      demoDb.stockBalances.unshift({
        id: createUuid(),
        organizationId: input.organizationId,
        branchId: warehouse.branchId,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        productId: product.id,
        quantityOnHand: input.initialStock,
        quantityReserved: 0,
        quantityAvailable: input.initialStock,
        updatedAt: nowIso,
      });
    }

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-${product.id.slice(0, 8)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'PRODUCT_CREATED',
      entity: 'Product',
      entityId: product.sku,
      newState: `${product.name} (${product.basePrice} ${product.currency})`,
      createdAt: nowIso,
    });

    return product;
  },

  async createRefund(params: {
    saleId: string;
    amount: string;
    reason: string;
  }): Promise<RefundRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo' && state.isOnline) {
      return djangoFetch<RefundRecord>('/refunds/', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }

    if (!params.reason || params.reason.trim().length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Veuillez saisir un motif d’au moins 3 caractères.', status: 400 } satisfies ApiError;
    }
    if (!isStrictFiniteNumeric(params.amount) || toDecimal(params.amount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Le montant du remboursement doit être strictement positif.', status: 400 } satisfies ApiError;
    }

    const localSales = await offlineDb.getLocalSales(state.activeOrganizationId);
    const demoSale = demoDb.sales.find((s) => s.id === params.saleId);
    const localSale = localSales.find((s) => s.id === params.saleId);
    const sale = demoSale || localSale;

    if (!sale || sale.organizationId !== state.activeOrganizationId) {
      throw { code: 'NOT_FOUND', message: 'Vente introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    if (sale.status === 'VOIDED') {
      throw { code: 'SALE_VOIDED', message: 'Impossible de rembourser une facture annulée.', status: 409 } satisfies ApiError;
    }

    const alreadyRefunded = demoDb.refunds
      .filter((r) => r.saleId === sale.id)
      .reduce((acc, r) => addMoney(acc, r.refundAmount), '0.00');
    const remaining = subMoney(sale.grandTotal, alreadyRefunded);

    if (compareMoney(params.amount, remaining) > 0) {
      throw {
        code: 'OVER_REFUND',
        message: `Remboursement refusé : le montant demandé dépasse le solde remboursable (${remaining} ${sale.currency}).`,
        status: 400,
      } satisfies ApiError;
    }

    const normalizedAmount = toDecimal(params.amount).toFixed(2);
    const nowIso = new Date().toISOString();
    const isOffline = !state.isOnline;

    const refund: RefundRecord = {
      id: createUuid(),
      refundNumber: `AVO-${sale.branchId.slice(3, 6).toUpperCase()}-2026-${String(demoDb.refunds.length + 20).padStart(4, '0')}`,
      saleId: sale.id,
      receiptNumber: sale.receiptNumber,
      organizationId: sale.organizationId,
      branchId: sale.branchId,
      customerName: sale.customerName,
      currency: sale.currency,
      refundAmount: normalizedAmount,
      reason: params.reason.trim(),
      processedBy: state.currentUser.fullName,
      syncStatus: isOffline ? 'WAITING_SYNC' : 'SYNCHRONIZED',
      createdAt: nowIso,
    };

    demoDb.refunds.unshift(refund);
    const newStatus: Sale['status'] =
      compareMoney(normalizedAmount, remaining) === 0 ? 'REFUNDED' : 'PARTIAL_REFUND';
    if (demoSale) demoSale.status = newStatus;
    if (localSale) {
      await offlineDb.saveLocalSale({ ...localSale, status: newStatus });
    }

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-ref-${refund.id.slice(0, 6)}`,
      organizationId: sale.organizationId,
      branchId: sale.branchId,
      deviceId: 'POS-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'REFUND_PROCESSED',
      entity: 'Refund',
      entityId: refund.refundNumber,
      newState: `${refund.refundAmount} ${refund.currency}`,
      reason: refund.reason,
      createdAt: nowIso,
    });

    if (isOffline) {
      await offlineDb.enqueueOutboxEvent({
        id: `out-ref-${refund.id}`,
        eventUuid: createUuid(),
        sequenceNumber: ++demoDb.outboxSeq,
        organizationId: sale.organizationId,
        branchId: sale.branchId,
        entityType: 'REFUND',
        entityId: refund.id,
        summary: `Avoir ${refund.refundNumber} (${sale.receiptNumber})`,
        amountLabel: `${refund.refundAmount} ${refund.currency}`,
        status: 'WAITING_SYNC',
        retryCount: 0,
        payload: { saleId: sale.id, refundAmount: refund.refundAmount, reason: refund.reason },
        createdAt: nowIso,
      });
      const pending = (await offlineDb.getOutboxEvents(sale.organizationId)).filter(
        (e) => e.status === 'WAITING_SYNC' || e.status === 'LOCALLY_RECORDED' || e.status === 'CONFLICT'
      );
      state.setPendingOutboxCount(pending.length);
    }

    return refund;
  },

  async adjustStock(params: {
    organizationId: string;
    balanceId: string;
    delta: number;
    reason: string;
  }): Promise<StockBalance> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<StockBalance>('/stock-adjustments/', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }

    if (params.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!Number.isInteger(params.delta) || params.delta === 0) {
      throw { code: 'INVALID_DELTA', message: 'La variation de stock doit être un entier non nul.', status: 400 } satisfies ApiError;
    }
    if (!params.reason || params.reason.trim().length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Veuillez indiquer un motif d’audit valide.', status: 400 } satisfies ApiError;
    }

    const row = demoDb.stockBalances.find(
      (b) => b.id === params.balanceId && b.organizationId === params.organizationId
    );
    if (!row) {
      throw { code: 'NOT_FOUND', message: 'Ligne de stock introuvable.', status: 404 } satisfies ApiError;
    }
    if (row.quantityAvailable + params.delta < 0 || row.quantityOnHand + params.delta < 0) {
      throw { code: 'NEGATIVE_STOCK', message: 'Ajustement refusé : le stock disponible ne peut pas devenir négatif.', status: 400 } satisfies ApiError;
    }

    const product = demoDb.products.find((p) => p.id === row.productId)!;
    const nowIso = new Date().toISOString();
    row.quantityOnHand += params.delta;
    row.quantityAvailable += params.delta;
    row.updatedAt = nowIso;

    demoDb.stockMovements.unshift({
      id: createUuid(),
      organizationId: params.organizationId,
      branchId: row.branchId,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      productId: row.productId,
      productName: product.name,
      sku: product.sku,
      movementType: params.delta >= 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
      quantityDelta: params.delta,
      balanceAfter: row.quantityOnHand,
      unitCost: product.costPrice,
      currency: product.currency,
      referenceType: 'ADJUSTMENT',
      referenceCode: `ADJ-${Date.now().toString().slice(-6)}`,
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    });

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-adj-${row.id.slice(0, 6)}`,
      organizationId: params.organizationId,
      branchId: row.branchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'STOCK_ADJUSTED',
      entity: 'StockBalance',
      entityId: product.sku,
      newState: `${row.quantityOnHand} u. (${params.delta > 0 ? `+${params.delta}` : params.delta})`,
      reason: params.reason.trim(),
      createdAt: nowIso,
    });

    return row;
  },

  async openCashSession(params: {
    organizationId: string;
    registerId: string;
    openingHTG: string;
    openingUSD: string;
    notes?: string;
  }): Promise<CashSession> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashSession>('/cash-sessions/open/', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }

    if (params.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }

    const rawHTG = (params.openingHTG || '0').trim();
    const rawUSD = (params.openingUSD || '0').trim();
    if (
      !isStrictFiniteNumeric(rawHTG) ||
      !isStrictFiniteNumeric(rawUSD) ||
      toDecimal(rawHTG).lt(0) ||
      toDecimal(rawUSD).lt(0)
    ) {
      throw { code: 'INVALID_AMOUNT', message: 'Les fonds initiaux doivent être positifs ou nuls.', status: 400 } satisfies ApiError;
    }

    const reg = demoDb.registers.find(
      (r) => r.id === params.registerId && r.organizationId === params.organizationId
    );
    if (!reg) {
      throw { code: 'NOT_FOUND', message: 'Caisse introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    if (reg.status === 'OPEN') {
      throw { code: 'ALREADY_OPEN', message: 'Cette caisse dispose déjà d’une session ouverte.', status: 409 } satisfies ApiError;
    }

    const branch = demoDb.branches.find((b) => b.id === reg.branchId);
    const nowIso = new Date().toISOString();
    const htg = toDecimal(rawHTG).toFixed(2);
    const usd = toDecimal(rawUSD).toFixed(2);

    const session: CashSession = {
      id: createUuid(),
      organizationId: params.organizationId,
      branchId: reg.branchId,
      branchName: branch?.name || 'Succursale',
      registerId: reg.id,
      registerName: reg.name,
      cashierName: state.currentUser.fullName,
      status: 'OPEN',
      openedAt: nowIso,
      openingBalances: { HTG: htg, USD: usd, EUR: '0.00', DOP: '0.00' },
      expectedBalances: { HTG: htg, USD: usd, EUR: '0.00', DOP: '0.00' },
      notes: params.notes,
    };

    demoDb.cashSessions.unshift(session);
    reg.status = 'OPEN';
    reg.activeSessionId = session.id;

    if (toDecimal(htg).gt(0)) {
      demoDb.cashMovements.unshift({
        id: createUuid(),
        organizationId: params.organizationId,
        branchId: reg.branchId,
        sessionId: session.id,
        registerName: reg.name,
        type: 'OPENING',
        currency: 'HTG',
        amount: htg,
        reason: params.notes || 'Fonds de caisse initial HTG',
        performedBy: state.currentUser.fullName,
        createdAt: nowIso,
      });
    }
    if (toDecimal(usd).gt(0)) {
      demoDb.cashMovements.unshift({
        id: createUuid(),
        organizationId: params.organizationId,
        branchId: reg.branchId,
        sessionId: session.id,
        registerName: reg.name,
        type: 'OPENING',
        currency: 'USD',
        amount: usd,
        reason: params.notes || 'Fonds de caisse initial USD',
        performedBy: state.currentUser.fullName,
        createdAt: nowIso,
      });
    }

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-open-${session.id.slice(0, 6)}`,
      organizationId: params.organizationId,
      branchId: reg.branchId,
      branchName: branch?.name,
      deviceId: reg.deviceId,
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'CASH_SESSION_OPENED',
      entity: 'CashSession',
      entityId: reg.code,
      newState: `HTG ${htg} / USD ${usd}`,
      createdAt: nowIso,
    });

    return session;
  },

  async closeCashSession(params: {
    sessionId: string;
    countedHTG: string;
    countedUSD: string;
    notes?: string;
  }): Promise<CashSession> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashSession>(`/cash-sessions/${encodeURIComponent(params.sessionId)}/close/`, {
        method: 'POST',
        body: JSON.stringify(params),
      });
    }

    const session = demoDb.cashSessions.find(
      (s) => s.id === params.sessionId && s.organizationId === state.activeOrganizationId
    );
    if (!session) {
      throw { code: 'NOT_FOUND', message: 'Session introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    if (session.status === 'CLOSED') {
      throw { code: 'ALREADY_CLOSED', message: 'Cette session de caisse est déjà clôturée.', status: 409 } satisfies ApiError;
    }

    const rawHTG = params.countedHTG.trim();
    const rawUSD = params.countedUSD.trim();
    if (
      !isStrictFiniteNumeric(rawHTG) ||
      !isStrictFiniteNumeric(rawUSD) ||
      toDecimal(rawHTG).lt(0) ||
      toDecimal(rawUSD).lt(0)
    ) {
      throw { code: 'INVALID_AMOUNT', message: 'Le comptage physique ne peut pas être négatif ou invalide.', status: 400 } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    const countedHTGFixed = toDecimal(rawHTG).toFixed(2);
    const countedUSDFixed = toDecimal(rawUSD).toFixed(2);

    session.status = 'CLOSED';
    session.closedAt = nowIso;
    session.countedBalances = {
      HTG: countedHTGFixed,
      USD: countedUSDFixed,
      EUR: session.expectedBalances.EUR,
      DOP: session.expectedBalances.DOP,
    };
    session.variance = {
      HTG: subMoney(countedHTGFixed, session.expectedBalances.HTG),
      USD: subMoney(countedUSDFixed, session.expectedBalances.USD),
      EUR: '0.00',
      DOP: '0.00',
    };
    session.notes = params.notes;

    const reg = demoDb.registers.find((r) => r.id === session.registerId);
    if (reg) {
      reg.status = 'CLOSED';
      reg.activeSessionId = undefined;
    }

    demoDb.cashMovements.unshift({
      id: createUuid(),
      organizationId: session.organizationId,
      branchId: session.branchId,
      sessionId: session.id,
      registerName: session.registerName,
      type: 'CLOSING',
      currency: 'HTG',
      amount: countedHTGFixed,
      reason: params.notes || 'Clôture et comptage physique Z-Report',
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    });

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-close-${session.id.slice(0, 6)}`,
      organizationId: session.organizationId,
      branchId: session.branchId,
      branchName: session.branchName,
      deviceId: reg?.deviceId || 'POS-WEB',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'CASH_SESSION_CLOSED',
      entity: 'CashSession',
      entityId: session.registerName,
      newState: `HTG ${countedHTGFixed} (écart ${session.variance.HTG}) / USD ${countedUSDFixed}`,
      createdAt: nowIso,
    });

    return session;
  },

  async synchronizeOutbox(organizationId: string): Promise<{ syncedCount: number }> {
    const state = useAppStore.getState();
    if (!state.isOnline) {
      throw {
        code: 'OFFLINE',
        message: 'Impossible de synchroniser : le serveur central Django est hors ligne.',
        status: 503,
      } satisfies ApiError;
    }

    const events = await offlineDb.getOutboxEvents(organizationId);
    const pending = events.filter(
      (e) => e.status === 'WAITING_SYNC' || e.status === 'LOCALLY_RECORDED'
    );

    if (state.apiMode !== 'demo' && pending.length > 0) {
      await djangoFetch('/sync/push/', {
        method: 'POST',
        body: JSON.stringify({ organizationId, events: pending }),
      });
    }

    const nowIso = new Date().toISOString();
    for (const evt of pending) {
      await offlineDb.updateOutboxEvent({
        ...evt,
        status: 'SYNCHRONIZED',
        lastAttemptAt: nowIso,
      });
      if (evt.entityType === 'SALE') {
        const sale = demoDb.sales.find((s) => s.id === evt.entityId);
        if (sale) sale.syncStatus = 'SYNCHRONIZED';
        const localSales = await offlineDb.getLocalSales(organizationId);
        const localMatch = localSales.find((s) => s.id === evt.entityId);
        if (localMatch) {
          await offlineDb.saveLocalSale({ ...localMatch, syncStatus: 'SYNCHRONIZED' });
        }
      }
      if (evt.entityType === 'REFUND') {
        const refund = demoDb.refunds.find((r) => r.id === evt.entityId);
        if (refund) refund.syncStatus = 'SYNCHRONIZED';
      }
    }

    state.setPendingOutboxCount(0);
    state.setLastSyncAt(nowIso);
    return { syncedCount: pending.length };
  },

  async resolveConflict(conflictId: string, resolution: 'RESOLVED_CENTRAL' | 'RESOLVED_EDGE'): Promise<void> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch(`/sync/conflicts/${encodeURIComponent(conflictId)}/resolve/`, {
        method: 'POST',
        body: JSON.stringify({ resolution }),
      });
      return;
    }
    const c = demoDb.conflicts.find(
      (x) => x.id === conflictId && x.organizationId === state.activeOrganizationId
    );
    if (!c) {
      throw { code: 'NOT_FOUND', message: 'Conflit introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    c.status = resolution;
  },

  async markNotificationRead(id: string): Promise<void> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch(`/notifications/${encodeURIComponent(id)}/read/`, { method: 'POST' });
      return;
    }
    const n = demoDb.notifications.find(
      (x) => x.id === id && x.organizationId === state.activeOrganizationId
    );
    if (n) n.read = true;
  },

  async createOrganization(input: {
    code: string;
    name: string;
    legalName?: string;
    taxId?: string;
    baseCurrency: CurrencyCode;
    country?: string;
    defaultTaxRate?: string;
    address?: string;
    phone?: string;
    email?: string;
    initialBranchName?: string;
    initialBranchCity?: string;
  }): Promise<Organization & { defaultBranchId?: string; defaultRegisterId?: string }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Organization & { defaultBranchId?: string; defaultRegisterId?: string }>(
        '/organizations/',
        {
          method: 'POST',
          body: JSON.stringify(input),
        }
      );
    }

    if (
      state.currentUser.roleCode !== 'SUPER_ADMIN' &&
      !state.hasPermission('settings.manage')
    ) {
      throw {
        code: 'FORBIDDEN',
        message: 'Permission settings.manage requise pour créer une entreprise.',
        status: 403,
      } satisfies ApiError;
    }

    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw {
        code: 'VALIDATION_ERROR',
        message: 'Le code et le nom de l’entreprise sont obligatoires.',
        status: 400,
      } satisfies ApiError;
    }
    if (demoDb.organizations.some((o) => o.code.toLowerCase() === code.toLowerCase())) {
      throw {
        code: 'DUPLICATE_CODE',
        message: `Le code entreprise "${code}" existe déjà.`,
        status: 409,
      } satisfies ApiError;
    }

    const taxRate = input.defaultTaxRate?.trim() || '10.00';
    if (!isStrictFiniteNumeric(taxRate) || toDecimal(taxRate).lt(0)) {
      throw { code: 'INVALID_TAX', message: 'Taux de taxe invalide.', status: 400 } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    const orgId = `org-${code.toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const newOrg: Organization = {
      id: orgId,
      code,
      name,
      legalName: input.legalName?.trim() || name,
      taxId: input.taxId?.trim() || '',
      baseCurrency: input.baseCurrency,
      supportedCurrencies: ['HTG', 'USD', 'EUR', 'DOP'],
      timezone: 'America/Port-au-Prince',
      country: (input.country || 'HT').trim().toUpperCase(),
      defaultTaxRate: toDecimal(taxRate).toFixed(2),
      address: input.address?.trim() || 'Port-au-Prince, Haïti',
      phone: input.phone?.trim() || '',
      email: input.email?.trim() || '',
      isActive: true,
    };
    demoDb.organizations.push(newOrg);

    const branchId = `br-${code.toLowerCase()}-hq-${Date.now().toString().slice(-3)}`;
    const branchCity = input.initialBranchCity?.trim() || 'Port-au-Prince';
    const branchName = input.initialBranchName?.trim() || `${name} — Siège`;
    const newBranch: Branch = {
      id: branchId,
      organizationId: orgId,
      code: `${code.slice(0, 4)}-HQ`,
      name: branchName,
      city: branchCity,
      address: newOrg.address,
      phone: newOrg.phone,
      managerName: state.currentUser.fullName,
      isMain: true,
      isActive: true,
    };
    demoDb.branches.push(newBranch);

    const whId = `wh-${code.toLowerCase()}-01-${Date.now().toString().slice(-3)}`;
    demoDb.warehouses.push({
      id: whId,
      organizationId: orgId,
      branchId,
      code: `${code.slice(0, 4)}-WH1`,
      name: `Surface de vente — ${branchCity}`,
      type: 'RETAIL_FLOOR',
      isActive: true,
    });

    const regId = `reg-${code.toLowerCase()}-01-${Date.now().toString().slice(-3)}`;
    const deviceId = `POS-${code.slice(0, 4)}-01`;
    demoDb.registers.push({
      id: regId,
      organizationId: orgId,
      branchId,
      code: `${code.slice(0, 4)}-C01`,
      name: 'Caisse 01 — Comptoir Principal',
      status: 'CLOSED',
      deviceId,
    });

    demoDb.devices.push({
      id: `dev-${code.toLowerCase()}-01`,
      organizationId: orgId,
      branchId,
      code: deviceId,
      name: 'Terminal Principal #1',
      type: 'POS_TERMINAL',
      osVersion: 'Android 14 POS',
      lastHeartbeatAt: nowIso,
      syncCursor: 1,
      status: 'ONLINE',
    });

    demoDb.categories.push({
      id: `cat-${code.toLowerCase()}-gen`,
      organizationId: orgId,
      code: 'GEN',
      name: 'Général',
      productCount: 0,
    });
    demoDb.brands.push({
      id: `brd-${code.toLowerCase()}-std`,
      organizationId: orgId,
      name: name,
      country: newOrg.country,
      productCount: 0,
    });

    demoDb.exchangeRates.push(
      {
        id: createUuid(),
        organizationId: orgId,
        fromCurrency: 'USD',
        toCurrency: 'HTG',
        rate: '132.5000',
        effectiveFrom: nowIso,
        source: 'BRH_REFERENCE',
        updatedBy: state.currentUser.fullName,
        isActive: true,
      },
      {
        id: createUuid(),
        organizationId: orgId,
        fromCurrency: 'EUR',
        toCurrency: 'HTG',
        rate: '141.8000',
        effectiveFrom: nowIso,
        source: 'BRH_REFERENCE',
        updatedBy: state.currentUser.fullName,
        isActive: true,
      },
      {
        id: createUuid(),
        organizationId: orgId,
        fromCurrency: 'DOP',
        toCurrency: 'HTG',
        rate: '2.2100',
        effectiveFrom: nowIso,
        source: 'BRH_REFERENCE',
        updatedBy: state.currentUser.fullName,
        isActive: true,
      }
    );

    const baseChart: Array<{ code: string; name: string; cls: AccountingAccount['accountClass'] }> = [
      { code: '5711', name: 'Caisse Principale', cls: 'ASSET' },
      { code: '4110', name: 'Clients & Créances', cls: 'ASSET' },
      { code: '7010', name: 'Ventes de Marchandises', cls: 'REVENUE' },
      { code: '4457', name: 'Taxes Collectées', cls: 'LIABILITY' },
      { code: '6010', name: 'Achats & Frais Généraux', cls: 'EXPENSE' },
    ];
    for (const acct of baseChart) {
      demoDb.accounts.push({
        id: createUuid(),
        organizationId: orgId,
        code: acct.code,
        name: acct.name,
        accountClass: acct.cls,
        currency: newOrg.baseCurrency,
        balance: '0.00',
      });
    }

    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-org-${orgId.slice(0, 8)}`,
      organizationId: orgId,
      branchId,
      branchName,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'ORGANIZATION_CREATED',
      entity: 'Organization',
      entityId: newOrg.code,
      newState: `${newOrg.name} (${newOrg.baseCurrency})`,
      createdAt: nowIso,
    });

    return {
      ...newOrg,
      defaultBranchId: branchId,
      defaultRegisterId: regId,
    };
  },

  async createBranch(input: {
    organizationId: string;
    code: string;
    name: string;
    city: string;
    address?: string;
    phone?: string;
    managerName?: string;
    isMain?: boolean;
  }): Promise<Branch> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Branch>('/branches/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const city = input.city.trim();
    if (!code || !name || !city) {
      throw { code: 'VALIDATION_ERROR', message: 'Code, nom et ville requis.', status: 400 } satisfies ApiError;
    }
    if (
      demoDb.branches.some(
        (b) => b.organizationId === input.organizationId && b.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_CODE', message: `Le code succursale "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const nowIso = new Date().toISOString();
    const branchId = createUuid();
    const branch: Branch = {
      id: branchId,
      organizationId: input.organizationId,
      code,
      name,
      city,
      address: input.address?.trim() || '',
      phone: input.phone?.trim() || '',
      managerName: input.managerName?.trim() || state.currentUser.fullName,
      isMain: Boolean(input.isMain),
      isActive: true,
    };
    demoDb.branches.push(branch);
    demoDb.warehouses.push({
      id: createUuid(),
      organizationId: input.organizationId,
      branchId,
      code: `${code.slice(0, 6)}-WH`,
      name: `Surface de vente — ${name}`,
      type: 'RETAIL_FLOOR',
      isActive: true,
    });
    demoDb.registers.push({
      id: createUuid(),
      organizationId: input.organizationId,
      branchId,
      code: `${code.slice(0, 6)}-C01`,
      name: `Caisse 01 — ${name}`,
      status: 'CLOSED',
      deviceId: `POS-${code.slice(0, 6)}-01`,
    });
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-br-${branchId.slice(0, 8)}`,
      organizationId: input.organizationId,
      branchId,
      branchName: name,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'BRANCH_CREATED',
      entity: 'Branch',
      entityId: code,
      newState: `${name} (${city})`,
      createdAt: nowIso,
    });
    return branch;
  },

  async createCategory(input: {
    organizationId: string;
    code: string;
    name: string;
    parentId?: string;
  }): Promise<Category> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Category>('/categories/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Code et nom de catégorie requis.', status: 400 } satisfies ApiError;
    }
    if (
      demoDb.categories.some(
        (c) =>
          c.organizationId === input.organizationId &&
          (c.code.toLowerCase() === code.toLowerCase() || c.name.toLowerCase() === name.toLowerCase())
      )
    ) {
      throw { code: 'DUPLICATE_CATEGORY', message: `La catégorie "${name}" (${code}) existe déjà.`, status: 409 } satisfies ApiError;
    }
    const cat: Category = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      parentId: input.parentId || undefined,
      productCount: 0,
    };
    demoDb.categories.push(cat);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-cat-${cat.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'CATEGORY_CREATED',
      entity: 'Category',
      entityId: cat.code,
      newState: cat.name,
      createdAt: new Date().toISOString(),
    });
    return cat;
  },

  async createBrand(input: {
    organizationId: string;
    name: string;
    country: string;
  }): Promise<Brand> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Brand>('/brands/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const name = input.name.trim();
    const country = input.country.trim();
    if (!name || !country) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom de marque et pays requis.', status: 400 } satisfies ApiError;
    }
    if (
      demoDb.brands.some(
        (b) => b.organizationId === input.organizationId && b.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_BRAND', message: `La marque "${name}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const brand: Brand = {
      id: createUuid(),
      organizationId: input.organizationId,
      name,
      country,
      productCount: 0,
    };
    demoDb.brands.push(brand);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-brd-${brand.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'BRAND_CREATED',
      entity: 'Brand',
      entityId: brand.name,
      newState: `${brand.name} (${brand.country})`,
      createdAt: new Date().toISOString(),
    });
    return brand;
  },

  async createPromotion(input: {
    organizationId: string;
    code: string;
    name: string;
    type: 'PERCENTAGE' | 'FIXED_AMOUNT';
    value: string;
    minSubtotal: string;
    currency: CurrencyCode;
    validFrom: string;
    validTo: string;
  }): Promise<Promotion> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Promotion>('/promotions/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name || !isStrictFiniteNumeric(input.value) || toDecimal(input.value).lte(0)) {
      throw { code: 'VALIDATION_ERROR', message: 'Code, libellé et valeur positive requis.', status: 400 } satisfies ApiError;
    }
    if (input.type === 'PERCENTAGE' && toDecimal(input.value).gt(90)) {
      throw { code: 'VALIDATION_ERROR', message: 'Une remise en pourcentage ne peut dépasser 90%.', status: 400 } satisfies ApiError;
    }
    if (
      demoDb.promotions.some(
        (p) => p.organizationId === input.organizationId && p.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_PROMO', message: `Le code promo "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const promo: Promotion = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      type: input.type,
      value: toDecimal(input.value).toFixed(2),
      minSubtotal: isStrictFiniteNumeric(input.minSubtotal) ? toDecimal(input.minSubtotal).toFixed(2) : '0.00',
      currency: input.currency,
      validFrom: input.validFrom,
      validTo: input.validTo,
      isActive: true,
    };
    demoDb.promotions.unshift(promo);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-prm-${promo.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'PROMOTION_CREATED',
      entity: 'Promotion',
      entityId: promo.code,
      newState: `${promo.name} (${promo.value})`,
      createdAt: new Date().toISOString(),
    });
    return promo;
  },

  async createCustomer(input: {
    organizationId: string;
    code?: string;
    name: string;
    type: Customer['type'];
    phone: string;
    email?: string;
    address?: string;
    creditLimit: string;
    currency: CurrencyCode;
    taxId?: string;
  }): Promise<Customer> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Customer>('/customers/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const name = input.name.trim();
    const phone = input.phone.trim();
    if (!name || !phone) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom et téléphone du client requis.', status: 400 } satisfies ApiError;
    }
    if (!isStrictFiniteNumeric(input.creditLimit) || toDecimal(input.creditLimit).lt(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Plafond de crédit invalide.', status: 400 } satisfies ApiError;
    }
    const code = (input.code?.trim() || `CLI-${String(demoDb.customers.length + 101).padStart(3, '0')}`).toUpperCase();
    if (
      demoDb.customers.some(
        (c) => c.organizationId === input.organizationId && c.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_CODE', message: `Le code client "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const cust: Customer = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      type: input.type,
      phone,
      email: input.email?.trim() || '',
      address: input.address?.trim() || '',
      taxId: input.taxId?.trim() || undefined,
      creditLimit: toDecimal(input.creditLimit).toFixed(2),
      currentBalance: '0.00',
      currency: input.currency,
      loyaltyPoints: 0,
      lastPurchaseAt: undefined,
      isActive: true,
    };
    demoDb.customers.unshift(cust);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-cust-${cust.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'CUSTOMER_CREATED',
      entity: 'Customer',
      entityId: cust.code,
      newState: `${cust.name} (${cust.type})`,
      createdAt: new Date().toISOString(),
    });
    return cust;
  },

  async createSupplier(input: {
    organizationId: string;
    code: string;
    name: string;
    contactPerson: string;
    phone: string;
    email?: string;
    country: string;
    currency: CurrencyCode;
    paymentTermsDays: number;
  }): Promise<Supplier> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Supplier>('/suppliers/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Code et raison sociale fournisseur requis.', status: 400 } satisfies ApiError;
    }
    if (
      demoDb.suppliers.some(
        (s) => s.organizationId === input.organizationId && s.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_CODE', message: `Le code fournisseur "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const sup: Supplier = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      contactPerson: input.contactPerson.trim(),
      phone: input.phone.trim(),
      email: input.email?.trim() || '',
      country: input.country.trim(),
      currency: input.currency,
      paymentTermsDays: Math.max(0, Number(input.paymentTermsDays) || 30),
      currentBalance: '0.00',
      isActive: true,
    };
    demoDb.suppliers.unshift(sup);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-sup-${sup.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'SUPPLIER_CREATED',
      entity: 'Supplier',
      entityId: sup.code,
      newState: `${sup.name} (${sup.country})`,
      createdAt: new Date().toISOString(),
    });
    return sup;
  },

  async createPurchaseOrder(input: {
    organizationId: string;
    branchId: string;
    warehouseId: string;
    supplierId: string;
    currency: CurrencyCode;
    totalAmount: string;
    expectedDate: string;
    itemsCount: number;
  }): Promise<PurchaseOrder> {
    const state = useAppStore.getState();
    const supplier = demoDb.suppliers.find((s) => s.id === input.supplierId);
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder>('/purchase-orders/', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          supplierName: supplier?.name || input.supplierId,
        }),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!supplier || supplier.organizationId !== input.organizationId) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur introuvable.', status: 404 } satisfies ApiError;
    }
    if (!isStrictFiniteNumeric(input.totalAmount) || toDecimal(input.totalAmount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Montant du bon de commande invalide.', status: 400 } satisfies ApiError;
    }
    const nowIso = new Date().toISOString();
    const po: PurchaseOrder = {
      id: createUuid(),
      poNumber: `BC-2026-${String(demoDb.purchaseOrders.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      branchId: input.branchId,
      warehouseId: input.warehouseId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      currency: input.currency,
      totalAmount: toDecimal(input.totalAmount).toFixed(2),
      status: 'PENDING_APPROVAL',
      expectedDate: input.expectedDate,
      itemsCount: Math.max(1, Number(input.itemsCount) || 1),
      createdBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    demoDb.purchaseOrders.unshift(po);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-po-${po.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: input.branchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'PURCHASE_ORDER_CREATED',
      entity: 'PurchaseOrder',
      entityId: po.poNumber,
      newState: `${po.supplierName} (${po.totalAmount} ${po.currency})`,
      createdAt: nowIso,
    });
    return po;
  },

  async createStockTransfer(input: {
    organizationId: string;
    fromWarehouseName: string;
    toWarehouseName: string;
    itemsCount: number;
    totalUnits: number;
  }): Promise<StockTransfer> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<StockTransfer>('/stock-transfers/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (input.fromWarehouseName === input.toWarehouseName) {
      throw { code: 'VALIDATION_ERROR', message: 'L’entrepôt source et destination doivent être différents.', status: 400 } satisfies ApiError;
    }
    if (!Number.isInteger(input.totalUnits) || input.totalUnits <= 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Le nombre d’unités doit être positif.', status: 400 } satisfies ApiError;
    }
    const nowIso = new Date().toISOString();
    const tr: StockTransfer = {
      id: createUuid(),
      transferNumber: `TRF-2026-${String(demoDb.transfers.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      fromWarehouseName: input.fromWarehouseName,
      toWarehouseName: input.toWarehouseName,
      itemsCount: Math.max(1, input.itemsCount),
      totalUnits: input.totalUnits,
      status: 'IN_TRANSIT',
      initiatedBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    demoDb.transfers.unshift(tr);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-trf-${tr.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'STOCK_TRANSFER_CREATED',
      entity: 'StockTransfer',
      entityId: tr.transferNumber,
      newState: `${tr.fromWarehouseName} → ${tr.toWarehouseName} (${tr.totalUnits} u.)`,
      createdAt: nowIso,
    });
    return tr;
  },

  async createInventoryCount(input: {
    organizationId: string;
    warehouseName: string;
    scope: string;
    itemsCounted: number;
    varianceUnits: number;
  }): Promise<InventoryCount> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<InventoryCount>('/inventory-counts/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!input.warehouseName.trim() || !input.scope.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Entrepôt et périmètre requis.', status: 400 } satisfies ApiError;
    }
    const nowIso = new Date().toISOString();
    const cnt: InventoryCount = {
      id: createUuid(),
      countNumber: `INV-2026-${String(demoDb.counts.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      warehouseName: input.warehouseName.trim(),
      scope: input.scope.trim(),
      itemsCounted: Math.max(0, Number(input.itemsCounted) || 0),
      varianceUnits: Number(input.varianceUnits) || 0,
      status: 'PENDING_RECONCILIATION',
      countedBy: state.currentUser.fullName,
      startedAt: nowIso,
    };
    demoDb.counts.unshift(cnt);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-cnt-${cnt.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'INVENTORY_COUNT_CREATED',
      entity: 'InventoryCount',
      entityId: cnt.countNumber,
      newState: `${cnt.warehouseName} — ${cnt.scope}`,
      createdAt: nowIso,
    });
    return cnt;
  },

  async createExpense(input: {
    organizationId: string;
    branchId: string;
    branchName: string;
    category: string;
    description: string;
    supplierName?: string;
    currency: CurrencyCode;
    amount: string;
    expenseDate: string;
  }): Promise<ExpenseRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExpenseRecord>('/expenses/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!input.description.trim() || !isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'VALIDATION_ERROR', message: 'Libellé et montant positif requis.', status: 400 } satisfies ApiError;
    }
    const org = demoDb.organizations.find((o) => o.id === input.organizationId);
    const rates = demoDb.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const baseAmount = org
      ? convertCurrency(input.amount, input.currency, org.baseCurrency, rates).convertedAmount
      : toDecimal(input.amount).toFixed(2);
    const nowIso = new Date().toISOString();
    const exp: ExpenseRecord = {
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: input.branchId,
      branchName: input.branchName,
      reference: `DEP-2026-${String(demoDb.expenses.length + 101).padStart(4, '0')}`,
      category: input.category.trim(),
      description: input.description.trim(),
      supplierName: input.supplierName?.trim() || undefined,
      currency: input.currency,
      amount: toDecimal(input.amount).toFixed(2),
      baseAmount,
      status: 'APPROVED',
      recordedBy: state.currentUser.fullName,
      expenseDate: input.expenseDate,
    };
    demoDb.expenses.unshift(exp);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-exp-${exp.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: input.branchId,
      branchName: input.branchName,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'EXPENSE_CREATED',
      entity: 'ExpenseRecord',
      entityId: exp.reference,
      newState: `${exp.description} (${exp.amount} ${exp.currency})`,
      createdAt: nowIso,
    });
    return exp;
  },

  getDemoLoginProfiles(): User[] {
    if (useAppStore.getState().apiMode !== 'demo') return [];
    return demoDb.users.filter((u) => u.isActive);
  },

  async createUser(input: {
    organizationId: string;
    fullName: string;
    email: string;
    roleCode: RoleCode;
    branchIds: string[];
    defaultBranchId?: string;
    mfaEnabled?: boolean;
    invitationMode: 'INVITE' | 'PASSWORD';
    password?: string;
  }): Promise<User & { invitationStatus?: 'INVITED' | 'ACTIVE'; inviteToken?: string }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<User & { invitationStatus?: 'INVITED' | 'ACTIVE'; inviteToken?: string }>('/users/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!state.currentUser.permissions.includes('admin.users')) {
      throw { code: 'FORBIDDEN', message: 'Permission admin.users requise.', status: 403 } satisfies ApiError;
    }
    if (input.roleCode === 'SUPER_ADMIN' && state.currentUser.roleCode !== 'SUPER_ADMIN') {
      throw {
        code: 'FORBIDDEN',
        message: 'Seul un Super Administrateur peut créer un compte Super Administrateur.',
        status: 403,
      } satisfies ApiError;
    }

    const fullName = input.fullName.trim();
    const email = input.email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!fullName || !emailRegex.test(email)) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom complet et adresse e-mail valide requis.', status: 400 } satisfies ApiError;
    }
    if (!(input.roleCode in ROLE_PERMISSION_MAP)) {
      throw { code: 'INVALID_ROLE', message: 'Rôle RBAC inconnu.', status: 400 } satisfies ApiError;
    }
    if (demoDb.users.some((u) => u.email.toLowerCase() === email)) {
      throw { code: 'DUPLICATE_EMAIL', message: `Un compte avec l’adresse "${email}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    if (input.invitationMode === 'PASSWORD' && (!input.password || input.password.length < 8)) {
      throw {
        code: 'VALIDATION_ERROR',
        message: 'Le mot de passe initial doit contenir au moins 8 caractères.',
        status: 400,
      } satisfies ApiError;
    }

    const orgBranches = demoDb.branches.filter((b) => b.organizationId === input.organizationId);
    let validBranches = input.branchIds.filter((id) => orgBranches.some((b) => b.id === id));
    if (validBranches.length === 0 && orgBranches.length > 0) {
      validBranches = [orgBranches[0].id];
    }
    const defaultBranchId =
      input.defaultBranchId && validBranches.includes(input.defaultBranchId)
        ? input.defaultBranchId
        : validBranches[0] || '';

    const roleLabels: Record<RoleCode, string> = {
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

    const userId = createUuid();
    const nowIso = new Date().toISOString();
    const created: User = {
      id: userId,
      organizationId: input.organizationId,
      branchIds: validBranches,
      defaultBranchId,
      fullName,
      email,
      roleCode: input.roleCode,
      roleName: roleLabels[input.roleCode],
      permissions: ROLE_PERMISSION_MAP[input.roleCode],
      mfaEnabled: Boolean(input.mfaEnabled),
      isActive: true,
      lastLoginAt: nowIso,
    };

    demoDb.users.unshift(created);
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-usr-${userId.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: defaultBranchId || undefined,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: input.invitationMode === 'INVITE' ? 'USER_INVITED' : 'USER_CREATED',
      entity: 'User',
      entityId: created.email,
      newState: `${created.fullName} (${created.roleCode})`,
      createdAt: nowIso,
    });

    if (input.invitationMode === 'INVITE') {
      return {
        ...created,
        invitationStatus: 'INVITED',
        inviteToken: `inv-${userId.slice(0, 8)}-${createUuid().slice(0, 8)}`,
      };
    }
    return {
      ...created,
      invitationStatus: 'ACTIVE',
    };
  },

  async toggleUserStatus(input: {
    organizationId: string;
    userId: string;
    isActive: boolean;
  }): Promise<User> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<User>(`/users/${encodeURIComponent(input.userId)}/`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: input.isActive }),
      });
    }
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    if (!state.currentUser.permissions.includes('admin.users')) {
      throw { code: 'FORBIDDEN', message: 'Permission admin.users requise.', status: 403 } satisfies ApiError;
    }
    if (!input.isActive && input.userId === state.currentUser.id) {
      throw { code: 'SELF_LOCKOUT', message: 'Vous ne pouvez pas désactiver votre propre compte.', status: 400 } satisfies ApiError;
    }
    const target = demoDb.users.find((u) => u.id === input.userId && u.organizationId === input.organizationId);
    if (!target) {
      throw { code: 'NOT_FOUND', message: 'Utilisateur introuvable.', status: 404 } satisfies ApiError;
    }
    target.isActive = input.isActive;
    demoDb.auditLogs.unshift({
      id: createUuid(),
      correlationId: `corr-usr-${target.id.slice(0, 6)}`,
      organizationId: input.organizationId,
      branchId: state.activeBranchId,
      deviceId: 'BO-ADMIN',
      userId: state.currentUser.id,
      userName: state.currentUser.fullName,
      action: 'USER_UPDATED',
      entity: 'User',
      entityId: target.email,
      newState: `active=${target.isActive}`,
      createdAt: new Date().toISOString(),
    });
    return { ...target };
  },

  async acceptInvite(input: {
    inviteToken: string;
    password: string;
  }): Promise<{ user: User; token: string | null }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<{ user: User; token: string }>('/auth/accept-invite/', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(input),
      });
    }
    if (!input.inviteToken.startsWith('inv-') || input.password.length < 8) {
      throw {
        code: 'INVALID_TOKEN',
        message: 'Jeton d’invitation invalide ou mot de passe trop court (min. 8 caractères).',
        status: 400,
      } satisfies ApiError;
    }
    const prefix = input.inviteToken.split('-')[1] || '';
    const matched = demoDb.users.find((u) => u.id.startsWith(prefix) && u.isActive);
    if (!matched) {
      throw { code: 'EXPIRED_TOKEN', message: 'Invitation introuvable ou expirée.', status: 400 } satisfies ApiError;
    }
    return { user: matched, token: null };
  },
};

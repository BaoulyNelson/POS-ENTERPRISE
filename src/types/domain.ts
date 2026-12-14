export type SupportedLanguage = 'fr' | 'ht' | 'es' | 'en';
export type CurrencyCode = 'HTG' | 'USD' | 'EUR' | 'DOP';
export type ApiMode = 'demo' | 'django' | 'edge';

export type RoleCode =
  | 'SUPER_ADMIN'
  | 'COMPANY_ADMIN'
  | 'BRANCH_MANAGER'
  | 'SALES_MANAGER'
  | 'CASHIER'
  | 'INVENTORY_MANAGER'
  | 'PURCHASING_MANAGER'
  | 'ACCOUNTANT'
  | 'AUDITOR';

export type PermissionCode =
  | 'dashboard.view'
  | 'pos.operate'
  | 'pos.discount'
  | 'pos.price_override'
  | 'sales.view'
  | 'sales.refund'
  | 'sales.export'
  | 'catalog.view'
  | 'catalog.manage'
  | 'pricing.manage'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'purchasing.view'
  | 'purchasing.manage'
  | 'purchasing.approve'
  | 'customers.view'
  | 'customers.credit'
  | 'cash.view'
  | 'cash.open_close'
  | 'accounting.view'
  | 'accounting.post'
  | 'reports.view'
  | 'reports.export'
  | 'admin.users'
  | 'admin.branches'
  | 'admin.audit'
  | 'sync.manage'
  | 'settings.manage';

export interface Organization {
  id: string;
  code: string;
  name: string;
  legalName: string;
  taxId: string;
  baseCurrency: CurrencyCode;
  supportedCurrencies: CurrencyCode[];
  timezone: string;
  country: string;
  defaultTaxRate: string; // Decimal string e.g. "10.00" (TCA)
  address: string;
  phone: string;
  email: string;
  isActive: boolean;
}

export interface Branch {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  managerName: string;
  isMain: boolean;
  isActive: boolean;
}

export interface Warehouse {
  id: string;
  organizationId: string;
  branchId: string;
  code: string;
  name: string;
  type: 'RETAIL_FLOOR' | 'BACKROOM' | 'CENTRAL_DEPOT';
  isActive: boolean;
}

export interface CashRegister {
  id: string;
  organizationId: string;
  branchId: string;
  code: string;
  name: string;
  status: 'OPEN' | 'CLOSED' | 'LOCKED';
  activeSessionId?: string;
  deviceId: string;
}

export interface Device {
  id: string;
  organizationId: string;
  branchId: string;
  code: string;
  name: string;
  type: 'POS_TERMINAL' | 'EDGE_SERVER' | 'TABLET_POS' | 'BACKOFFICE_PC';
  osVersion: string;
  lastHeartbeatAt: string;
  syncCursor: number;
  status: 'ONLINE' | 'OFFLINE' | 'SYNC_PENDING';
}

export interface User {
  id: string;
  organizationId: string;
  branchIds: string[];
  defaultBranchId: string;
  fullName: string;
  email: string;
  roleCode: RoleCode;
  roleName: string;
  permissions: PermissionCode[];
  mfaEnabled: boolean;
  avatarUrl?: string;
  isActive: boolean;
  lastLoginAt: string;
}

export interface Category {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  parentId?: string;
  productCount: number;
}

export interface Brand {
  id: string;
  organizationId: string;
  name: string;
  country: string;
  productCount: number;
}

export interface ProductVariant {
  id: string;
  sku: string;
  barcode: string;
  label: string;
  priceDelta: string; // Decimal string in org base currency
  costPrice: string;
}

export interface Product {
  id: string;
  organizationId: string;
  sku: string;
  barcode: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName: string;
  brandId: string;
  brandName: string;
  unitName: string;
  basePrice: string; // Decimal string in org baseCurrency
  costPrice: string; // Decimal string in org baseCurrency
  taxRate: string; // Decimal string e.g. "10.00"
  currency: CurrencyCode;
  minStock: number;
  maxStock: number;
  trackBatches: boolean;
  trackSerials: boolean;
  imageUrl?: string;
  variants: ProductVariant[];
  isActive: boolean;
  version: number;
}

export interface StockBalance {
  id: string;
  organizationId: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  variantId?: string;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  batchNumber?: string;
  expirationDate?: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'SALE_OUT'
  | 'REFUND_IN'
  | 'PURCHASE_IN'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'COUNT_RECONCILIATION';

export interface StockMovement {
  id: string;
  organizationId: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  sku: string;
  movementType: StockMovementType;
  quantityDelta: number;
  balanceAfter: number;
  unitCost: string;
  currency: CurrencyCode;
  referenceType: 'SALE' | 'REFUND' | 'PURCHASE_RECEIPT' | 'TRANSFER' | 'COUNT' | 'ADJUSTMENT';
  referenceCode: string;
  performedBy: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  type: 'RETAIL' | 'B2B' | 'VIP';
  phone: string;
  email: string;
  address: string;
  taxId?: string;
  creditLimit: string;
  currentBalance: string;
  currency: CurrencyCode;
  loyaltyPoints: number;
  lastPurchaseAt?: string;
  isActive: boolean;
}

export interface Supplier {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  country: string;
  currency: CurrencyCode;
  currentBalance: string;
  paymentTermsDays: number;
  isActive: boolean;
}

export type PaymentMethod = 'CASH' | 'CARD' | 'MONCASH' | 'NATCASH' | 'BANK_TRANSFER' | 'CUSTOMER_CREDIT';

export interface PaymentEntry {
  id: string;
  method: PaymentMethod;
  currency: CurrencyCode;
  amount: string; // Original payment currency amount
  exchangeRateToBase: string;
  baseAmount: string; // Converted to organization base currency
  reference?: string;
  paidAt: string;
}

export interface SaleItem {
  id: string;
  productId: string;
  variantId?: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: string;
  discountPercent: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
}

export type SyncStatusCode =
  | 'LOCALLY_RECORDED'
  | 'WAITING_SYNC'
  | 'SYNCHRONIZING'
  | 'SYNCHRONIZED'
  | 'CONFLICT'
  | 'REJECTED';

export interface Sale {
  id: string;
  idempotencyKey: string;
  receiptNumber: string;
  organizationId: string;
  branchId: string;
  branchName: string;
  registerId: string;
  registerName: string;
  cashierId: string;
  cashierName: string;
  customerId?: string;
  customerName: string;
  currency: CurrencyCode; // Transaction currency
  baseCurrency: CurrencyCode; // Org base currency
  exchangeRate: string; // Snapshot rate at sale time
  subtotal: string;
  totalDiscount: string;
  totalTax: string;
  grandTotal: string;
  baseGrandTotal: string; // Snapshot in org base currency
  paidAmount: string;
  changeDue: string;
  status: 'COMPLETED' | 'REFUNDED' | 'PARTIAL_REFUND' | 'VOIDED';
  syncStatus: SyncStatusCode;
  items: SaleItem[];
  payments: PaymentEntry[];
  createdAt: string;
}

export interface RefundRecord {
  id: string;
  refundNumber: string;
  saleId: string;
  receiptNumber: string;
  organizationId: string;
  branchId: string;
  customerName: string;
  currency: CurrencyCode;
  refundAmount: string;
  reason: string;
  processedBy: string;
  syncStatus: SyncStatusCode;
  createdAt: string;
}

export interface ExchangeRate {
  id: string;
  organizationId: string;
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  rate: string; // e.g. "132.5000" for USD -> HTG
  effectiveFrom: string;
  source: 'BRH_REFERENCE' | 'TREASURY_DESK' | 'MANUAL_OVERRIDE';
  updatedBy: string;
  isActive: boolean;
}

export interface CashSession {
  id: string;
  organizationId: string;
  branchId: string;
  branchName: string;
  registerId: string;
  registerName: string;
  cashierName: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt?: string;
  openingBalances: Record<CurrencyCode, string>;
  expectedBalances: Record<CurrencyCode, string>;
  countedBalances?: Record<CurrencyCode, string>;
  variance?: Record<CurrencyCode, string>;
  notes?: string;
}

export interface CashMovement {
  id: string;
  organizationId: string;
  branchId: string;
  sessionId: string;
  registerName: string;
  type: 'OPENING' | 'SALE_IN' | 'CASH_IN' | 'CASH_OUT' | 'REFUND_OUT' | 'TRANSFER' | 'CLOSING';
  currency: CurrencyCode;
  amount: string;
  reason: string;
  performedBy: string;
  createdAt: string;
}

export interface ExpenseRecord {
  id: string;
  organizationId: string;
  branchId: string;
  branchName: string;
  reference: string;
  category: string;
  description: string;
  supplierName?: string;
  currency: CurrencyCode;
  amount: string;
  baseAmount: string;
  status: 'APPROVED' | 'PENDING' | 'PAID';
  recordedBy: string;
  expenseDate: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  organizationId: string;
  branchId: string;
  warehouseId: string;
  supplierId: string;
  supplierName: string;
  currency: CurrencyCode;
  totalAmount: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'PARTIAL_RECEIVED' | 'RECEIVED' | 'CANCELLED';
  expectedDate: string;
  itemsCount: number;
  createdBy: string;
  createdAt: string;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  organizationId: string;
  fromWarehouseName: string;
  toWarehouseName: string;
  itemsCount: number;
  totalUnits: number;
  status: 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED';
  initiatedBy: string;
  createdAt: string;
}

export interface InventoryCount {
  id: string;
  countNumber: string;
  organizationId: string;
  warehouseName: string;
  scope: string;
  itemsCounted: number;
  varianceUnits: number;
  status: 'IN_PROGRESS' | 'PENDING_RECONCILIATION' | 'RECONCILED';
  countedBy: string;
  startedAt: string;
}

export interface AccountingAccount {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  accountClass: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  currency: CurrencyCode;
  balance: string;
}

export interface AccountingEntryLine {
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
}

export interface AccountingEntry {
  id: string;
  entryNumber: string;
  organizationId: string;
  journalCode: string;
  reference: string;
  description: string;
  currency: CurrencyCode;
  totalDebit: string;
  totalCredit: string;
  status: 'POSTED' | 'REVERSED';
  postedAt: string;
  postedBy: string;
  lines: AccountingEntryLine[];
}

export interface SyncOutboxEvent {
  id: string;
  eventUuid: string;
  sequenceNumber: number;
  organizationId: string;
  branchId: string;
  entityType: 'SALE' | 'REFUND' | 'STOCK_MOVEMENT' | 'CASH_MOVEMENT' | 'CUSTOMER' | 'PRODUCT';
  entityId: string;
  summary: string;
  amountLabel?: string;
  status: SyncStatusCode;
  retryCount: number;
  payload: Record<string, unknown>;
  createdAt: string;
  lastAttemptAt?: string;
  errorMessage?: string;
}

export interface SyncConflict {
  id: string;
  organizationId: string;
  entityType: 'PRODUCT' | 'STOCK_BALANCE' | 'CUSTOMER_CREDIT';
  entityId: string;
  entityLabel: string;
  edgeValue: string;
  centralValue: string;
  detectedAt: string;
  status: 'OPEN' | 'RESOLVED_CENTRAL' | 'RESOLVED_EDGE';
}

export interface AuditLog {
  id: string;
  correlationId: string;
  organizationId: string;
  branchId?: string;
  branchName?: string;
  deviceId: string;
  userId: string;
  userName: string;
  action: string;
  entity: string;
  entityId: string;
  previousState?: string;
  newState?: string;
  reason?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  organizationId: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  title: string;
  message: string;
  category: 'STOCK' | 'SYNC' | 'CASH' | 'PURCHASING' | 'SECURITY';
  read: boolean;
  createdAt: string;
  targetRoute?: string;
}

export interface HeldSale {
  id: string;
  organizationId: string;
  branchId: string;
  label: string;
  customerId?: string;
  customerName: string;
  currency: CurrencyCode;
  items: Array<{
    productId: string;
    variantId?: string;
    sku: string;
    name: string;
    quantity: number;
    unitPrice: string;
    discountPercent: string;
    taxRate: string;
  }>;
  createdAt: string;
}

export interface PriceList {
  id: string;
  organizationId: string;
  name: string;
  currency: CurrencyCode;
  targetSegment: 'RETAIL' | 'WHOLESALE' | 'VIP' | 'EXPORT';
  discountRule: string;
  itemCount: number;
  isActive: boolean;
}

export interface Promotion {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED_AMOUNT';
  value: string;
  minSubtotal: string;
  currency: CurrencyCode;
  validFrom: string;
  validTo: string;
  isActive: boolean;
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import '@/src/i18n';
import { AppShell } from '@/src/components/layout/AppShell';
import {
  BrandsPage,
  CategoriesPage,
  PricingPage,
  ProductCreatePage,
  ProductDetailPage,
  ProductsPage,
  PromotionsPage,
  VariantsPage,
} from '@/src/pages/CatalogPages';
import {
  AccountingPage,
  BankAccountsPage,
  CashClosingPage,
  CashManagementPage,
  CashOpeningPage,
  CashRegistersPage,
  CustomerCreditPage,
  CustomersPage,
  CustomerStatementPage,
  ExchangeRatesPage,
  ExpensesPage,
  InvoicesPage,
  MultiCurrencyPage,
  PaymentsPage,
} from '@/src/pages/CustomerFinancePages';
import { DashboardPage } from '@/src/pages/DashboardPage';
import { SupplierDetailPage, WarehouseDetailPage } from '@/src/pages/DetailPages';
import {
  GoodsReceivingPage,
  InventoryCountsPage,
  PurchaseOrdersPage,
  StockMovementsPage,
  StockOverviewPage,
  StockTransfersPage,
  SuppliersPage,
  WarehousesPage,
} from '@/src/pages/InventoryPurchasingPages';
import { LoginPage } from '@/src/pages/LoginPage';
import { PosTerminalPage } from '@/src/pages/PosTerminalPage';
import {
  AuditLogsPage,
  BranchesPage,
  DevicesPage,
  EmployeesPage,
  FinancialReportsPage,
  InventoryReportsPage,
  NotificationsPage,
  RolesPermissionsPage,
  SalesReportsPage,
  SettingsPage,
  SyncCenterPage,
} from '@/src/pages/ReportsAdminSyncPages';
import { RefundsPage, SaleDetailPage, SalesHistoryPage } from '@/src/pages/SalesPages';
import { useAppStore } from '@/src/store/useAppStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <AppShell />;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-lg p-6 space-y-4">
            <h1 className="text-lg font-bold text-red-700 dark:text-red-400">
              Erreur d’affichage détectée
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              Recharger l’application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoutes />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/pos" element={<PosTerminalPage />} />
              <Route path="/sales" element={<SalesHistoryPage />} />
              <Route path="/sales/:id" element={<SaleDetailPage />} />
              <Route path="/refunds" element={<RefundsPage />} />

              <Route path="/products" element={<ProductsPage />} />
              <Route path="/products/new" element={<ProductCreatePage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
              <Route path="/categories" element={<CategoriesPage />} />
              <Route path="/brands" element={<BrandsPage />} />
              <Route path="/variants" element={<VariantsPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/promotions" element={<PromotionsPage />} />

              <Route path="/inventory" element={<StockOverviewPage />} />
              <Route path="/inventory/movements" element={<StockMovementsPage />} />
              <Route path="/warehouses" element={<WarehousesPage />} />
              <Route path="/warehouses/:id" element={<WarehouseDetailPage />} />
              <Route path="/transfers" element={<StockTransfersPage />} />
              <Route path="/counts" element={<InventoryCountsPage />} />
              <Route path="/purchasing" element={<PurchaseOrdersPage />} />
              <Route path="/receiving" element={<GoodsReceivingPage />} />
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/suppliers/:id" element={<SupplierDetailPage />} />

              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/customers/:id" element={<CustomerStatementPage />} />
              <Route path="/customer-credit" element={<CustomerCreditPage />} />

              <Route path="/cash" element={<CashManagementPage />} />
              <Route path="/registers" element={<CashRegistersPage />} />
              <Route path="/cash/opening" element={<CashOpeningPage />} />
              <Route path="/cash/closing" element={<CashClosingPage />} />
              <Route path="/expenses" element={<ExpensesPage />} />
              <Route path="/payments" element={<PaymentsPage />} />
              <Route path="/invoices" element={<InvoicesPage />} />
              <Route path="/accounting" element={<AccountingPage />} />
              <Route path="/bank-accounts" element={<BankAccountsPage />} />
              <Route path="/multi-currency" element={<MultiCurrencyPage />} />
              <Route path="/exchange-rates" element={<ExchangeRatesPage />} />

              <Route path="/reports/financial" element={<FinancialReportsPage />} />
              <Route path="/reports/sales" element={<SalesReportsPage />} />
              <Route path="/reports/inventory" element={<InventoryReportsPage />} />

              <Route path="/employees" element={<EmployeesPage />} />
              <Route path="/roles" element={<RolesPermissionsPage />} />
              <Route path="/branches" element={<BranchesPage />} />
              <Route path="/devices" element={<DevicesPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/audit-logs" element={<AuditLogsPage />} />
              <Route path="/sync-center" element={<SyncCenterPage />} />
              <Route path="/settings" element={<SettingsPage />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

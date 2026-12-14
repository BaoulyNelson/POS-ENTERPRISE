import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CurrencyDisplay,
  CurrencySelector,
  KpiCard,
  PageHeader,
} from '@/src/components/ui/SharedWidgets';
import { apiClient } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import type { CurrencyCode } from '@/src/types/domain';
import {
  addMoney,
  convertCurrency,
  divMoney,
  formatMoney,
  formatNumber,
  mulMoney,
  subMoney,
  toDecimal,
} from '@/src/utils/money';

type PeriodFilter = 'today' | 'yesterday' | '7d' | '30d' | 'current_month' | 'previous_month' | 'custom';

const CHART_COLORS = ['#2563EB', '#0F172A', '#16A34A', '#D97706', '#64748B'];

export function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    activeOrganizationId,
    reportingCurrency,
    setReportingCurrency,
    language,
    theme,
    isOnline,
    pendingOutboxCount,
  } = useAppStore();

  const todayIso = new Date().toISOString().slice(0, 10);
  const monthStartIso = `${todayIso.slice(0, 7)}-01`;
  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [cashierFilter, setCashierFilter] = useState<string>('ALL');
  const [customStart, setCustomStart] = useState(monthStartIso);
  const [customEnd, setCustomEnd] = useState(todayIso);

  const { data: organizations = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const org = organizations.find((o) => o.id === activeOrganizationId);

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  const { data: sales = [] } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });
  const { data: expenses = [] } = useQuery({
    queryKey: ['expenses', activeOrganizationId],
    queryFn: () => apiClient.getExpenses(activeOrganizationId),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  const { data: cashSessions = [] } = useQuery({
    queryKey: ['cashSessions', activeOrganizationId],
    queryFn: () => apiClient.getCashSessions(activeOrganizationId),
  });

  const cashiers = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sales) map.set(s.cashierId, s.cashierName);
    return Array.from(map.entries());
  }, [sales]);

  const filteredSales = useMemo(() => {
    const now = new Date();
    const refNow = now.getTime();
    const dayMs = 86400000;
    const todayStr = now.toISOString().slice(0, 10);
    const yesterdayStr = new Date(refNow - dayMs).toISOString().slice(0, 10);
    const currentMonthStr = todayStr.slice(0, 7);
    const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prevMonthStr = prevMonthDate.toISOString().slice(0, 7);

    return sales.filter((s) => {
      if (s.status === 'VOIDED') return false;
      if (branchFilter !== 'ALL' && s.branchId !== branchFilter) return false;
      if (cashierFilter !== 'ALL' && s.cashierId !== cashierFilter) return false;

      const ts = new Date(s.createdAt).getTime();
      if (period === 'today') return s.createdAt.startsWith(todayStr);
      if (period === 'yesterday') return s.createdAt.startsWith(yesterdayStr);
      if (period === '7d') return refNow - ts <= 7 * dayMs && ts <= refNow;
      if (period === '30d') return refNow - ts <= 30 * dayMs && ts <= refNow;
      if (period === 'current_month') return s.createdAt.startsWith(currentMonthStr);
      if (period === 'previous_month') return s.createdAt.startsWith(prevMonthStr);
      if (period === 'custom') {
        const d = s.createdAt.slice(0, 10);
        return d >= customStart && d <= customEnd;
      }
      return true;
    });
  }, [sales, branchFilter, cashierFilter, period, customStart, customEnd]);

  const kpis = useMemo(() => {
    let grossSales = '0.00';
    let netSales = '0.00';
    let estCost = '0.00';

    for (const s of filteredSales) {
      grossSales = addMoney(
        grossSales,
        convertCurrency(s.grandTotal, s.currency, reportingCurrency, rates).convertedAmount
      );
      const netInTx = subMoney(s.subtotal, s.totalDiscount);
      netSales = addMoney(
        netSales,
        convertCurrency(netInTx, s.currency, reportingCurrency, rates).convertedAmount
      );
      for (const item of s.items) {
        const prod = products.find((p) => p.id === item.productId);
        if (prod) {
          const lineCost = mulMoney(prod.costPrice, item.quantity);
          estCost = addMoney(
            estCost,
            convertCurrency(lineCost, prod.currency, reportingCurrency, rates).convertedAmount
          );
        }
      }
    }

    const grossProfit = subMoney(netSales, estCost);
    const txCount = filteredSales.length;
    const avgTicket = txCount > 0 ? divMoney(grossSales, txCount, 2) : '0.00';

    const totalExpenses = expenses
      .filter((e) => branchFilter === 'ALL' || e.branchId === branchFilter)
      .reduce(
        (acc, e) =>
          addMoney(acc, convertCurrency(e.amount, e.currency, reportingCurrency, rates).convertedAmount),
        '0.00'
      );

    const receivables = customers.reduce(
      (acc, c) =>
        addMoney(acc, convertCurrency(c.currentBalance, c.currency, reportingCurrency, rates).convertedAmount),
      '0.00'
    );

    const stockValuation = balances
      .filter((b) => branchFilter === 'ALL' || b.branchId === branchFilter)
      .reduce((acc, b) => {
        const prod = products.find((p) => p.id === b.productId);
        if (!prod) return acc;
        const val = mulMoney(prod.costPrice, b.quantityOnHand);
        return addMoney(acc, convertCurrency(val, prod.currency, reportingCurrency, rates).convertedAmount);
      }, '0.00');

    return {
      grossSales,
      netSales,
      grossProfit,
      txCount,
      avgTicket,
      totalExpenses,
      receivables,
      stockValuation,
    };
  }, [filteredSales, products, rates, reportingCurrency, expenses, customers, balances, branchFilter]);

  const trendData = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const s of filteredSales) {
      const day = s.createdAt.slice(5, 10);
      const val = toDecimal(
        convertCurrency(s.grandTotal, s.currency, reportingCurrency, rates).convertedAmount
      ).toNumber();
      byDay.set(day, (byDay.get(day) || 0) + val);
    }
    return Array.from(byDay.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, total]) => ({ day, total: Number(total.toFixed(2)) }));
  }, [filteredSales, reportingCurrency, rates]);

  const branchSalesData = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of filteredSales) {
      const val = toDecimal(
        convertCurrency(s.grandTotal, s.currency, reportingCurrency, rates).convertedAmount
      ).toNumber();
      map.set(s.branchName, (map.get(s.branchName) || 0) + val);
    }
    return Array.from(map.entries()).map(([name, total]) => ({
      name,
      total: Number(total.toFixed(2)),
    }));
  }, [filteredSales, reportingCurrency, rates]);

  const paymentBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of filteredSales) {
      for (const p of s.payments) {
        const val = toDecimal(
          convertCurrency(p.amount, p.currency, reportingCurrency, rates).convertedAmount
        ).toNumber();
        map.set(p.method, (map.get(p.method) || 0) + val);
      }
    }
    return Array.from(map.entries()).map(([method, value]) => ({
      name: t(`pos.paymentMethods.${method}`),
      value: Number(value.toFixed(2)),
    }));
  }, [filteredSales, reportingCurrency, rates, t]);

  const currencyBreakdown = useMemo(() => {
    const map = new Map<CurrencyCode, string>();
    for (const s of filteredSales) {
      map.set(s.currency, addMoney(map.get(s.currency) || '0.00', s.grandTotal));
    }
    return Array.from(map.entries());
  }, [filteredSales]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { id: string; name: string; sku: string; qty: number; rev: string }>();
    for (const s of filteredSales) {
      for (const item of s.items) {
        const prev = map.get(item.productId) || {
          id: item.productId,
          name: item.name,
          sku: item.sku,
          qty: 0,
          rev: '0.00',
        };
        const revConverted = convertCurrency(
          item.lineTotal,
          s.currency,
          reportingCurrency,
          rates
        ).convertedAmount;
        map.set(item.productId, {
          id: item.productId,
          name: item.name,
          sku: item.sku,
          qty: prev.qty + item.quantity,
          rev: addMoney(prev.rev, revConverted),
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => toDecimal(b.rev).comparedTo(toDecimal(a.rev)))
      .slice(0, 5);
  }, [filteredSales, reportingCurrency, rates]);

  const lowStockItems = useMemo(() => {
    return balances
      .filter((b) => branchFilter === 'ALL' || b.branchId === branchFilter)
      .map((b) => ({
        balance: b,
        product: products.find((p) => p.id === b.productId),
      }))
      .filter((x) => x.product && x.balance.quantityAvailable <= x.product.minStock);
  }, [balances, products, branchFilter]);

  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
    borderColor: theme === 'dark' ? '#1e293b' : '#e2e8f0',
    borderRadius: '6px',
    fontSize: '12px',
    color: theme === 'dark' ? '#f8fafc' : '#0f172a',
  };

  const gridStroke = theme === 'dark' ? '#1e293b' : '#e2e8f0';
  const axisTick = { fontSize: 11, fill: theme === 'dark' ? '#94a3b8' : '#64748b' };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboard.title')}
        subtitle={`${org?.name || ''} · ${t('dashboard.subtitle')}`}
        actions={
          <button
            type="button"
            onClick={() => navigate('/pos')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4" />
            {t('nav.pos')}
          </button>
        }
      />

      {/* Interactive Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex flex-wrap items-center gap-2.5">
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as PeriodFilter)}
          className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
        >
          <option value="today">{t('common.today')}</option>
          <option value="yesterday">{t('common.yesterday')}</option>
          <option value="7d">{t('common.last7Days')}</option>
          <option value="30d">{t('common.last30Days')}</option>
          <option value="current_month">{t('common.currentMonth')}</option>
          <option value="previous_month">{t('common.previousMonth')}</option>
          <option value="custom">{t('common.customRange')}</option>
        </select>

        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <span className="text-xs text-slate-400">→</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
        )}

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
        >
          <option value="ALL">{t('common.allBranches')}</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={cashierFilter}
          onChange={(e) => setCashierFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
        >
          <option value="ALL">{t('common.allCashiers')}</option>
          {cashiers.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t('common.currency')}:
          </span>
          <CurrencySelector
            value={reportingCurrency}
            onChange={setReportingCurrency}
            currencies={org?.supportedCurrencies || ['HTG', 'USD', 'EUR', 'DOP']}
          />
        </div>
      </div>

      {/* Primary KPI Strip (4 + 4 clean grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label={t('dashboard.totalSales')}
          value={<CurrencyDisplay amount={kpis.grossSales} currency={reportingCurrency} />}
          onClick={() => navigate('/sales')}
        />
        <KpiCard
          label={t('dashboard.netSales')}
          value={<CurrencyDisplay amount={kpis.netSales} currency={reportingCurrency} />}
        />
        <KpiCard
          label={t('dashboard.grossProfit')}
          value={<CurrencyDisplay amount={kpis.grossProfit} currency={reportingCurrency} />}
          tone="success"
        />
        <KpiCard
          label={t('dashboard.transactions')}
          value={formatNumber(kpis.txCount, language)}
          hint={`${t('dashboard.avgTicket')}: ${formatMoney(kpis.avgTicket, reportingCurrency, language)}`}
          onClick={() => navigate('/sales')}
        />
        <KpiCard
          label={t('dashboard.avgTicket')}
          value={<CurrencyDisplay amount={kpis.avgTicket} currency={reportingCurrency} />}
        />
        <KpiCard
          label={t('dashboard.expenses')}
          value={<CurrencyDisplay amount={kpis.totalExpenses} currency={reportingCurrency} />}
          onClick={() => navigate('/expenses')}
        />
        <KpiCard
          label={t('dashboard.customerReceivables')}
          value={<CurrencyDisplay amount={kpis.receivables} currency={reportingCurrency} />}
          tone="warning"
          onClick={() => navigate('/customer-credit')}
        />
        <KpiCard
          label={t('dashboard.stockValuation')}
          value={<CurrencyDisplay amount={kpis.stockValuation} currency={reportingCurrency} />}
          onClick={() => navigate('/reports/inventory')}
        />
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('dashboard.salesTrend')} ({reportingCurrency})
            </h2>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="day" tick={axisTick} />
                <YAxis tick={axisTick} width={72} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) =>
                    formatMoney(Number(value ?? 0), reportingCurrency, language)
                  }
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="#2563EB"
                  fill="#2563EB"
                  fillOpacity={0.12}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            {t('dashboard.salesByPayment')}
          </h2>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={paymentBreakdown}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={45}
                  outerRadius={72}
                  paddingAngle={2}
                >
                  {paymentBreakdown.map((_, index) => (
                    <Cell key={index} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) =>
                    formatMoney(Number(value ?? 0), reportingCurrency, language)
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 mt-2">
            {paymentBreakdown.map((item, idx) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  {item.name}
                </span>
                <CurrencyDisplay amount={item.value} currency={reportingCurrency} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts & Breakdowns Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            {t('dashboard.salesByBranch')}
          </h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={branchSalesData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis type="number" tick={axisTick} />
                <YAxis dataKey="name" type="category" width={115} tick={axisTick} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) =>
                    formatMoney(Number(value ?? 0), reportingCurrency, language)
                  }
                />
                <Bar dataKey="total" fill="#2563EB" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('dashboard.topProducts')}
            </h2>
            <button
              type="button"
              onClick={() => navigate('/products')}
              className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
            >
              {t('dashboard.viewAll')} <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {topProducts.map((p) => (
              <button
                key={p.sku}
                type="button"
                onClick={() => navigate(`/products/${p.id}`)}
                className="w-full text-left py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1 -mx-1 transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {p.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {p.sku} · {p.qty} u.
                  </div>
                </div>
                <CurrencyDisplay amount={p.rev} currency={reportingCurrency} className="font-semibold" />
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              {t('dashboard.salesByCurrency')}
            </h2>
            <div className="space-y-1.5">
              {currencyBreakdown.map(([curr, total]) => (
                <div key={curr} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {curr}
                  </span>
                  <CurrencyDisplay amount={total} currency={curr} />
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('dashboard.syncOverview')}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/sync-center')}
                className="text-xs text-blue-600 hover:underline"
              >
                {t('nav.syncCenter')}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs p-3 rounded-md bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {isOnline ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-600" />
                )}
                {isOnline ? t('sync.online') : t('sync.offline')}
              </span>
              <span className="font-mono tabular-nums font-semibold">
                {t('sync.pendingCount', { count: pendingOutboxCount })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Operational Row: Low Stock Alerts & Register Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('dashboard.lowStockAlerts')}
            </h2>
            <button
              type="button"
              onClick={() => navigate('/inventory')}
              className="text-xs text-blue-600 hover:underline"
            >
              {t('nav.inventory')}
            </button>
          </div>
          {lowStockItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">{t('common.noData')}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {lowStockItems.map(({ balance, product }) => (
                <button
                  key={balance.id}
                  type="button"
                  onClick={() => navigate('/inventory')}
                  className="w-full text-left py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1 -mx-1 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {product?.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {balance.warehouseName} · Min: {product?.minStock}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-red-600 shrink-0">
                    {balance.quantityAvailable} u.
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('dashboard.registerActivity')}
            </h2>
            <button
              type="button"
              onClick={() => navigate('/cash')}
              className="text-xs text-blue-600 hover:underline"
            >
              {t('nav.cashManagement')}
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {cashSessions.map((cs) => (
              <button
                key={cs.id}
                type="button"
                onClick={() => navigate('/cash')}
                className="w-full text-left py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-1 -mx-1 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Store className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {cs.registerName} · {cs.branchName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {cs.cashierName} · {cs.status}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <CurrencyDisplay amount={cs.expectedBalances.HTG} currency="HTG" />
                  <div className="text-[11px] text-slate-500">
                    <CurrencyDisplay amount={cs.expectedBalances.USD} currency="USD" />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

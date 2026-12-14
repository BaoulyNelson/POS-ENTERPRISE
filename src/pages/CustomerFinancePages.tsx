import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Landmark,
  Lock,
  Plus,
  Unlock,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  CurrencyDisplay,
  CurrencySelector,
  ErrorState,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
  PermissionGuard,
  StatusText,
  SyncStatusLabel,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  AccountingAccount,
  AccountingEntry,
  CashMovement,
  CashRegister,
  CashSession,
  CurrencyCode,
  Customer,
  ExchangeRate,
  ExpenseRecord,
  Sale,
} from '@/src/types/domain';
import {
  addMoney,
  compareMoney,
  convertCurrency,
  findActiveRate,
  formatDateTime,
  formatNumber,
  subMoney,
} from '@/src/utils/money';

export function CustomersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, hasPermission, language } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custType, setCustType] = useState<Customer['type']>('RETAIL');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custCreditLimit, setCustCreditLimit] = useState('0.00');
  const [custErr, setCustErr] = useState<string | null>(null);
  const [savingCust, setSavingCust] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const b2bVipCount = data.filter((c) => c.type === 'B2B' || c.type === 'VIP').length;
  const totalReceivable = data.reduce(
    (acc, c) =>
      addMoney(
        acc,
        convertCurrency(c.currentBalance, c.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );

  const cols: DataTableColumn<Customer>[] = [
    {
      key: 'code',
      header: 'Code',
      accessor: (r) => r.code,
      render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Client',
      accessor: (r) => r.name,
      render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>,
    },
    { key: 'type', header: 'Segment', accessor: (r) => r.type },
    { key: 'phone', header: 'Téléphone', accessor: (r) => r.phone, render: (r) => <span className="font-mono text-xs">{r.phone}</span> },
    {
      key: 'creditLimit',
      header: 'Plafond crédit',
      align: 'right',
      accessor: (r) => Number(r.creditLimit),
      render: (r) => <CurrencyDisplay amount={r.creditLimit} currency={r.currency} />,
    },
    {
      key: 'currentBalance',
      header: 'Solde dû',
      align: 'right',
      accessor: (r) => Number(r.currentBalance),
      render: (r) => (
        <CurrencyDisplay
          amount={r.currentBalance}
          currency={r.currency}
          className={
            compareMoney(r.currentBalance, '0') > 0
              ? 'font-semibold text-amber-700 dark:text-amber-400'
              : 'text-slate-500'
          }
        />
      ),
    },
    {
      key: 'loyaltyPoints',
      header: 'Points',
      align: 'right',
      accessor: (r) => r.loyaltyPoints,
      render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.loyaltyPoints, language)}</span>,
    },
  ];

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustErr(null);
    setSavingCust(true);
    try {
      await apiClient.createCustomer({
        organizationId: activeOrganizationId,
        name: custName,
        type: custType,
        phone: custPhone,
        email: custEmail,
        address: custAddress,
        creditLimit: custCreditLimit,
        currency: reportingCurrency,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      setCustName('');
      setCustPhone('');
      setCustEmail('');
      setCustAddress('');
      setCustCreditLimit('0.00');
      setModalOpen(false);
    } catch (err) {
      setCustErr((err as ApiError).message);
    } finally {
      setSavingCust(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.customers')}
        subtitle="Répertoire des comptes particuliers, B2B et VIP avec plafonds de crédit et historique d’achats."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/customer-credit')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {t('nav.customerCredit')}
            </button>
            {hasPermission('customers.credit') && (
              <button
                type="button"
                onClick={() => {
                  setCustErr(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Nouveau client
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Comptes clients actifs" value={formatNumber(data.length, language)} />
        <KpiCard label="Comptes B2B & VIP" value={formatNumber(b2bVipCount, language)} />
        <KpiCard
          label={`Créances clients (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalReceivable} currency={reportingCurrency} />}
          tone={compareMoney(totalReceivable, '0') > 0 ? 'warning' : 'default'}
          onClick={() => navigate('/customer-credit')}
        />
      </div>

      <DataTable
        data={data}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/customers/${r.id}`)}
        exportFileName="clients"
      />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouveau compte client"
        subtitle="Rattaché immédiatement au terminal POS et au suivi des plafonds de crédit."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreateCustomer} className="space-y-4">
          {custErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{custErr}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Nom complet / Société *</label>
              <input type="text" required value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Ex: Supermarché Delmas" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Segment *</label>
              <select value={custType} onChange={(e) => setCustType(e.target.value as Customer['type'])} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="RETAIL">RETAIL</option>
                <option value="B2B">B2B</option>
                <option value="VIP">VIP</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone *</label>
              <input type="text" required value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="+509 ..." className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Plafond crédit ({reportingCurrency})</label>
              <input type="number" step="0.01" min="0" value={custCreditLimit} onChange={(e) => setCustCreditLimit(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input type="email" value={custEmail} onChange={(e) => setCustEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={custAddress} onChange={(e) => setCustAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingCust} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{savingCust ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function CustomerCreditPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, reportingCurrency, language } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const creditAccounts = data.filter((c) => Number(c.creditLimit) > 0);
  const totalUsed = creditAccounts.reduce(
    (acc, c) =>
      addMoney(
        acc,
        convertCurrency(c.currentBalance, c.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );
  const totalLimit = creditAccounts.reduce(
    (acc, c) =>
      addMoney(
        acc,
        convertCurrency(c.creditLimit, c.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );
  const totalAvailable = subMoney(totalLimit, totalUsed);

  const cols: DataTableColumn<Customer>[] = [
    {
      key: 'code',
      header: 'Code',
      accessor: (r) => r.code,
      render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Compte Client',
      accessor: (r) => r.name,
      render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>,
    },
    {
      key: 'creditLimit',
      header: 'Limite autorisée',
      align: 'right',
      accessor: (r) => Number(r.creditLimit),
      render: (r) => <CurrencyDisplay amount={r.creditLimit} currency={r.currency} />,
    },
    {
      key: 'currentBalance',
      header: 'Encours utilisé',
      align: 'right',
      accessor: (r) => Number(r.currentBalance),
      render: (r) => <CurrencyDisplay amount={r.currentBalance} currency={r.currency} className="font-semibold" />,
    },
    {
      key: 'available',
      header: 'Disponible',
      align: 'right',
      accessor: (r) => Number(subMoney(r.creditLimit, r.currentBalance)),
      render: (r) => (
        <CurrencyDisplay
          amount={subMoney(r.creditLimit, r.currentBalance)}
          currency={r.currency}
          className="text-emerald-700 dark:text-emerald-400 font-medium"
        />
      ),
    },
    {
      key: 'utilization',
      header: 'Utilisation',
      align: 'right',
      accessor: (r) => (Number(r.creditLimit) > 0 ? Math.round((Number(r.currentBalance) / Number(r.creditLimit)) * 100) : 0),
      render: (r) => {
        const pct = Number(r.creditLimit) > 0 ? Math.min(100, Math.round((Number(r.currentBalance) / Number(r.creditLimit)) * 100)) : 0;
        return (
          <div className="inline-flex items-center gap-2 justify-end">
            <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${pct >= 85 ? 'bg-red-600' : pct >= 60 ? 'bg-amber-500' : 'bg-blue-600'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="font-mono text-xs tabular-nums w-9 text-right">{pct}%</span>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.customerCredit')}
        subtitle="Contrôle des plafonds autorisés, encours utilisés et disponibilité crédit par compte client."
        actions={
          <button
            type="button"
            onClick={() => navigate('/customers')}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Répertoire clients
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Comptes sous plafond" value={formatNumber(creditAccounts.length, language)} />
        <KpiCard
          label={`Encours utilisé (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalUsed} currency={reportingCurrency} />}
          tone={compareMoney(totalUsed, '0') > 0 ? 'warning' : 'default'}
        />
        <KpiCard
          label={`Crédit disponible (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalAvailable} currency={reportingCurrency} />}
          tone="success"
        />
      </div>

      <DataTable
        data={creditAccounts}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/customers/${r.id}`)}
        exportFileName="credits_clients"
      />
    </div>
  );
}

export function CustomerStatementPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeOrganizationId, language } = useAppStore();

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: sales = [] } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const customer = customers.find((c) => c.id === id);
  if (!customer) {
    return (
      <ErrorState
        message="Compte client introuvable dans cette société."
        onRetry={() => navigate('/customers')}
      />
    );
  }

  const customerSales = sales.filter((s) => s.customerId === customer.id);
  const availableCredit = subMoney(customer.creditLimit, customer.currentBalance);
  const utilizationPct =
    Number(customer.creditLimit) > 0
      ? Math.min(100, Math.round((Number(customer.currentBalance) / Number(customer.creditLimit)) * 100))
      : 0;

  const salesCols: DataTableColumn<Sale>[] = [
    {
      key: 'receiptNumber',
      header: 'N° Facture',
      accessor: (r) => r.receiptNumber,
      render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.receiptNumber}</span>,
    },
    {
      key: 'createdAt',
      header: 'Date',
      accessor: (r) => r.createdAt,
      render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span>,
    },
    { key: 'branchName', header: 'Succursale', accessor: (r) => r.branchName },
    {
      key: 'grandTotal',
      header: 'Montant TTC',
      align: 'right',
      accessor: (r) => Number(r.grandTotal),
      render: (r) => <CurrencyDisplay amount={r.grandTotal} currency={r.currency} className="font-semibold" />,
    },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'COMPLETED' ? 'success' : 'warning'}
          icon={r.status === 'COMPLETED' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
    {
      key: 'syncStatus',
      header: 'Sync',
      accessor: (r) => r.syncStatus,
      render: (r) => <SyncStatusLabel status={r.syncStatus} />,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/customers')}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-xl md:text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {customer.name}
              </h1>
              <span className="font-mono text-xs text-slate-500">{customer.code} · {customer.type}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {customer.phone} · {customer.email} · {customer.address}
              {customer.taxId ? ` · NIF ${customer.taxId}` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/customer-credit')}
          className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          Encours & Crédits
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Plafond de crédit"
          value={<CurrencyDisplay amount={customer.creditLimit} currency={customer.currency} />}
        />
        <KpiCard
          label="Solde dû actuel"
          value={<CurrencyDisplay amount={customer.currentBalance} currency={customer.currency} />}
          tone={compareMoney(customer.currentBalance, '0') > 0 ? 'warning' : 'default'}
        />
        <KpiCard
          label="Crédit disponible"
          value={<CurrencyDisplay amount={availableCredit} currency={customer.currency} />}
          tone="success"
        />
        <KpiCard
          label="Points fidélité"
          value={formatNumber(customer.loyaltyPoints, language)}
          hint={`${customerSales.length} facture(s) liée(s)`}
        />
      </div>

      {Number(customer.creditLimit) > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Utilisation du plafond autorisé
            </span>
            <span className="font-mono font-semibold tabular-nums">{utilizationPct}%</span>
          </div>
          <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                utilizationPct >= 85 ? 'bg-red-600' : utilizationPct >= 60 ? 'bg-amber-500' : 'bg-blue-600'
              }`}
              style={{ width: `${utilizationPct}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Relevé des factures client
        </h2>
        <DataTable
          data={customerSales}
          columns={salesCols}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/sales/${r.id}`)}
          exportFileName={`releve_${customer.code}`}
          emptyTitle="Aucune facture rattachée à ce compte client."
        />
      </div>
    </div>
  );
}

type CashMovementFilter = 'ALL' | 'SALE_IN' | 'SESSION' | 'ADJUSTMENT';

export function CashManagementPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, language } = useAppStore();
  const [movFilter, setMovFilter] = useState<CashMovementFilter>('ALL');

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['cashSessions', activeOrganizationId],
    queryFn: () => apiClient.getCashSessions(activeOrganizationId),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ['cashMovements', activeOrganizationId],
    queryFn: () => apiClient.getCashMovements(activeOrganizationId),
  });

  const filteredMovements = useMemo(() => {
    if (movFilter === 'ALL') return movements;
    if (movFilter === 'SALE_IN') return movements.filter((m) => m.type === 'SALE_IN');
    if (movFilter === 'SESSION') return movements.filter((m) => m.type === 'OPENING' || m.type === 'CLOSING');
    return movements.filter((m) => m.type === 'CASH_IN' || m.type === 'CASH_OUT' || m.type === 'REFUND_OUT' || m.type === 'TRANSFER');
  }, [movements, movFilter]);

  if (isLoading) return <LoadingState />;

  const openSessions = sessions.filter((s) => s.status === 'OPEN');
  const totalExpectedHTG = openSessions.reduce((acc, s) => addMoney(acc, s.expectedBalances.HTG), '0.00');
  const totalExpectedUSD = openSessions.reduce((acc, s) => addMoney(acc, s.expectedBalances.USD), '0.00');

  const movCols: DataTableColumn<CashMovement>[] = [
    { key: 'createdAt', header: 'Horodatage', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'registerName', header: 'Caisse', accessor: (r) => r.registerName, render: (r) => <span className="font-medium">{r.registerName}</span> },
    { key: 'type', header: 'Type', accessor: (r) => r.type, render: (r) => <span className="font-mono text-xs">{r.type}</span> },
    { key: 'reason', header: 'Libellé', accessor: (r) => r.reason },
    { key: 'amount', header: 'Montant', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: 'performedBy', header: 'Opérateur', accessor: (r) => r.performedBy },
  ];

  const tabs: Array<{ id: CashMovementFilter; label: string }> = [
    { id: 'ALL', label: 'Tous' },
    { id: 'SALE_IN', label: 'Encaissements ventes' },
    { id: 'SESSION', label: 'Ouverture / Clôture' },
    { id: 'ADJUSTMENT', label: 'Entrées / Sorties' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.cashManagement')}
        subtitle="Suivi en temps réel des tiroirs-caisses ouverts, soldes multi-devises attendus et journal des mouvements."
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate('/cash/opening')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Unlock className="w-3.5 h-3.5" />
              {t('nav.cashOpening')}
            </button>
            <button
              type="button"
              onClick={() => navigate('/cash/closing')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white rounded-md hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              {t('nav.cashClosing')}
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Sessions de caisse ouvertes"
          value={formatNumber(openSessions.length, language)}
          tone={openSessions.length > 0 ? 'success' : 'default'}
        />
        <KpiCard
          label="Solde attendu caisses (HTG)"
          value={<CurrencyDisplay amount={totalExpectedHTG} currency="HTG" />}
        />
        <KpiCard
          label="Solde attendu caisses (USD)"
          value={<CurrencyDisplay amount={totalExpectedUSD} currency="USD" />}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {sessions.map((cs) => (
          <div key={cs.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">{cs.registerName}</span>
              <StatusText
                tone={cs.status === 'OPEN' ? 'success' : 'neutral'}
                icon={cs.status === 'OPEN' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                label={cs.status === 'OPEN' ? 'Ouverte' : 'Clôturée'}
              />
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              {cs.branchName} · {cs.cashierName}
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Attendu HTG</span>
                <CurrencyDisplay amount={cs.expectedBalances.HTG} currency="HTG" className="font-semibold" />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Attendu USD</span>
                <CurrencyDisplay amount={cs.expectedBalances.USD} currency="USD" className="font-semibold" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <DataTable
        data={filteredMovements}
        columns={movCols}
        rowKey={(r) => r.id}
        exportFileName="mouvements_caisse"
        toolbarExtra={
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMovFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  movFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
      />
    </div>
  );
}

export function CashRegistersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['registers', activeOrganizationId],
    queryFn: () => apiClient.getRegisters(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const cols: DataTableColumn<CashRegister>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Caisse', accessor: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'deviceId', header: 'Terminal lié', accessor: (r) => r.deviceId, render: (r) => <span className="font-mono text-xs">{r.deviceId}</span> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'OPEN' ? 'success' : r.status === 'LOCKED' ? 'warning' : 'neutral'}
          icon={r.status === 'OPEN' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          label={r.status === 'OPEN' ? 'Ouverte' : r.status === 'LOCKED' ? 'Verrouillée' : 'Fermée'}
        />
      ),
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.cashRegisters')}
        subtitle="Postes de caisse physiques associés aux succursales et terminaux POS."
        actions={
          <button
            type="button"
            onClick={() => navigate('/cash/opening')}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {t('nav.cashOpening')}
          </button>
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="caisses" />
    </div>
  );
}

export function CashOpeningPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId } = useAppStore();
  const { data: registers = [], isLoading } = useQuery({
    queryKey: ['registers', activeOrganizationId],
    queryFn: () => apiClient.getRegisters(activeOrganizationId),
  });

  const closedRegisters = registers.filter((r) => r.status === 'CLOSED');
  const [selectedRegId, setSelectedRegId] = useState('');
  const [openingHTG, setOpeningHTG] = useState('15000.00');
  const [openingUSD, setOpeningUSD] = useState('100.00');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [openedSession, setOpenedSession] = useState<CashSession | null>(null);

  useEffect(() => {
    setSelectedRegId('');
    setErr(null);
    setOpenedSession(null);
  }, [activeOrganizationId]);

  if (isLoading) return <LoadingState />;

  const targetRegister =
    closedRegisters.find((r) => r.id === selectedRegId) || closedRegisters[0];

  const handleOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetRegister) return;
    setErr(null);
    try {
      const created = await apiClient.openCashSession({
        organizationId: activeOrganizationId,
        registerId: targetRegister.id,
        openingHTG,
        openingUSD,
        notes,
      });
      setOpenedSession(created);
      await queryClient.invalidateQueries({ queryKey: ['registers'] });
      await queryClient.invalidateQueries({ queryKey: ['cashSessions'] });
      await queryClient.invalidateQueries({ queryKey: ['cashMovements'] });
    } catch (error) {
      setErr((error as ApiError).message);
    }
  };

  return (
    <PermissionGuard permission="cash.open_close">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.cashOpening')}
          subtitle="Déclaration des fonds de caisse d’ouverture (HTG / USD) avant encaissement sur le terminal POS."
          actions={
            <button
              type="button"
              onClick={() => navigate('/cash')}
              className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Journal des caisses
            </button>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              État des caisses de la société
            </h2>
            {registers.map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{r.name}</div>
                  <div className="font-mono text-slate-400">{r.code} · {r.deviceId}</div>
                </div>
                <StatusText
                  tone={r.status === 'OPEN' ? 'success' : 'neutral'}
                  icon={r.status === 'OPEN' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  label={r.status === 'OPEN' ? 'Session active ouverte' : 'Fermée — Prête à ouvrir'}
                />
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            {openedSession ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Session {openedSession.registerName} ouverte avec succès
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Fonds initial HTG</span>
                  <CurrencyDisplay amount={openedSession.openingBalances.HTG} currency="HTG" className="font-semibold" />
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Fonds initial USD</span>
                  <CurrencyDisplay amount={openedSession.openingBalances.USD} currency="USD" className="font-semibold" />
                </div>
                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/pos')}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-md"
                  >
                    Ouvrir le Terminal POS
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenedSession(null)}
                    className="px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-md font-medium"
                  >
                    Autre caisse
                  </button>
                </div>
              </div>
            ) : !targetRegister ? (
              <div className="text-xs text-slate-500 py-6 text-center">
                Toutes les caisses de cette société disposent déjà d’une session ouverte.
              </div>
            ) : (
              <form onSubmit={handleOpen} className="space-y-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ouvrir une nouvelle session
                </h2>
                {err && (
                  <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Caisse fermée à ouvrir</label>
                  <select
                    value={targetRegister.id}
                    onChange={(e) => setSelectedRegId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    {closedRegisters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Fonds initial HTG</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={openingHTG}
                      onChange={(e) => setOpeningHTG(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Fonds initial USD</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={openingUSD}
                      onChange={(e) => setOpeningUSD(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Notes d’ouverture</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex. Fonds vérifié par chef de caisse"
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Ouvrir la session de caisse
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </PermissionGuard>
  );
}

export function CashClosingPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId } = useAppStore();
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['cashSessions', activeOrganizationId],
    queryFn: () => apiClient.getCashSessions(activeOrganizationId),
  });

  const openSessions = sessions.filter((s) => s.status === 'OPEN');
  const [selectedId, setSelectedId] = useState('');
  const [countedHTG, setCountedHTG] = useState('');
  const [countedUSD, setCountedUSD] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [closedDone, setClosedDone] = useState<CashSession | null>(null);

  useEffect(() => {
    setSelectedId('');
    setCountedHTG('');
    setCountedUSD('');
    setNotes('');
    setErr(null);
    setClosedDone(null);
  }, [activeOrganizationId]);

  if (isLoading) return <LoadingState />;

  const activeSession = openSessions.find((s) => s.id === (selectedId || openSessions[0]?.id));
  const previewVarHTG = activeSession
    ? subMoney(countedHTG || activeSession.expectedBalances.HTG, activeSession.expectedBalances.HTG)
    : '0.00';
  const previewVarUSD = activeSession
    ? subMoney(countedUSD || activeSession.expectedBalances.USD, activeSession.expectedBalances.USD)
    : '0.00';

  const handleClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setErr(null);
    try {
      const closed = await apiClient.closeCashSession({
        sessionId: activeSession.id,
        countedHTG: countedHTG || activeSession.expectedBalances.HTG,
        countedUSD: countedUSD || activeSession.expectedBalances.USD,
        notes,
      });
      setClosedDone(closed);
      await queryClient.invalidateQueries({ queryKey: ['cashSessions'] });
      await queryClient.invalidateQueries({ queryKey: ['registers'] });
    } catch (error) {
      setErr((error as ApiError).message);
    }
  };

  return (
    <PermissionGuard permission="cash.open_close">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.cashClosing')}
          subtitle="Comptage physique multi-devises, calcul d’écart de caisse (Z-Report) et verrouillage irréversible."
          actions={
            <button
              type="button"
              onClick={() => navigate('/cash')}
              className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Retour aux sessions
            </button>
          }
        />

        <div className="w-full">
          {closedDone ? (
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-lg p-6 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                Session {closedDone.registerName} clôturée et verrouillée
              </div>
              <div className="flex justify-between">
                <span>Écart HTG</span>
                <CurrencyDisplay amount={closedDone.variance?.HTG || '0.00'} currency="HTG" className="font-bold" />
              </div>
              <div className="flex justify-between">
                <span>Écart USD</span>
                <CurrencyDisplay amount={closedDone.variance?.USD || '0.00'} currency="USD" className="font-bold" />
              </div>
            </div>
          ) : !activeSession ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs text-slate-500">
              Toutes les caisses de cette société sont actuellement clôturées.
            </div>
          ) : (
            <form onSubmit={handleClose} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
              {err && <div className="p-2 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
              <div>
                <label className="block text-xs font-medium mb-1">Session ouverte à clôturer</label>
                <select
                  value={activeSession.id}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  {openSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.registerName} — {s.branchName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Attendu HTG</div>
                  <CurrencyDisplay amount={activeSession.expectedBalances.HTG} currency="HTG" className="font-bold" />
                </div>
                <div>
                  <div className="text-slate-500">Attendu USD</div>
                  <CurrencyDisplay amount={activeSession.expectedBalances.USD} currency="USD" className="font-bold" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Comptage physique HTG</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder={activeSession.expectedBalances.HTG}
                    value={countedHTG}
                    onChange={(e) => setCountedHTG(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Comptage physique USD</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder={activeSession.expectedBalances.USD}
                    value={countedUSD}
                    onChange={(e) => setCountedUSD(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Écart prévisionnel HTG</div>
                  <CurrencyDisplay
                    amount={previewVarHTG}
                    currency="HTG"
                    className={`font-semibold ${compareMoney(previewVarHTG, '0') === 0 ? 'text-emerald-600' : 'text-amber-600'}`}
                  />
                </div>
                <div>
                  <div className="text-slate-500">Écart prévisionnel USD</div>
                  <CurrencyDisplay
                    amount={previewVarUSD}
                    currency="USD"
                    className={`font-semibold ${compareMoney(previewVarUSD, '0') === 0 ? 'text-emerald-600' : 'text-amber-600'}`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observations de clôture</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors"
              >
                <Lock className="w-3.5 h-3.5" /> Valider et verrouiller la clôture
              </button>
            </form>
          )}
        </div>
      </div>
    </PermissionGuard>
  );
}

export function ExpensesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, reportingCurrency, hasPermission, language } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [category, setCategory] = useState('Logistique & Transport');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(reportingCurrency);
  const [expenseDate, setExpenseDate] = useState('2026-12-14');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['expenses', activeOrganizationId],
    queryFn: () => apiClient.getExpenses(activeOrganizationId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const activeBranch = branches.find((b) => b.id === activeBranchId) || branches[0];

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createExpense({
        organizationId: activeOrganizationId,
        branchId: activeBranch?.id || activeBranchId,
        branchName: activeBranch?.name || 'Siège',
        category,
        description,
        currency,
        amount,
        expenseDate,
      });
      await queryClient.invalidateQueries({ queryKey: ['expenses', activeOrganizationId] });
      setDescription('');
      setAmount('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const totalExpenses = data.reduce(
    (acc, e) =>
      addMoney(
        acc,
        convertCurrency(e.amount, e.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );
  const paidCount = data.filter((e) => e.status === 'PAID' || e.status === 'APPROVED').length;
  const pendingCount = data.filter((e) => e.status === 'PENDING').length;

  const cols: DataTableColumn<ExpenseRecord>[] = [
    { key: 'reference', header: 'Référence', accessor: (r) => r.reference, render: (r) => <span className="font-mono font-semibold">{r.reference}</span> },
    { key: 'expenseDate', header: 'Date', accessor: (r) => r.expenseDate, render: (r) => <span className="font-mono text-xs">{r.expenseDate}</span> },
    { key: 'branchName', header: 'Succursale', accessor: (r) => r.branchName },
    { key: 'category', header: 'Catégorie', accessor: (r) => r.category },
    { key: 'description', header: 'Libellé', accessor: (r) => r.description },
    { key: 'amount', header: 'Montant', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'PAID' || r.status === 'APPROVED' ? 'success' : 'warning'}
          icon={r.status === 'PENDING' ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.expenses')}
        subtitle="Suivi des frais généraux, achats logistiques et dépenses opérationnelles par succursale."
        actions={
          hasPermission('cash.open_close') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setCurrency(reportingCurrency);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvelle dépense
            </button>
          ) : undefined
        }
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label={`Total engagé (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalExpenses} currency={reportingCurrency} />}
        />
        <KpiCard label="Approuvées / Payées" value={formatNumber(paidCount, language)} tone="success" />
        <KpiCard
          label="En attente de validation"
          value={formatNumber(pendingCount, language)}
          tone={pendingCount > 0 ? 'warning' : 'default'}
        />
      </div>
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="depenses" />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Enregistrer une dépense" maxWidth="max-w-md">
        <form onSubmit={handleCreateExpense} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Catégorie *</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              <option value="Logistique & Transport">Logistique & Transport</option>
              <option value="Énergie & Carburant">Énergie & Carburant</option>
              <option value="Fournitures de bureau">Fournitures de bureau</option>
              <option value="Maintenance & Équipements">Maintenance & Équipements</option>
              <option value="Loyer & Charges">Loyer & Charges</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description *</label>
            <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex: Carburant groupe électrogène Delmas" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Montant *</label>
              <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="HTG">HTG</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="DOP">DOP</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Date de la dépense *</label>
            <input type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function PaymentsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, reportingCurrency, language } = useAppStore();
  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const rows = sales.flatMap((s) =>
    s.payments.map((p) => ({
      id: p.id,
      saleId: s.id,
      receiptNumber: s.receiptNumber,
      method: p.method,
      currency: p.currency,
      amount: p.amount,
      baseAmount: p.baseAmount,
      baseCurrency: s.baseCurrency,
      reference: p.reference || '-',
      paidAt: p.paidAt,
    }))
  );

  const totalCollected = rows.reduce(
    (acc, r) =>
      addMoney(
        acc,
        convertCurrency(r.amount, r.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );
  const mobileMoneyCount = rows.filter((r) => r.method === 'MONCASH' || r.method === 'NATCASH').length;

  const cols: DataTableColumn<(typeof rows)[0]>[] = [
    { key: 'paidAt', header: 'Date', accessor: (r) => r.paidAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.paidAt, language)}</span> },
    { key: 'receiptNumber', header: 'Facture', accessor: (r) => r.receiptNumber, render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.receiptNumber}</span> },
    { key: 'method', header: 'Mode', accessor: (r) => t(`pos.paymentMethods.${r.method}`) },
    { key: 'reference', header: 'Référence', accessor: (r) => r.reference, render: (r) => <span className="font-mono text-xs">{r.reference}</span> },
    { key: 'amount', header: 'Montant reçu', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: 'baseAmount', header: 'Contre-valeur base', align: 'right', accessor: (r) => Number(r.baseAmount), render: (r) => <CurrencyDisplay amount={r.baseAmount} currency={r.baseCurrency} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.payments')}
        subtitle="Ventilation des encaissements multi-moyens (Espèces, MonCash, Natcash, Carte, Virement, Crédit)."
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label={`Volume encaissé (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalCollected} currency={reportingCurrency} />}
        />
        <KpiCard label="Règlements enregistrés" value={formatNumber(rows.length, language)} />
        <KpiCard label="Transactions Mobile Money" value={formatNumber(mobileMoneyCount, language)} />
      </div>
      <DataTable
        data={rows}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/sales/${r.saleId}`)}
        exportFileName="paiements"
      />
    </div>
  );
}

export function InvoicesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, language } = useAppStore();
  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const cols: DataTableColumn<Sale>[] = [
    { key: 'receiptNumber', header: 'N° Facture', accessor: (r) => r.receiptNumber, render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.receiptNumber}</span> },
    { key: 'customerName', header: 'Client', accessor: (r) => r.customerName },
    { key: 'createdAt', header: 'Émission', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'grandTotal', header: 'Total TTC', align: 'right', accessor: (r) => Number(r.grandTotal), render: (r) => <CurrencyDisplay amount={r.grandTotal} currency={r.currency} className="font-semibold" /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'COMPLETED' ? 'success' : 'warning'}
          icon={r.status === 'COMPLETED' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
    {
      key: 'syncStatus',
      header: 'Sync',
      accessor: (r) => r.syncStatus,
      render: (r) => <SyncStatusLabel status={r.syncStatus} />,
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.invoices')}
        subtitle="Factures émises avec taux de change historique figé et état de synchronisation centrale."
      />
      <DataTable data={sales} columns={cols} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/sales/${r.id}`)} exportFileName="factures" />
    </div>
  );
}

export function AccountingPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['accounts', activeOrganizationId],
    queryFn: () => apiClient.getAccounts(activeOrganizationId),
  });
  const { data: entries = [] } = useQuery({
    queryKey: ['accountingEntries', activeOrganizationId],
    queryFn: () => apiClient.getAccountingEntries(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const orgCurrency = accounts[0]?.currency || 'HTG';
  const totalDebit = entries.reduce((acc, e) => addMoney(acc, e.totalDebit), '0.00');
  const totalCredit = entries.reduce((acc, e) => addMoney(acc, e.totalCredit), '0.00');
  const imbalance = subMoney(totalDebit, totalCredit);

  const accCols: DataTableColumn<AccountingAccount>[] = [
    { key: 'code', header: 'Compte', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Intitulé', accessor: (r) => r.name },
    { key: 'accountClass', header: 'Classe', accessor: (r) => r.accountClass },
    { key: 'balance', header: 'Solde', align: 'right', accessor: (r) => Number(r.balance), render: (r) => <CurrencyDisplay amount={r.balance} currency={r.currency} className="font-semibold" /> },
  ];

  return (
    <PermissionGuard permission="accounting.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.accounting')}
          subtitle="Plan comptable structuré et grand-livre des écritures en partie double (Débit = Crédit strict)."
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Total Débits journalisés" value={<CurrencyDisplay amount={totalDebit} currency={orgCurrency} />} />
          <KpiCard label="Total Crédits journalisés" value={<CurrencyDisplay amount={totalCredit} currency={orgCurrency} />} />
          <KpiCard
            label="Contrôle équilibre partie double"
            value={<CurrencyDisplay amount={imbalance} currency={orgCurrency} />}
            tone={compareMoney(imbalance, '0') === 0 ? 'success' : 'danger'}
            hint={compareMoney(imbalance, '0') === 0 ? 'Balance vérifiée sans écart' : 'Écart détecté'}
          />
        </div>

        <DataTable data={accounts} columns={accCols} rowKey={(r) => r.id} exportFileName="plan_comptable" />

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Écritures comptables validées (Débit = Crédit)
          </h2>
          {entries.map((entry: AccountingEntry) => (
            <div key={entry.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <div>
                  <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{entry.entryNumber}</span> · {entry.journalCode} · {entry.description}
                </div>
                <StatusText
                  tone="success"
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  label={`Équilibre vérifié : ${entry.totalDebit} = ${entry.totalCredit} ${entry.currency}`}
                />
              </div>
              <table className="w-full text-left">
                <thead className="text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5">Compte</th>
                    <th className="py-1.5">Libellé</th>
                    <th className="py-1.5 text-right">Débit</th>
                    <th className="py-1.5 text-right">Crédit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {entry.lines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 font-mono">{l.accountCode}</td>
                      <td className="py-1.5">{l.accountName}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">{l.debit}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">{l.credit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
    </PermissionGuard>
  );
}

export function BankAccountsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId, reportingCurrency } = useAppStore();
  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['accounts', activeOrganizationId],
    queryFn: () => apiClient.getAccounts(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const bankOnly = accounts.filter((a) => a.code.startsWith('111'));
  const totalLiquidity = bankOnly.reduce(
    (acc, b) =>
      addMoney(
        acc,
        convertCurrency(b.balance, b.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.bankAccounts')}
        subtitle="Position des comptes bancaires et disponibilités de trésorerie rattachées au plan comptable."
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <KpiCard
          label={`Liquidités consolidées (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalLiquidity} currency={reportingCurrency} />}
          tone="success"
        />
        <KpiCard label="Comptes de trésorerie actifs" value={bankOnly.length} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {bankOnly.map((b) => (
          <div key={b.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
              <span>{b.code}</span>
              <Landmark className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1.5">{b.name}</div>
            <div className="text-2xl font-display font-bold mt-2 tabular-nums">
              <CurrencyDisplay amount={b.balance} currency={b.currency} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MultiCurrencyPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId } = useAppStore();
  const { data: orgs = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const org = orgs.find((o) => o.id === activeOrganizationId);
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.multiCurrency')}
        subtitle="Règles de devise de base comptable, devises transactionnelles et conversion décimale immuable."
        actions={
          <button
            type="button"
            onClick={() => navigate('/exchange-rates')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            {t('nav.exchangeRates')}
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Société active" value={org?.name || '-'} />
        <KpiCard label="Devise de base comptable" value={org?.baseCurrency || '-'} />
        <KpiCard label="Devises transactionnelles" value={org?.supportedCurrencies.join(' · ') || '-'} />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
          <Wallet className="w-4 h-4 text-blue-600" />
          Politique d’intégrité multi-devises
        </div>
        <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
          Chaque transaction conserve de manière immuable sa devise d’origine, son taux de change effectif à la date d’émission, et sa contre-valeur en devise de base (arithmétique décimale stricte via Decimal.js). Les paiements fractionnés peuvent combiner plusieurs devises sur un même ticket.
        </p>
      </div>
    </div>
  );
}

export function ExchangeRatesPage() {
  const { t } = useTranslation();
  const { activeOrganizationId, reportingCurrency, language } = useAppStore();
  const [calcAmount, setCalcAmount] = useState('100.00');
  const [fromCurr, setFromCurr] = useState<CurrencyCode>('USD');
  const [toCurr, setToCurr] = useState<CurrencyCode>(reportingCurrency === 'USD' ? 'HTG' : reportingCurrency);

  const { data = [], isLoading } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const safeAmount = Number(calcAmount) >= 0 ? calcAmount : '0';
  const conversion = convertCurrency(safeAmount || '0', fromCurr, toCurr, data);
  const inverseRate = findActiveRate(data, toCurr, fromCurr);

  const cols: DataTableColumn<ExchangeRate>[] = [
    { key: 'pair', header: 'Paire', accessor: (r) => `${r.fromCurrency}/${r.toCurrency}`, render: (r) => <span className="font-mono font-bold">{r.fromCurrency} → {r.toCurrency}</span> },
    { key: 'rate', header: 'Taux effectif', align: 'right', accessor: (r) => Number(r.rate), render: (r) => <span className="font-mono font-semibold tabular-nums">{r.rate}</span> },
    { key: 'source', header: 'Source', accessor: (r) => r.source },
    { key: 'effectiveFrom', header: 'Date d’effet', accessor: (r) => r.effectiveFrom, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.effectiveFrom, language)}</span> },
    { key: 'updatedBy', header: 'Publié par', accessor: (r) => r.updatedBy },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'Actif' : 'Historique'),
      render: (r) => (
        <StatusText
          tone={r.isActive ? 'success' : 'neutral'}
          icon={r.isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          label={r.isActive ? 'Taux actif' : 'Archivé'}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.exchangeRates')}
        subtitle="Grille officielle des taux de change actifs et calculateur de conversion en précision décimale."
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Simulateur de conversion multi-devises
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1 text-slate-500">Montant</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={calcAmount}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '' || Number(v) >= 0) setCalcAmount(v);
              }}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1 text-slate-500">De</label>
            <CurrencySelector value={fromCurr} onChange={setFromCurr} className="w-full py-2" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1 text-slate-500">Vers</label>
            <CurrencySelector value={toCurr} onChange={setToCurr} className="w-full py-2" />
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
            <div className="text-[11px] text-slate-500">
              Taux {conversion.rateUsed} (inv. {inverseRate})
            </div>
            <div className="text-base font-display font-bold mt-0.5 tabular-nums">
              <CurrencyDisplay amount={conversion.convertedAmount} currency={toCurr} />
            </div>
          </div>
        </div>
      </div>

      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="taux_de_change" />
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  Landmark,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Sliders,
  Unlock,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  AuditTimeline,
  ConfirmDialog,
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
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import type {
  AccountingAccount,
  AccountingEntry,
  AccountingPeriod,
  CashMovement,
  CashRegister,
  CashSession,
  CurrencyCode,
  Customer,
  CustomerPayment,
  ExchangeRate,
  ExpenseRecord,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentRecord,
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
  const canManage = hasPermission('customers.credit');

  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | Customer['type']>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [custName, setCustName] = useState('');
  const [custType, setCustType] = useState<Customer['type']>('RETAIL');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custTaxId, setCustTaxId] = useState('');
  const [custCreditLimit, setCustCreditLimit] = useState('0.00');
  const [custNotes, setCustNotes] = useState('');
  const [custErr, setCustErr] = useState<string | null>(null);
  const [savingCust, setSavingCust] = useState(false);

  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>(reportingCurrency);
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'CUSTOMER_CREDIT'>>('CASH');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payErr, setPayErr] = useState<string | null>(null);
  const [savingPay, setSavingPay] = useState(false);

  const [confirmArchive, setConfirmArchive] = useState<Customer | null>(null);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    return data.filter((c) => {
      if (statusFilter === 'ACTIVE' && !c.isActive) return false;
      if (statusFilter === 'ARCHIVED' && c.isActive) return false;
      if (segmentFilter !== 'ALL' && c.type !== segmentFilter) return false;
      return true;
    });
  }, [data, statusFilter, segmentFilter]);

  if (isLoading) return <LoadingState />;

  const activeCustomers = data.filter((c) => c.isActive);
  const b2bVipCount = activeCustomers.filter((c) => c.type === 'B2B' || c.type === 'VIP').length;
  const totalReceivable = activeCustomers.reduce(
    (acc, c) =>
      addMoney(
        acc,
        convertCurrency(c.currentBalance, c.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );

  const openCreateModal = () => {
    setEditingCustomer(null);
    setCustName('');
    setCustType('RETAIL');
    setCustPhone('');
    setCustEmail('');
    setCustAddress('');
    setCustTaxId('');
    setCustCreditLimit('0.00');
    setCustNotes('');
    setCustErr(null);
    setModalOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingCustomer(c);
    setCustName(c.name);
    setCustType(c.type);
    setCustPhone(c.phone);
    setCustEmail(c.email || '');
    setCustAddress(c.address || '');
    setCustTaxId(c.taxId || '');
    setCustCreditLimit(c.creditLimit);
    setCustNotes(c.notes || '');
    setCustErr(null);
    setModalOpen(true);
  };

  const openPayModal = (c: Customer) => {
    setPayTarget(c);
    setPayAmount(c.currentBalance);
    setPayCurrency(c.currency);
    setPayMethod('CASH');
    setPayRef('');
    setPayNotes('');
    setPayErr(null);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustErr(null);
    setSavingCust(true);
    try {
      if (editingCustomer) {
        const updated = await apiClient.updateCustomer({
          organizationId: activeOrganizationId,
          customerId: editingCustomer.id,
          name: custName,
          type: custType,
          phone: custPhone,
          email: custEmail,
          address: custAddress,
          taxId: custTaxId,
          creditLimit: custCreditLimit,
          notes: custNotes,
        });
        notifySuccess('Fiche client mise à jour', updated.name);
      } else {
        const created = await apiClient.createCustomer({
          organizationId: activeOrganizationId,
          name: custName,
          type: custType,
          phone: custPhone,
          email: custEmail,
          address: custAddress,
          creditLimit: custCreditLimit,
          currency: reportingCurrency,
          taxId: custTaxId || undefined,
          notes: custNotes || undefined,
        });
        notifySuccess('Compte client créé', `${created.name} (${created.code})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      setModalOpen(false);
    } catch (err) {
      setCustErr((err as ApiError).message);
    } finally {
      setSavingCust(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setPayErr(null);
    setSavingPay(true);
    try {
      const payment = await apiClient.recordCustomerPayment({
        organizationId: activeOrganizationId,
        customerId: payTarget.id,
        amount: payAmount,
        currency: payCurrency,
        method: payMethod,
        reference: payRef || undefined,
        notes: payNotes || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customerPayments', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['cashSessions', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['cashMovements', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['accountingEntries', activeOrganizationId] });
      notifySuccess('Règlement client encaissé', `${payment.paymentNumber} — ${payment.amount} ${payment.currency}`);
      setPayTarget(null);
    } catch (err) {
      setPayErr((err as ApiError).message);
    } finally {
      setSavingPay(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!confirmArchive) return;
    try {
      const updated = await apiClient.updateCustomer({
        organizationId: activeOrganizationId,
        customerId: confirmArchive.id,
        isActive: !confirmArchive.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Client réactivé' : 'Client archivé', updated.name);
      setConfirmArchive(null);
    } catch (err) {
      notifyError('Action refusée', (err as ApiError).message);
      setConfirmArchive(null);
    }
  };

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
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
          {r.email && <div className="text-[11px] text-slate-400">{r.email}</div>}
        </div>
      ),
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
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => (
        <StatusText
          tone={r.isActive ? 'success' : 'neutral'}
          label={r.isActive ? 'Actif' : 'Archivé'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            title="Relevé & historique"
            onClick={() => navigate(`/customers/${r.id}`)}
            className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          {canManage && (
            <>
              {compareMoney(r.currentBalance, '0') > 0 && (
                <button
                  type="button"
                  title="Encaisser un règlement"
                  onClick={() => openPayModal(r)}
                  className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-slate-800"
                >
                  <Banknote className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                title="Modifier"
                onClick={() => openEditModal(r)}
                className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title={r.isActive ? 'Archiver' : 'Réactiver'}
                onClick={() => setConfirmArchive(r)}
                className="p-1.5 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800"
              >
                {r.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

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
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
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
        <KpiCard label="Comptes clients actifs" value={formatNumber(activeCustomers.length, language)} hint={`${data.length} au total`} />
        <KpiCard label="Comptes B2B & VIP" value={formatNumber(b2bVipCount, language)} />
        <KpiCard
          label={`Créances clients (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalReceivable} currency={reportingCurrency} />}
          tone={compareMoney(totalReceivable, '0') > 0 ? 'warning' : 'default'}
          onClick={() => navigate('/customer-credit')}
        />
      </div>

      <DataTable
        data={filtered}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/customers/${r.id}`)}
        exportFileName="clients"
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ACTIVE' | 'ARCHIVED' | 'ALL')}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="ACTIVE">Actifs</option>
              <option value="ARCHIVED">Archivés</option>
              <option value="ALL">Tous statuts</option>
            </select>
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value as 'ALL' | Customer['type'])}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="ALL">Tous segments</option>
              <option value="RETAIL">RETAIL</option>
              <option value="B2B">B2B</option>
              <option value="VIP">VIP</option>
            </select>
          </div>
        }
      />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCustomer ? `Modifier — ${editingCustomer.name}` : 'Nouveau compte client'}
        subtitle="Rattaché immédiatement au terminal POS et au suivi des plafonds de crédit."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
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
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone *</label>
              <input type="text" required value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="+509 ..." className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Plafond crédit ({editingCustomer?.currency || reportingCurrency})</label>
              <input type="number" step="0.01" min="0" value={custCreditLimit} onChange={(e) => setCustCreditLimit(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">NIF / Tax ID</label>
              <input type="text" value={custTaxId} onChange={(e) => setCustTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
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
          <div>
            <label className="block text-xs font-medium mb-1">Notes internes</label>
            <textarea rows={2} value={custNotes} onChange={(e) => setCustNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingCust} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{savingCust ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Encaisser un règlement — ${payTarget?.name || ''}`}
        subtitle={`Solde dû actuel : ${payTarget?.currentBalance || '0.00'} ${payTarget?.currency || reportingCurrency}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{payErr}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Montant encaissé *</label>
              <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={payCurrency} onChange={setPayCurrency} className="w-full py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Mode de règlement *</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as Exclude<PaymentMethod, 'CUSTOMER_CREDIT'>)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="CASH">Espèces (Caisse)</option>
                <option value="BANK_TRANSFER">Virement bancaire</option>
                <option value="CARD">Carte bancaire</option>
                <option value="MONCASH">MonCash</option>
                <option value="NATCASH">NatCash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Référence</label>
              <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="N° chèque / tx" className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Observation</label>
            <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingPay} className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-60">
              {savingPay ? 'Enregistrement…' : 'Confirmer encaissement'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmArchive)}
        title={confirmArchive?.isActive ? 'Archiver le client' : 'Réactiver le client'}
        message={
          confirmArchive?.isActive
            ? `Archiver le compte « ${confirmArchive.name} » ? L’opération est refusée si un solde débiteur reste ouvert.`
            : `Réactiver le compte « ${confirmArchive?.name} » ?`
        }
        confirmLabel={confirmArchive?.isActive ? 'Archiver' : 'Réactiver'}
        danger={Boolean(confirmArchive?.isActive)}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setConfirmArchive(null)}
      />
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
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canManage = hasPermission('customers.credit');

  const [tab, setTab] = useState<'SALES' | 'PAYMENTS' | 'NOTES'>('SALES');
  const [editOpen, setEditOpen] = useState(false);
  const [edName, setEdName] = useState('');
  const [edType, setEdType] = useState<Customer['type']>('RETAIL');
  const [edPhone, setEdPhone] = useState('');
  const [edEmail, setEdEmail] = useState('');
  const [edAddress, setEdAddress] = useState('');
  const [edTaxId, setEdTaxId] = useState('');
  const [edLimit, setEdLimit] = useState('0.00');
  const [edNotes, setEdNotes] = useState('');
  const [edErr, setEdErr] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>('HTG');
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'CUSTOMER_CREDIT'>>('CASH');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payErr, setPayErr] = useState<string | null>(null);
  const [savingPay, setSavingPay] = useState(false);

  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: sales = [] } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  const { data: payments = [] } = useQuery({
    queryKey: ['customerPayments', activeOrganizationId, id],
    queryFn: () => apiClient.getCustomerPayments(activeOrganizationId, id),
    enabled: Boolean(id),
  });
  const { data: auditLogs = [] } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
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
  const customerAudit = auditLogs.filter(
    (a) => a.entityId === customer.code || payments.some((p) => p.paymentNumber === a.entityId)
  );
  const availableCredit = subMoney(customer.creditLimit, customer.currentBalance);
  const utilizationPct =
    Number(customer.creditLimit) > 0
      ? Math.min(100, Math.round((Number(customer.currentBalance) / Number(customer.creditLimit)) * 100))
      : 0;

  const openEdit = () => {
    setEdName(customer.name);
    setEdType(customer.type);
    setEdPhone(customer.phone);
    setEdEmail(customer.email || '');
    setEdAddress(customer.address || '');
    setEdTaxId(customer.taxId || '');
    setEdLimit(customer.creditLimit);
    setEdNotes(customer.notes || '');
    setEdErr(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdErr(null);
    setSavingEdit(true);
    try {
      await apiClient.updateCustomer({
        organizationId: activeOrganizationId,
        customerId: customer.id,
        name: edName,
        type: edType,
        phone: edPhone,
        email: edEmail,
        address: edAddress,
        taxId: edTaxId,
        creditLimit: edLimit,
        notes: edNotes,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Client mis à jour', edName);
      setEditOpen(false);
    } catch (err) {
      setEdErr((err as ApiError).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayErr(null);
    setSavingPay(true);
    try {
      const p = await apiClient.recordCustomerPayment({
        organizationId: activeOrganizationId,
        customerId: customer.id,
        amount: payAmount,
        currency: payCurrency,
        method: payMethod,
        reference: payRef || undefined,
        notes: payNotes || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customerPayments', activeOrganizationId, customer.id] });
      await queryClient.invalidateQueries({ queryKey: ['cashSessions', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['cashMovements', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['accountingEntries', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Règlement enregistré', `${p.paymentNumber} (${p.amount} ${p.currency})`);
      setPayOpen(false);
    } catch (err) {
      setPayErr((err as ApiError).message);
    } finally {
      setSavingPay(false);
    }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await apiClient.updateCustomer({
        organizationId: activeOrganizationId,
        customerId: customer.id,
        notes: notesDraft ?? customer.notes ?? '',
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      setNotesDraft(null);
      notifySuccess('Notes enregistrées');
    } catch (err) {
      notifyError('Sauvegarde refusée', (err as ApiError).message);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleArchiveToggle = async () => {
    try {
      const updated = await apiClient.updateCustomer({
        organizationId: activeOrganizationId,
        customerId: customer.id,
        isActive: !customer.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['customers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Client réactivé' : 'Client archivé', updated.name);
      setArchiveConfirm(false);
    } catch (err) {
      notifyError('Action impossible', (err as ApiError).message);
      setArchiveConfirm(false);
    }
  };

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

  const paymentCols: DataTableColumn<CustomerPayment>[] = [
    { key: 'paymentNumber', header: 'N° Règlement', accessor: (r) => r.paymentNumber, render: (r) => <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{r.paymentNumber}</span> },
    { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'method', header: 'Méthode', accessor: (r) => r.method },
    { key: 'reference', header: 'Référence', accessor: (r) => r.reference || '—' },
    { key: 'amount', header: 'Montant encaissé', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: 'recordedBy', header: 'Opérateur', accessor: (r) => r.recordedBy },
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
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl md:text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {customer.name}
              </h1>
              <span className="font-mono text-xs text-slate-500">{customer.code} · {customer.type}</span>
              <StatusText tone={customer.isActive ? 'success' : 'neutral'} label={customer.isActive ? 'Actif' : 'Archivé'} />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {customer.phone} · {customer.email || '—'} · {customer.address || '—'}
              {customer.taxId ? ` · NIF ${customer.taxId}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => {
                  setPayAmount(customer.currentBalance);
                  setPayCurrency(customer.currency);
                  setPayErr(null);
                  setPayOpen(true);
                }}
                disabled={compareMoney(customer.currentBalance, '0') <= 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-40"
              >
                <Banknote className="w-3.5 h-3.5" />
                Encaisser règlement
              </button>
              <button
                type="button"
                onClick={openEdit}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Modifier
              </button>
              <button
                type="button"
                onClick={() => setArchiveConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50"
              >
                {customer.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                {customer.isActive ? 'Archiver' : 'Réactiver'}
              </button>
            </>
          )}
        </div>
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
          hint={`${customerSales.length} facture(s) · ${payments.length} règlement(s)`}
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

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {([
          { id: 'SALES', label: `Factures (${customerSales.length})` },
          { id: 'PAYMENTS', label: `Paiements reçus (${payments.length})` },
          { id: 'NOTES', label: `Notes & Activité (${customerAudit.length})` },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              tab === item.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'SALES' && (
        <DataTable
          data={customerSales}
          columns={salesCols}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/sales/${r.id}`)}
          exportFileName={`releve_factures_${customer.code}`}
          emptyTitle="Aucune facture rattachée à ce compte client."
        />
      )}

      {tab === 'PAYMENTS' && (
        <DataTable
          data={payments}
          columns={paymentCols}
          rowKey={(r) => r.id}
          exportFileName={`reglements_${customer.code}`}
          emptyTitle="Aucun règlement de créance enregistré pour ce client."
        />
      )}

      {tab === 'NOTES' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold">Notes de suivi compte</h2>
            <textarea
              rows={5}
              disabled={!canManage}
              value={notesDraft ?? customer.notes ?? ''}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="Conditions de recouvrement, contacts comptabilité client, consignes de livraison…"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
            {canManage && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingNotes || notesDraft === null}
                  onClick={handleSaveNotes}
                  className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-md disabled:opacity-40"
                >
                  {savingNotes ? 'Enregistrement…' : 'Enregistrer les notes'}
                </button>
              </div>
            )}
          </div>
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
            <h2 className="text-sm font-semibold">Historique d’activité & Audit</h2>
            <AuditTimeline logs={customerAudit} />
          </div>
        </div>
      )}

      <ModalShell open={editOpen} onClose={() => setEditOpen(false)} title={`Modifier — ${customer.name}`} maxWidth="max-w-lg">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          {edErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{edErr}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Nom *</label>
              <input type="text" required value={edName} onChange={(e) => setEdName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Segment *</label>
              <select value={edType} onChange={(e) => setEdType(e.target.value as Customer['type'])} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="RETAIL">RETAIL</option>
                <option value="B2B">B2B</option>
                <option value="VIP">VIP</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone *</label>
              <input type="text" required value={edPhone} onChange={(e) => setEdPhone(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Plafond crédit ({customer.currency})</label>
              <input type="number" step="0.01" min="0" value={edLimit} onChange={(e) => setEdLimit(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">NIF / Tax ID</label>
              <input type="text" value={edTaxId} onChange={(e) => setEdTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input type="email" value={edEmail} onChange={(e) => setEdEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={edAddress} onChange={(e) => setEdAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <textarea rows={2} value={edNotes} onChange={(e) => setEdNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingEdit} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">{savingEdit ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell open={payOpen} onClose={() => setPayOpen(false)} title="Encaisser un règlement client" subtitle={`Solde dû : ${customer.currentBalance} ${customer.currency}`} maxWidth="max-w-md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{payErr}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Montant *</label>
              <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={payCurrency} onChange={setPayCurrency} className="w-full py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Méthode *</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as Exclude<PaymentMethod, 'CUSTOMER_CREDIT'>)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="CASH">Espèces</option>
                <option value="BANK_TRANSFER">Virement</option>
                <option value="CARD">Carte</option>
                <option value="MONCASH">MonCash</option>
                <option value="NATCASH">NatCash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Référence</label>
              <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setPayOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingPay} className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md">{savingPay ? 'Enregistrement…' : 'Encaisser'}</button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={archiveConfirm}
        title={customer.isActive ? 'Archiver le client' : 'Réactiver le client'}
        message={
          customer.isActive
            ? `Archiver « ${customer.name} » ? Impossible tant qu’un solde débiteur subsiste.`
            : `Réactiver « ${customer.name} » ?`
        }
        confirmLabel={customer.isActive ? 'Archiver' : 'Réactiver'}
        danger={customer.isActive}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setArchiveConfirm(false)}
      />
    </div>
  );
}

type CashMovementFilter = 'ALL' | 'SALE_IN' | 'SESSION' | 'ADJUSTMENT';

export function CashManagementPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, language, hasPermission, reportingCurrency } = useAppStore();
  const canOperateCash = hasPermission('cash.open_close');
  const [movFilter, setMovFilter] = useState<CashMovementFilter>('ALL');

  const [movModalOpen, setMovModalOpen] = useState(false);
  const [movSessionId, setMovSessionId] = useState('');
  const [movType, setMovType] = useState<'CASH_IN' | 'CASH_OUT' | 'TRANSFER'>('CASH_IN');
  const [movCurrency, setMovCurrency] = useState<CurrencyCode>(reportingCurrency);
  const [movAmount, setMovAmount] = useState('');
  const [movTargetSessionId, setMovTargetSessionId] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movError, setMovError] = useState<string | null>(null);
  const [movSaving, setMovSaving] = useState(false);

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

  const openMovementModal = (preselectedSessionId?: string) => {
    const firstOpen = preselectedSessionId || openSessions[0]?.id || '';
    const otherOpen = openSessions.find((s) => s.id !== firstOpen)?.id || '';
    setMovSessionId(firstOpen);
    setMovTargetSessionId(otherOpen);
    setMovType('CASH_IN');
    setMovCurrency(reportingCurrency);
    setMovAmount('');
    setMovReason('');
    setMovError(null);
    setMovModalOpen(true);
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setMovError(null);
    setMovSaving(true);
    try {
      await apiClient.recordCashMovement({
        organizationId: activeOrganizationId,
        sessionId: movSessionId,
        type: movType,
        currency: movCurrency,
        amount: movAmount,
        reason: movReason,
        targetSessionId: movType === 'TRANSFER' ? movTargetSessionId : undefined,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['cashMovements'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setMovModalOpen(false);
      notifySuccess('Mouvement enregistré', `${movType} · ${movAmount} ${movCurrency}`);
    } catch (err) {
      const msg = (err as ApiError).message || 'Erreur lors de l’enregistrement.';
      setMovError(msg);
      notifyError('Mouvement refusé', msg);
    } finally {
      setMovSaving(false);
    }
  };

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
    { id: 'ADJUSTMENT', label: 'Entrées / Sorties / Transferts' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.cashManagement')}
        subtitle="Suivi en temps réel des tiroirs-caisses ouverts, entrées/sorties/transferts multi-devises et journal des mouvements."
        actions={
          <>
            {canOperateCash && openSessions.length > 0 && (
              <button
                type="button"
                onClick={() => openMovementModal()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Entrée / Sortie / Transfert
              </button>
            )}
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
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 dark:bg-slate-800 text-white rounded-md hover:bg-slate-800 transition-colors"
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
                label={cs.status === 'OPEN' ? 'Ouverte' : cs.reconciledAt ? 'Réconciliée' : 'Clôturée'}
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
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              {cs.status === 'OPEN' && canOperateCash ? (
                <button
                  type="button"
                  onClick={() => openMovementModal(cs.id)}
                  className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                >
                  + Mouvement fonds
                </button>
              ) : (
                <span className="text-slate-400">{cs.reconciledBy ? `Réconcilié : ${cs.reconciledBy}` : 'Session fermée'}</span>
              )}
              <button
                type="button"
                onClick={() => navigate('/cash/closing')}
                className="text-slate-600 dark:text-slate-300 font-medium hover:underline"
              >
                {cs.status === 'OPEN' ? 'Clôturer' : 'Voir Z-Report'}
              </button>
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
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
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

      <ModalShell
        open={movModalOpen}
        onClose={() => setMovModalOpen(false)}
        title="Opération de caisse (Entrée / Sortie / Transfert)"
        subtitle="Met à jour immédiatement le solde théorique de la session et génère une trace d’audit."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRecordMovement} className="space-y-4">
          {movError && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{movError}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Type d’opération *</label>
            <select
              value={movType}
              onChange={(e) => setMovType(e.target.value as 'CASH_IN' | 'CASH_OUT' | 'TRANSFER')}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              <option value="CASH_IN">Entrée de fonds (Apport caisse)</option>
              <option value="CASH_OUT">Sortie de fonds (Prélèvement / Dépôt coffre)</option>
              <option value="TRANSFER">Transfert inter-caisses</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Session source *</label>
            <select
              required
              value={movSessionId}
              onChange={(e) => setMovSessionId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              {openSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.registerName} ({s.expectedBalances[movCurrency] || '0.00'} {movCurrency})
                </option>
              ))}
            </select>
          </div>
          {movType === 'TRANSFER' && (
            <div>
              <label className="block text-xs font-medium mb-1">Caisse de destination *</label>
              <select
                required
                value={movTargetSessionId}
                onChange={(e) => setMovTargetSessionId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                <option value="">— Sélectionner une caisse ouverte —</option>
                {openSessions
                  .filter((s) => s.id !== movSessionId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.registerName} — {s.branchName}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Montant *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={movAmount}
                onChange={(e) => setMovAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={movCurrency} onChange={setMovCurrency} className="w-full py-2" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Motif justificatif *</label>
            <input
              type="text"
              required
              minLength={3}
              value={movReason}
              onChange={(e) => setMovReason(e.target.value)}
              placeholder="Ex. Remise en coffre fin de matinée"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setMovModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={movSaving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {movSaving ? 'Validation…' : 'Valider le mouvement'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function CashRegistersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, hasPermission } = useAppStore();
  const canManage = hasPermission('admin.branches');

  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReg, setEditingReg] = useState<CashRegister | null>(null);
  const [regBranchId, setRegBranchId] = useState(activeBranchId);
  const [regCode, setRegCode] = useState('');
  const [regName, setRegName] = useState('');
  const [regDeviceId, setRegDeviceId] = useState('');
  const [regStatus, setRegStatus] = useState<CashRegister['status']>('CLOSED');
  const [regError, setRegError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['registers', activeOrganizationId],
    queryFn: () => apiClient.getRegisters(activeOrganizationId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const filtered = data.filter((r) => (showArchived ? true : r.isActive !== false));

  const openCreate = () => {
    setEditingReg(null);
    setRegBranchId(activeBranchId || branches[0]?.id || '');
    setRegCode('');
    setRegName('');
    setRegDeviceId('');
    setRegStatus('CLOSED');
    setRegError(null);
    setModalOpen(true);
  };

  const openEdit = (reg: CashRegister) => {
    setEditingReg(reg);
    setRegBranchId(reg.branchId);
    setRegCode(reg.code);
    setRegName(reg.name);
    setRegDeviceId(reg.deviceId);
    setRegStatus(reg.status);
    setRegError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setSaving(true);
    try {
      if (editingReg) {
        await apiClient.updateCashRegister({
          organizationId: activeOrganizationId,
          registerId: editingReg.id,
          name: regName,
          deviceId: regDeviceId,
          status: editingReg.status === 'OPEN' ? undefined : regStatus,
        });
        notifySuccess('Caisse mise à jour', regName);
      } else {
        await apiClient.createCashRegister({
          organizationId: activeOrganizationId,
          branchId: regBranchId,
          code: regCode,
          name: regName,
          deviceId: regDeviceId,
        });
        notifySuccess('Caisse créée', regCode.toUpperCase());
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['registers'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setModalOpen(false);
    } catch (err) {
      const msg = (err as ApiError).message || 'Erreur lors de la sauvegarde.';
      setRegError(msg);
      notifyError('Action impossible', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (reg: CashRegister) => {
    try {
      await apiClient.updateCashRegister({
        organizationId: activeOrganizationId,
        registerId: reg.id,
        isActive: reg.isActive === false,
      });
      await queryClient.invalidateQueries({ queryKey: ['registers'] });
      notifySuccess(reg.isActive === false ? 'Caisse réactivée' : 'Caisse archivée', reg.name);
    } catch (err) {
      notifyError('Impossible de modifier la caisse', (err as ApiError).message);
    }
  };

  const cols: DataTableColumn<CashRegister>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    {
      key: 'name',
      header: 'Caisse',
      accessor: (r) => r.name,
      render: (r) => (
        <div>
          <span className="font-medium">{r.name}</span>
          {r.isActive === false && <span className="ml-2 text-[11px] text-slate-400">(Archivée)</span>}
        </div>
      ),
    },
    {
      key: 'branchId',
      header: 'Succursale',
      accessor: (r) => branches.find((b) => b.id === r.branchId)?.name || r.branchId,
    },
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
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (r: CashRegister) => r.id,
            render: (r: CashRegister) => (
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => openEdit(r)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Edit3 className="w-3 h-3" />
                  Modifier
                </button>
                <button
                  type="button"
                  disabled={r.status === 'OPEN'}
                  onClick={() => void handleToggleArchive(r)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Archive className="w-3 h-3" />
                  {r.isActive === false ? 'Réactiver' : 'Archiver'}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.cashRegisters')}
        subtitle="Postes de caisse physiques associés aux succursales et terminaux POS."
        actions={
          <>
            {canManage && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors"
              >
                <Plus className="w-4 h-4" />
                Nouvelle caisse
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/cash/opening')}
              className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {t('nav.cashOpening')}
            </button>
          </>
        }
      />

      <DataTable
        data={filtered}
        columns={cols}
        rowKey={(r) => r.id}
        exportFileName="caisses"
        toolbarExtra={
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Afficher archivées
          </label>
        }
      />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingReg ? `Modifier la caisse ${editingReg.code}` : 'Créer une caisse physique'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {regError && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{regError}</div>}
          {!editingReg && (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">Succursale *</label>
                <select
                  required
                  value={regBranchId}
                  onChange={(e) => setRegBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Code caisse *</label>
                <input
                  type="text"
                  required
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  placeholder="Ex. PAP-C03"
                  className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Nom de la caisse *</label>
            <input
              type="text"
              required
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="Ex. Caisse 03 — Comptoir Express"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Identifiant terminal</label>
            <input
              type="text"
              value={regDeviceId}
              onChange={(e) => setRegDeviceId(e.target.value)}
              placeholder="Ex. POS-PAP-03"
              className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          {editingReg && editingReg.status !== 'OPEN' && (
            <div>
              <label className="block text-xs font-medium mb-1">Statut opérationnel</label>
              <select
                value={regStatus}
                onChange={(e) => setRegStatus(e.target.value as CashRegister['status'])}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                <option value="CLOSED">Fermée (Disponible pour ouverture)</option>
                <option value="LOCKED">Verrouillée (Maintenance / Hors service)</option>
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>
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

  const closedRegisters = registers.filter((r) => r.status === 'CLOSED' && r.isActive !== false);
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['registers'] }),
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['cashMovements'] }),
      ]);
      notifySuccess('Session ouverte', `${created.registerName}`);
    } catch (error) {
      const msg = (error as ApiError).message;
      setErr(msg);
      notifyError('Ouverture impossible', msg);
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
                  tone={r.status === 'OPEN' ? 'success' : r.status === 'LOCKED' ? 'warning' : 'neutral'}
                  icon={r.status === 'OPEN' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  label={
                    r.status === 'OPEN'
                      ? 'Session active ouverte'
                      : r.status === 'LOCKED'
                      ? 'Verrouillée'
                      : 'Fermée — Prête à ouvrir'
                  }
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
                Aucune caisse fermée disponible pour ouverture dans cette société.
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
  const { activeOrganizationId, language } = useAppStore();
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['cashSessions', activeOrganizationId],
    queryFn: () => apiClient.getCashSessions(activeOrganizationId),
  });

  const openSessions = sessions.filter((s) => s.status === 'OPEN');
  const closedSessions = sessions.filter((s) => s.status === 'CLOSED');
  const [selectedId, setSelectedId] = useState('');
  const [countedHTG, setCountedHTG] = useState('');
  const [countedUSD, setCountedUSD] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [closedDone, setClosedDone] = useState<CashSession | null>(null);

  const [zReportSession, setZReportSession] = useState<CashSession | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<CashSession | null>(null);
  const [reconcileNotes, setReconcileNotes] = useState('');
  const [reconciling, setReconciling] = useState(false);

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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['registers'] }),
        queryClient.invalidateQueries({ queryKey: ['cashMovements'] }),
      ]);
      notifySuccess('Clôture Z validée', `${closed.registerName}`);
    } catch (error) {
      const msg = (error as ApiError).message;
      setErr(msg);
      notifyError('Clôture impossible', msg);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget) return;
    setReconciling(true);
    try {
      await apiClient.reconcileCashSession({
        organizationId: activeOrganizationId,
        sessionId: reconcileTarget.id,
        notes: reconcileNotes,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      notifySuccess('Écart réconcilié', `${reconcileTarget.registerName}`);
      setReconcileTarget(null);
      setReconcileNotes('');
    } catch (error) {
      notifyError('Réconciliation impossible', (error as ApiError).message);
    } finally {
      setReconciling(false);
    }
  };

  const closedCols: DataTableColumn<CashSession>[] = [
    { key: 'registerName', header: 'Caisse', accessor: (r) => r.registerName, render: (r) => <span className="font-semibold">{r.registerName}</span> },
    { key: 'cashierName', header: 'Caissier', accessor: (r) => r.cashierName },
    { key: 'closedAt', header: 'Clôturée le', accessor: (r) => r.closedAt || '', render: (r) => <span className="font-mono text-xs">{r.closedAt ? formatDateTime(r.closedAt, language) : '-'}</span> },
    { key: 'varHtg', header: 'Écart HTG', align: 'right', accessor: (r) => r.variance?.HTG || '0.00', render: (r) => <CurrencyDisplay amount={r.variance?.HTG || '0.00'} currency="HTG" className={compareMoney(r.variance?.HTG || '0', '0') === 0 ? 'text-emerald-600' : 'text-amber-600 font-semibold'} /> },
    { key: 'varUsd', header: 'Écart USD', align: 'right', accessor: (r) => r.variance?.USD || '0.00', render: (r) => <CurrencyDisplay amount={r.variance?.USD || '0.00'} currency="USD" className={compareMoney(r.variance?.USD || '0', '0') === 0 ? 'text-emerald-600' : 'text-amber-600 font-semibold'} /> },
    {
      key: 'reconciled',
      header: 'Réconciliation',
      accessor: (r) => (r.reconciledAt ? 'Réconciliée' : 'À réconcilier'),
      render: (r) => (
        <StatusText
          tone={r.reconciledAt ? 'success' : 'warning'}
          icon={r.reconciledAt ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          label={r.reconciledAt ? `Réconciliée (${r.reconciledBy})` : 'En attente'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Z-Report',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZReportSession(r)}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <FileText className="w-3 h-3" />
            Z-Report
          </button>
          {!r.reconciledAt && (
            <button
              type="button"
              onClick={() => {
                setReconcileTarget(r);
                setReconcileNotes('');
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded font-medium"
            >
              Réconcilier
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PermissionGuard permission="cash.open_close">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.cashClosing')}
          subtitle="Comptage physique multi-devises, calcul d’écart de caisse (Z-Report), réconciliation et verrouillage irréversible."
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
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Session {closedDone.registerName} clôturée et verrouillée
                </div>
                <button
                  type="button"
                  onClick={() => setZReportSession(closedDone)}
                  className="px-3 py-1.5 bg-slate-900 dark:bg-blue-600 text-white rounded-md font-medium"
                >
                  Ouvrir le Z-Report
                </button>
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
              Toutes les caisses de cette société sont actuellement clôturées. Consultez les Z-Reports ci-dessous.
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

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Historique des clôtures & Z-Reports ({closedSessions.length})
          </h2>
          <DataTable data={closedSessions} columns={closedCols} rowKey={(r) => r.id} exportFileName="z_reports" />
        </div>

        <ModalShell
          open={Boolean(zReportSession)}
          onClose={() => setZReportSession(null)}
          title={`Rapport Z — ${zReportSession?.registerName || ''}`}
          subtitle={`${zReportSession?.branchName || ''} · Caissier : ${zReportSession?.cashierName || ''}`}
          maxWidth="max-w-lg"
        >
          {zReportSession && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-slate-500">Ouverte le :</span>
                  <div className="font-mono font-semibold">{formatDateTime(zReportSession.openedAt, language)}</div>
                </div>
                <div>
                  <span className="text-slate-500">Clôturée le :</span>
                  <div className="font-mono font-semibold">{zReportSession.closedAt ? formatDateTime(zReportSession.closedAt, language) : '-'}</div>
                </div>
              </div>
              <table className="w-full text-left">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2">Devise</th>
                    <th className="py-2 text-right">Ouverture</th>
                    <th className="py-2 text-right">Attendu</th>
                    <th className="py-2 text-right">Compté</th>
                    <th className="py-2 text-right">Écart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(['HTG', 'USD'] as CurrencyCode[]).map((cur) => (
                    <tr key={cur}>
                      <td className="py-2 font-mono font-semibold">{cur}</td>
                      <td className="py-2 text-right"><CurrencyDisplay amount={zReportSession.openingBalances[cur]} currency={cur} /></td>
                      <td className="py-2 text-right"><CurrencyDisplay amount={zReportSession.expectedBalances[cur]} currency={cur} /></td>
                      <td className="py-2 text-right"><CurrencyDisplay amount={zReportSession.countedBalances?.[cur] || '0.00'} currency={cur} /></td>
                      <td className="py-2 text-right font-bold"><CurrencyDisplay amount={zReportSession.variance?.[cur] || '0.00'} currency={cur} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {zReportSession.notes && (
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Observations :</span> {zReportSession.notes}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 no-print">
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer Z-Report
                </button>
                <button type="button" onClick={() => setZReportSession(null)} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">
                  Fermer
                </button>
              </div>
            </div>
          )}
        </ModalShell>

        <ModalShell
          open={Boolean(reconcileTarget)}
          onClose={() => setReconcileTarget(null)}
          title="Réconcilier la session de caisse"
          subtitle={`${reconcileTarget?.registerName || ''} — Validation définitive des écarts`}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleReconcile} className="space-y-4">
            <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Écart HTG</span>
                <CurrencyDisplay amount={reconcileTarget?.variance?.HTG || '0.00'} currency="HTG" className="font-bold" />
              </div>
              <div className="flex justify-between">
                <span>Écart USD</span>
                <CurrencyDisplay amount={reconcileTarget?.variance?.USD || '0.00'} currency="USD" className="font-bold" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Justification / Notes de réconciliation</label>
              <textarea
                rows={2}
                value={reconcileNotes}
                onChange={(e) => setReconcileNotes(e.target.value)}
                placeholder="Ex. Écart vérifié et imputé en différence de caisse"
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setReconcileTarget(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={reconciling} className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-60">
                {reconciling ? 'Validation…' : 'Confirmer la réconciliation'}
              </button>
            </div>
          </form>
        </ModalShell>
      </div>
    </PermissionGuard>
  );
}

export function ExpensesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, reportingCurrency, hasPermission, language } = useAppStore();
  const canCreate = hasPermission('cash.open_close');
  const canApprove =
    hasPermission('purchasing.approve') || hasPermission('accounting.post') || hasPermission('cash.open_close');
  const canPay = hasPermission('cash.open_close') || hasPermission('accounting.post');

  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseRecord['status']>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [category, setCategory] = useState('Logistique & Transport');
  const [description, setDescription] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [documentRef, setDocumentRef] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(reportingCurrency);
  const [expenseDate, setExpenseDate] = useState('2026-12-14');
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<ExpenseRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [payTarget, setPayTarget] = useState<ExpenseRecord | null>(null);
  const [paySessionId, setPaySessionId] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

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
  const { data: sessions = [] } = useQuery({
    queryKey: ['cashSessions', activeOrganizationId],
    queryFn: () => apiClient.getCashSessions(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const activeBranch = branches.find((b) => b.id === activeBranchId) || branches[0];
  const openSessions = sessions.filter((s) => s.status === 'OPEN');

  const openCreateModal = () => {
    setEditingExpense(null);
    setErr(null);
    setCategory('Logistique & Transport');
    setDescription('');
    setSupplierName('');
    setDocumentRef('');
    setAmount('');
    setCurrency(reportingCurrency);
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setSaveAsDraft(false);
    setModalOpen(true);
  };

  const openEditModal = (exp: ExpenseRecord) => {
    setEditingExpense(exp);
    setErr(null);
    setCategory(exp.category);
    setDescription(exp.description);
    setSupplierName(exp.supplierName || '');
    setDocumentRef(exp.documentRef || '');
    setAmount(exp.amount);
    setCurrency(exp.currency);
    setExpenseDate(exp.expenseDate);
    setSaveAsDraft(exp.status === 'DRAFT');
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editingExpense) {
        await apiClient.updateExpense({
          organizationId: activeOrganizationId,
          expenseId: editingExpense.id,
          branchId: activeBranch?.id || activeBranchId,
          branchName: activeBranch?.name || 'Siège',
          category,
          description,
          supplierName,
          documentRef,
          currency,
          amount,
          expenseDate,
        });
        notifySuccess('Dépense mise à jour', editingExpense.reference);
      } else {
        const created = await apiClient.createExpenseRecord({
          organizationId: activeOrganizationId,
          branchId: activeBranch?.id || activeBranchId,
          branchName: activeBranch?.name || 'Siège',
          category,
          description,
          supplierName,
          documentRef,
          currency,
          amount,
          expenseDate,
          initialStatus: saveAsDraft ? 'DRAFT' : 'PENDING',
        });
        notifySuccess(saveAsDraft ? 'Brouillon enregistré' : 'Dépense soumise', created.reference);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses', activeOrganizationId] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setModalOpen(false);
    } catch (error) {
      const msg = (error as ApiError).message;
      setErr(msg);
      notifyError('Enregistrement impossible', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (
    exp: ExpenseRecord,
    action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'PAY',
    opts?: { reason?: string; sessionId?: string }
  ) => {
    setProcessingId(exp.id);
    try {
      const updated = await apiClient.transitionExpense({
        organizationId: activeOrganizationId,
        expenseId: exp.id,
        action,
        reason: opts?.reason,
        sessionId: opts?.sessionId,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses', activeOrganizationId] }),
        queryClient.invalidateQueries({ queryKey: ['accountingEntries'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['cashMovements'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setRejectTarget(null);
      setRejectReason('');
      setPayTarget(null);
      setPaySessionId('');
      notifySuccess(`Dépense ${updated.reference}`, `Nouveau statut : ${updated.status}`);
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
    } finally {
      setProcessingId(null);
    }
  };

  const filtered = data.filter((e) => (statusFilter === 'ALL' ? true : e.status === statusFilter));

  const totalExpenses = data
    .filter((e) => e.status !== 'REJECTED')
    .reduce(
      (acc, e) =>
        addMoney(
          acc,
          convertCurrency(e.amount, e.currency, reportingCurrency, rates).convertedAmount
        ),
      '0.00'
    );
  const paidCount = data.filter((e) => e.status === 'PAID').length;
  const pendingCount = data.filter((e) => e.status === 'PENDING' || e.status === 'DRAFT').length;

  const categorySummary = Object.entries(
    data
      .filter((e) => e.status !== 'REJECTED')
      .reduce<Record<string, { count: number; total: string }>>((acc, e) => {
        const conv = convertCurrency(e.amount, e.currency, reportingCurrency, rates).convertedAmount;
        const curr = acc[e.category] || { count: 0, total: '0.00' };
        acc[e.category] = { count: curr.count + 1, total: addMoney(curr.total, conv) };
        return acc;
      }, {})
  );

  const cols: DataTableColumn<ExpenseRecord>[] = [
    {
      key: 'reference',
      header: 'Référence',
      accessor: (r) => r.reference,
      render: (r) => (
        <div>
          <div className="font-mono font-semibold">{r.reference}</div>
          {r.documentRef && <div className="text-[11px] font-mono text-slate-400">Pièce: {r.documentRef}</div>}
        </div>
      ),
    },
    { key: 'expenseDate', header: 'Date', accessor: (r) => r.expenseDate, render: (r) => <span className="font-mono text-xs">{r.expenseDate}</span> },
    { key: 'category', header: 'Catégorie', accessor: (r) => r.category },
    {
      key: 'description',
      header: 'Libellé / Fournisseur',
      accessor: (r) => r.description,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.description}</div>
          {r.supplierName && <div className="text-[11px] text-slate-500">{r.supplierName}</div>}
          {r.rejectionReason && <div className="text-[11px] text-red-600">Motif rejet : {r.rejectionReason}</div>}
        </div>
      ),
    },
    { key: 'amount', header: 'Montant', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={
            r.status === 'PAID' || r.status === 'APPROVED'
              ? 'success'
              : r.status === 'REJECTED'
              ? 'danger'
              : r.status === 'DRAFT'
              ? 'neutral'
              : 'warning'
          }
          icon={r.status === 'PENDING' || r.status === 'DRAFT' ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Workflow',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {(r.status === 'DRAFT' || r.status === 'REJECTED') && canCreate && (
            <>
              <button
                type="button"
                onClick={() => openEditModal(r)}
                className="px-2 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 rounded"
              >
                Modifier
              </button>
              <button
                type="button"
                disabled={processingId === r.id}
                onClick={() => void handleTransition(r, 'SUBMIT')}
                className="px-2 py-1 text-[11px] font-semibold bg-blue-600 text-white rounded"
              >
                Soumettre
              </button>
            </>
          )}
          {r.status === 'PENDING' && canApprove && (
            <>
              <button
                type="button"
                disabled={processingId === r.id}
                onClick={() => void handleTransition(r, 'APPROVE')}
                className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded"
              >
                Approuver
              </button>
              <button
                type="button"
                disabled={processingId === r.id}
                onClick={() => {
                  setRejectTarget(r);
                  setRejectReason('');
                }}
                className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded"
              >
                Rejeter
              </button>
            </>
          )}
          {r.status === 'APPROVED' && canPay && (
            <button
              type="button"
              disabled={processingId === r.id}
              onClick={() => {
                setPayTarget(r);
                setPaySessionId(openSessions[0]?.id || '');
              }}
              className="px-2 py-1 text-[11px] font-semibold bg-indigo-600 text-white rounded"
            >
              Décaisser / Payer
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.expenses')}
        subtitle="Cycle complet des dépenses (Brouillon → Validation → Décaissement comptabilisé) et ventilation par catégorie."
        actions={
          canCreate ? (
            <button
              type="button"
              onClick={openCreateModal}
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
        <KpiCard label="Dépenses payées & comptabilisées" value={formatNumber(paidCount, language)} tone="success" />
        <KpiCard
          label="Brouillons / En attente"
          value={formatNumber(pendingCount, language)}
          tone={pendingCount > 0 ? 'warning' : 'default'}
        />
      </div>

      {categorySummary.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
            Ventilation par catégorie ({reportingCurrency})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {categorySummary.map(([cat, info]) => (
              <div key={cat} className="p-2.5 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
                <div className="font-medium text-slate-700 dark:text-slate-300 truncate">{cat}</div>
                <div className="flex items-baseline justify-between mt-1">
                  <CurrencyDisplay amount={info.total} currency={reportingCurrency} className="font-bold" />
                  <span className="text-[11px] text-slate-400">{info.count} dép.</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
        {(['ALL', 'DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAID'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              statusFilter === st
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {st === 'ALL' ? `Toutes (${data.length})` : st}
          </button>
        ))}
      </div>

      <DataTable data={filtered} columns={cols} rowKey={(r) => r.id} exportFileName="depenses" />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingExpense ? `Modifier ${editingExpense.reference}` : 'Enregistrer une dépense'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Catégorie *</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              <option value="Logistique & Transport">Logistique & Transport</option>
              <option value="Carburant & Génératrice">Carburant & Génératrice</option>
              <option value="Télécoms & Fibre">Télécoms & Fibre</option>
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
              <label className="block text-xs font-medium mb-1">Fournisseur / Bénéficiaire</label>
              <input type="text" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Ex: Station Total" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Réf. justificatif / Pièce</label>
              <input type="text" value={documentRef} onChange={(e) => setDocumentRef(e.target.value)} placeholder="Ex: FACT-8821.pdf" className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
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
          {!editingExpense && (
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={saveAsDraft} onChange={(e) => setSaveAsDraft(e.target.checked)} className="rounded border-slate-300" />
              Enregistrer comme brouillon (DRAFT) sans soumettre
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Rejeter ${rejectTarget?.reference || ''}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectTarget) void handleTransition(rejectTarget, 'REJECT', { reason: rejectReason });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Motif du rejet *</label>
            <textarea
              rows={2}
              required
              minLength={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ex. Justificatif manquant ou montant hors budget"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={Boolean(processingId)} className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md">
              Confirmer le rejet
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Décaisser ${payTarget?.reference || ''}`}
        subtitle="Génère automatiquement l’écriture comptable (Charge -> Trésorerie) et optionnellement une sortie de caisse."
        maxWidth="max-w-md"
      >
        {payTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleTransition(payTarget, 'PAY', { sessionId: paySessionId || undefined });
            }}
            className="space-y-4 text-xs"
          >
            <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 flex justify-between">
              <span>{payTarget.description}</span>
              <CurrencyDisplay amount={payTarget.amount} currency={payTarget.currency} className="font-bold" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Source de décaissement</label>
              <select
                value={paySessionId}
                onChange={(e) => setPaySessionId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                <option value="">Trésorerie / Virement bancaire (hors tiroir caisse)</option>
                {openSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    Tiroir {s.registerName} ({s.branchName})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={Boolean(processingId)} className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md">
                Confirmer le paiement
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

export function PaymentsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, language, hasPermission } = useAppStore();
  const canRecord =
    hasPermission('cash.open_close') || hasPermission('accounting.post') || hasPermission('customers.credit');
  const canReconcile = hasPermission('cash.open_close') || hasPermission('accounting.post');
  const canConfigure = hasPermission('settings.manage');

  const [activeTab, setActiveTab] = useState<'LEDGER' | 'METHODS'>('LEDGER');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailPayment, setDetailPayment] = useState<PaymentRecord | null>(null);

  const [payMethod, setPayMethod] = useState<PaymentMethod>('MONCASH');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>(reportingCurrency);
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payErr, setPayErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reconcileNotes, setReconcileNotes] = useState('');

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['paymentRecords', activeOrganizationId],
    queryFn: () => apiClient.getPaymentRecords(activeOrganizationId),
  });
  const { data: methodConfigs = [] } = useQuery({
    queryKey: ['paymentMethods', activeOrganizationId],
    queryFn: () => apiClient.getPaymentMethodConfigs(activeOrganizationId),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const totalCollected = rows.reduce(
    (acc, r) =>
      addMoney(
        acc,
        convertCurrency(r.amount, r.currency, reportingCurrency, rates).convertedAmount
      ),
    '0.00'
  );
  const reconciledCount = rows.filter((r) => r.status === 'RECONCILED').length;
  const mobileMoneyCount = rows.filter((r) => r.method === 'MONCASH' || r.method === 'NATCASH').length;

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayErr(null);
    setSaving(true);
    try {
      await apiClient.createPaymentRecord({
        organizationId: activeOrganizationId,
        method: payMethod,
        currency: payCurrency,
        amount: payAmount,
        reference: payRef,
        customerId: payCustomerId || undefined,
        notes: payNotes,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['paymentRecords'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setCreateOpen(false);
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      notifySuccess('Règlement enregistré', `${payAmount} ${payCurrency} (${payMethod})`);
    } catch (err) {
      const msg = (err as ApiError).message || 'Erreur lors de l’enregistrement.';
      setPayErr(msg);
      notifyError('Enregistrement refusé', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async (payment: PaymentRecord) => {
    try {
      const updated = await apiClient.reconcilePaymentRecord({
        organizationId: activeOrganizationId,
        paymentId: payment.id,
        status: 'RECONCILED',
        notes: reconcileNotes,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['paymentRecords'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setDetailPayment(updated);
      setReconcileNotes('');
      notifySuccess('Règlement réconcilié', updated.receiptNumber || updated.reference || updated.id.slice(0, 8));
    } catch (err) {
      notifyError('Réconciliation impossible', (err as ApiError).message);
    }
  };

  const handleUpdateMethodConfig = async (
    cfg: PaymentMethodConfig,
    patch: { isEnabled?: boolean; requiresReference?: boolean; feePercent?: string }
  ) => {
    try {
      await apiClient.updatePaymentMethodConfig({
        organizationId: activeOrganizationId,
        method: cfg.method,
        ...patch,
      });
      await queryClient.invalidateQueries({ queryKey: ['paymentMethods'] });
      notifySuccess('Méthode mise à jour', cfg.label);
    } catch (err) {
      notifyError('Modification impossible', (err as ApiError).message);
    }
  };

  const cols: DataTableColumn<PaymentRecord>[] = [
    { key: 'paidAt', header: 'Date', accessor: (r) => r.paidAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.paidAt, language)}</span> },
    { key: 'receiptNumber', header: 'Facture / Client', accessor: (r) => r.receiptNumber || r.customerName || '-', render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.receiptNumber || r.customerName || 'Divers'}</span> },
    { key: 'method', header: 'Mode', accessor: (r) => t(`pos.paymentMethods.${r.method}`) },
    { key: 'reference', header: 'Référence', accessor: (r) => r.reference || '-', render: (r) => <span className="font-mono text-xs">{r.reference || '-'}</span> },
    { key: 'amount', header: 'Montant reçu', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: 'baseAmount', header: 'Contre-valeur base', align: 'right', accessor: (r) => Number(r.baseAmount), render: (r) => <CurrencyDisplay amount={r.baseAmount} currency={r.baseCurrency} /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'RECONCILED' ? 'success' : r.status === 'REFUNDED' ? 'danger' : 'info'}
          icon={r.status === 'RECONCILED' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.payments')}
        subtitle="Journal des encaissements, réconciliation manuelle des références et configuration des moyens de paiement."
        actions={
          <div className="flex items-center gap-2">
            {canRecord && (
              <button
                type="button"
                onClick={() => {
                  setPayErr(null);
                  setPayCurrency(reportingCurrency);
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md"
              >
                <Plus className="w-4 h-4" />
                Enregistrer un règlement
              </button>
            )}
          </div>
        }
      />

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('LEDGER')}
          className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
            activeTab === 'LEDGER'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Journal des paiements ({rows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('METHODS')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
            activeTab === 'METHODS'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Configuration des méthodes ({methodConfigs.length})
        </button>
      </div>

      {activeTab === 'LEDGER' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard
              label={`Volume encaissé (${reportingCurrency})`}
              value={<CurrencyDisplay amount={totalCollected} currency={reportingCurrency} />}
            />
            <KpiCard label="Règlements réconciliés" value={`${reconciledCount} / ${rows.length}`} tone="success" />
            <KpiCard label="Transactions Mobile Money" value={formatNumber(mobileMoneyCount, language)} />
          </div>
          <DataTable
            data={rows}
            columns={cols}
            rowKey={(r) => r.id}
            onRowClick={(r) => {
              setDetailPayment(r);
              setReconcileNotes(r.notes || '');
            }}
            exportFileName="paiements"
          />
        </>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {methodConfigs.map((cfg) => (
            <div key={cfg.method} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{cfg.label}</div>
                  <div className="font-mono text-slate-400">{cfg.method}</div>
                </div>
                <StatusText
                  tone={cfg.isEnabled ? 'success' : 'neutral'}
                  label={cfg.isEnabled ? 'Actif' : 'Désactivé'}
                />
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-600 dark:text-slate-400">Activé en caisse POS</span>
                  <input
                    type="checkbox"
                    disabled={!canConfigure}
                    checked={cfg.isEnabled}
                    onChange={(e) => void handleUpdateMethodConfig(cfg, { isEnabled: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-600 dark:text-slate-400">Référence transaction obligatoire</span>
                  <input
                    type="checkbox"
                    disabled={!canConfigure}
                    checked={cfg.requiresReference}
                    onChange={(e) => void handleUpdateMethodConfig(cfg, { requiresReference: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                </label>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Frais indicatifs (%)</span>
                  <span className="font-mono font-semibold">{cfg.feePercent || '0.00'}%</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ModalShell
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Enregistrer un règlement"
        subtitle="Saisie directe d’un paiement reçu (sans confirmation externe simulée)."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreatePayment} className="space-y-4">
          {payErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{payErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Mode de paiement *</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              {methodConfigs
                .filter((m) => m.isEnabled)
                .map((m) => (
                  <option key={m.method} value={m.method}>
                    {m.label}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Montant *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={payCurrency} onChange={setPayCurrency} className="w-full py-2" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Référence transaction {methodConfigs.find((m) => m.method === payMethod)?.requiresReference ? '*' : '(optionnel)'}
            </label>
            <input
              type="text"
              required={Boolean(methodConfigs.find((m) => m.method === payMethod)?.requiresReference)}
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Ex. MC-982451 / VIR-2026"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Client associé (optionnel)</label>
            <select
              value={payCustomerId}
              onChange={(e) => setPayCustomerId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              <option value="">— Encaissement divers —</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(detailPayment)}
        onClose={() => setDetailPayment(null)}
        title="Détail & Réconciliation du règlement"
        subtitle={detailPayment?.receiptNumber || detailPayment?.reference || detailPayment?.id}
        maxWidth="max-w-md"
      >
        {detailPayment && (
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Mode</span>
                <span className="font-semibold">{t(`pos.paymentMethods.${detailPayment.method}`)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Montant</span>
                <CurrencyDisplay amount={detailPayment.amount} currency={detailPayment.currency} className="font-bold" />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Référence</span>
                <span className="font-mono">{detailPayment.reference || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Statut</span>
                <StatusText tone={detailPayment.status === 'RECONCILED' ? 'success' : 'info'} label={detailPayment.status} />
              </div>
              {detailPayment.reconciledAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Réconcilié le</span>
                  <span className="font-mono">{formatDateTime(detailPayment.reconciledAt, language)}</span>
                </div>
              )}
            </div>

            {canReconcile && detailPayment.status !== 'RECONCILED' && detailPayment.status !== 'REFUNDED' && (
              <div className="space-y-2">
                <label className="block text-xs font-medium">Notes de rapprochement bancaire / mobile</label>
                <input
                  type="text"
                  value={reconcileNotes}
                  onChange={(e) => setReconcileNotes(e.target.value)}
                  placeholder="Ex. Confirmé sur relevé MonCash / Banque"
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {detailPayment.saleId && (
                <button
                  type="button"
                  onClick={() => navigate(`/sales/${detailPayment.saleId}`)}
                  className="px-3 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md font-medium"
                >
                  Ouvrir la facture
                </button>
              )}
              {canReconcile && detailPayment.status !== 'RECONCILED' && detailPayment.status !== 'REFUNDED' && (
                <button
                  type="button"
                  onClick={() => void handleReconcile(detailPayment)}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md"
                >
                  Marquer réconcilié
                </button>
              )}
            </div>
          </div>
        )}
      </ModalShell>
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
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canPost = hasPermission('accounting.post');

  const [activeTab, setActiveTab] = useState<'ENTRIES' | 'ACCOUNTS' | 'STATEMENTS' | 'PERIODS'>('ENTRIES');
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [journalCode, setJournalCode] = useState('J-OD');
  const [entryRef, setEntryRef] = useState('');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryDraft, setEntryDraft] = useState(false);
  const [entryLines, setEntryLines] = useState<Array<{ accountCode: string; debit: string; credit: string }>>([
    { accountCode: '', debit: '', credit: '0.00' },
    { accountCode: '', debit: '0.00', credit: '' },
  ]);
  const [entryErr, setEntryErr] = useState<string | null>(null);
  const [savingEntry, setSavingEntry] = useState(false);

  const [reverseTarget, setReverseTarget] = useState<AccountingEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<AccountingAccount | null>(null);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accClass, setAccClass] = useState<AccountingAccount['accountClass']>('EXPENSE');
  const [accErr, setAccErr] = useState<string | null>(null);
  const [savingAcc, setSavingAcc] = useState(false);

  const [periodModalOpen, setPeriodModalOpen] = useState(false);
  const [perCode, setPerCode] = useState('2027-01');
  const [perName, setPerName] = useState('Janvier 2027');
  const [perStart, setPerStart] = useState('2027-01-01');
  const [perEnd, setPerEnd] = useState('2027-01-31');

  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['accounts', activeOrganizationId],
    queryFn: () => apiClient.getAccounts(activeOrganizationId),
  });
  const { data: entries = [] } = useQuery({
    queryKey: ['accountingEntries', activeOrganizationId],
    queryFn: () => apiClient.getAccountingEntries(activeOrganizationId),
  });
  const { data: periods = [] } = useQuery({
    queryKey: ['accountingPeriods', activeOrganizationId],
    queryFn: () => apiClient.getAccountingPeriods(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const orgCurrency = accounts[0]?.currency || 'HTG';
  const activeAccounts = accounts.filter((a) => a.isActive !== false);
  const totalDebit = entries.reduce((acc, e) => addMoney(acc, e.totalDebit), '0.00');
  const totalCredit = entries.reduce((acc, e) => addMoney(acc, e.totalCredit), '0.00');
  const imbalance = subMoney(totalDebit, totalCredit);

  const draftDebitSum = entryLines.reduce((acc, l) => addMoney(acc, Number(l.debit) > 0 ? l.debit : '0'), '0.00');
  const draftCreditSum = entryLines.reduce((acc, l) => addMoney(acc, Number(l.credit) > 0 ? l.credit : '0'), '0.00');
  const draftBalanced = compareMoney(draftDebitSum, '0') > 0 && compareMoney(draftDebitSum, draftCreditSum) === 0;

  // Trial Balance & Financial Statements aggregation
  const assetsTotal = accounts.filter((a) => a.accountClass === 'ASSET').reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const liabilitiesTotal = accounts.filter((a) => a.accountClass === 'LIABILITY').reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const equityTotal = accounts.filter((a) => a.accountClass === 'EQUITY').reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const revenueTotal = accounts.filter((a) => a.accountClass === 'REVENUE').reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const expenseTotal = accounts.filter((a) => a.accountClass === 'EXPENSE').reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const netResult = subMoney(revenueTotal, expenseTotal);

  const handleOpenEntryModal = () => {
    setEntryErr(null);
    setEntryRef('');
    setEntryDesc('');
    setEntryDraft(false);
    setEntryLines([
      { accountCode: activeAccounts[0]?.code || '', debit: '', credit: '0.00' },
      { accountCode: activeAccounts[1]?.code || activeAccounts[0]?.code || '', debit: '0.00', credit: '' },
    ]);
    setEntryModalOpen(true);
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setEntryErr(null);
    setSavingEntry(true);
    try {
      const created = await apiClient.createJournalEntry({
        organizationId: activeOrganizationId,
        journalCode,
        reference: entryRef,
        description: entryDesc,
        currency: orgCurrency,
        lines: entryLines.map((l) => ({
          accountCode: l.accountCode,
          debit: l.debit || '0.00',
          credit: l.credit || '0.00',
        })),
        saveAsDraft: entryDraft,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accountingEntries'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setEntryModalOpen(false);
      notifySuccess(entryDraft ? 'Brouillon enregistré' : 'Écriture comptabilisée', created.entryNumber);
    } catch (err) {
      const msg = (err as ApiError).message;
      setEntryErr(msg);
      notifyError('Écriture refusée', msg);
    } finally {
      setSavingEntry(false);
    }
  };

  const handleTransitionEntry = async (
    entry: AccountingEntry,
    action: 'VALIDATE' | 'POST' | 'REVERSE',
    reason?: string
  ) => {
    try {
      const res = await apiClient.transitionJournalEntry({
        organizationId: activeOrganizationId,
        entryId: entry.id,
        action,
        reason,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accountingEntries'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setReverseTarget(null);
      setReverseReason('');
      notifySuccess('Écriture mise à jour', `${res.entryNumber} (${res.status})`);
    } catch (err) {
      notifyError('Opération impossible', (err as ApiError).message);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccErr(null);
    setSavingAcc(true);
    try {
      if (editingAcc) {
        await apiClient.updateAccountingAccount({
          organizationId: activeOrganizationId,
          accountId: editingAcc.id,
          name: accName,
          accountClass: accClass,
        });
        notifySuccess('Compte mis à jour', editingAcc.code);
      } else {
        const created = await apiClient.createAccountingAccount({
          organizationId: activeOrganizationId,
          code: accCode,
          name: accName,
          accountClass: accClass,
          currency: orgCurrency,
        });
        notifySuccess('Compte créé', `${created.code} — ${created.name}`);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setAccModalOpen(false);
    } catch (err) {
      setAccErr((err as ApiError).message);
    } finally {
      setSavingAcc(false);
    }
  };

  const handleCreatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const p = await apiClient.createAccountingPeriod({
        organizationId: activeOrganizationId,
        code: perCode,
        name: perName,
        startDate: perStart,
        endDate: perEnd,
      });
      await queryClient.invalidateQueries({ queryKey: ['accountingPeriods'] });
      setPeriodModalOpen(false);
      notifySuccess('Période ouverte', p.code);
    } catch (err) {
      notifyError('Création impossible', (err as ApiError).message);
    }
  };

  const accCols: DataTableColumn<AccountingAccount>[] = [
    { key: 'code', header: 'Compte', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Intitulé', accessor: (r) => r.name },
    { key: 'accountClass', header: 'Classe', accessor: (r) => r.accountClass },
    { key: 'balance', header: 'Solde', align: 'right', accessor: (r) => Number(r.balance), render: (r) => <CurrencyDisplay amount={r.balance} currency={r.currency} className="font-semibold" /> },
    {
      key: 'status',
      header: 'État',
      accessor: (r) => (r.isActive !== false ? 'Actif' : 'Archivé'),
      render: (r) => <StatusText tone={r.isActive !== false ? 'success' : 'neutral'} label={r.isActive !== false ? 'Actif' : 'Archivé'} />,
    },
    ...(canPost
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (r: AccountingAccount) => r.id,
            render: (r: AccountingAccount) => (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => {
                    setEditingAcc(r);
                    setAccCode(r.code);
                    setAccName(r.name);
                    setAccClass(r.accountClass);
                    setAccErr(null);
                    setAccModalOpen(true);
                  }}
                  className="px-2 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded"
                >
                  Modifier
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiClient.updateAccountingAccount({
                        organizationId: activeOrganizationId,
                        accountId: r.id,
                        isActive: r.isActive === false,
                      });
                      await queryClient.invalidateQueries({ queryKey: ['accounts'] });
                      notifySuccess(r.isActive === false ? 'Compte réactivé' : 'Compte archivé', r.code);
                    } catch (err) {
                      notifyError('Action refusée', (err as ApiError).message);
                    }
                  }}
                  className="px-2 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded"
                >
                  {r.isActive === false ? 'Réactiver' : 'Archiver'}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <PermissionGuard permission="accounting.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.accounting')}
          subtitle="Plan comptable, grand-livre en partie double strict, contre-passations, balance générale et clôture de périodes."
          actions={
            canPost ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingAcc(null);
                    setAccCode('');
                    setAccName('');
                    setAccClass('EXPENSE');
                    setAccErr(null);
                    setAccModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nouveau compte
                </button>
                <button
                  type="button"
                  onClick={handleOpenEntryModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
                >
                  <Plus className="w-4 h-4" />
                  Écriture manuelle
                </button>
              </div>
            ) : undefined
          }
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

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
          {(
            [
              { id: 'ENTRIES', label: `Grand-livre (${entries.length})` },
              { id: 'ACCOUNTS', label: `Plan comptable (${accounts.length})` },
              { id: 'STATEMENTS', label: 'Balance & États' },
              { id: 'PERIODS', label: `Périodes (${periods.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'ENTRIES' && (
          <div className="space-y-3">
            {entries.map((entry: AccountingEntry) => (
              <div key={entry.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <div>
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{entry.entryNumber}</span> · {entry.journalCode} · {entry.description}
                    <span className="ml-2 text-slate-400 font-mono">({entry.reference})</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusText
                      tone={entry.status === 'POSTED' ? 'success' : entry.status === 'REVERSED' ? 'danger' : 'warning'}
                      icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      label={`${entry.status} · ${entry.totalDebit} = ${entry.totalCredit} ${entry.currency}`}
                    />
                    {canPost && entry.status === 'DRAFT' && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionEntry(entry, 'VALIDATE')}
                        className="px-2 py-1 text-[11px] bg-blue-50 text-blue-700 rounded font-medium"
                      >
                        Valider
                      </button>
                    )}
                    {canPost && (entry.status === 'DRAFT' || entry.status === 'VALIDATED') && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionEntry(entry, 'POST')}
                        className="px-2 py-1 text-[11px] bg-emerald-600 text-white rounded font-semibold"
                      >
                        Comptabiliser
                      </button>
                    )}
                    {canPost && entry.status === 'POSTED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReverseTarget(entry);
                          setReverseReason('');
                        }}
                        className="px-2 py-1 text-[11px] bg-amber-100 text-amber-800 rounded font-medium"
                      >
                        Contre-passer
                      </button>
                    )}
                  </div>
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
        )}

        {activeTab === 'ACCOUNTS' && (
          <DataTable data={accounts} columns={accCols} rowKey={(r) => r.id} exportFileName="plan_comptable" />
        )}

        {activeTab === 'STATEMENTS' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold">Bilan synthétique (Actif / Passif)</h3>
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Total Actifs (Trésorerie, Clients, Stocks)</span>
                  <CurrencyDisplay amount={assetsTotal} currency={orgCurrency} className="font-bold" />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Total Passifs / Dettes (Fournisseurs, Taxes)</span>
                  <CurrencyDisplay amount={liabilitiesTotal} currency={orgCurrency} className="font-semibold" />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Capitaux propres</span>
                  <CurrencyDisplay amount={equityTotal} currency={orgCurrency} className="font-semibold" />
                </div>
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold">Compte de Résultat (Produits & Charges)</h3>
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Produits d’exploitation (Ventes)</span>
                  <CurrencyDisplay amount={revenueTotal} currency={orgCurrency} className="font-bold text-emerald-600" />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Charges & CMV</span>
                  <CurrencyDisplay amount={expenseTotal} currency={orgCurrency} className="font-semibold text-amber-600" />
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 font-semibold">
                  <span>Résultat net comptable</span>
                  <CurrencyDisplay
                    amount={netResult}
                    currency={orgCurrency}
                    className={compareMoney(netResult, '0') >= 0 ? 'text-emerald-600' : 'text-red-600'}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'PERIODS' && (
          <div className="space-y-4">
            {canPost && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setPeriodModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nouvelle période
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {periods.map((p: AccountingPeriod) => (
                <div key={p.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sm">{p.code}</span>
                    <StatusText tone={p.status === 'OPEN' ? 'success' : 'neutral'} label={p.status === 'OPEN' ? 'Ouverte' : 'Clôturée'} />
                  </div>
                  <div className="font-medium">{p.name}</div>
                  <div className="text-slate-500 font-mono">{p.startDate} → {p.endDate}</div>
                  {p.closedAt && <div className="text-[11px] text-slate-400">Clôturée le {formatDateTime(p.closedAt, language)}</div>}
                  {canPost && p.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiClient.closeAccountingPeriod({ organizationId: activeOrganizationId, periodId: p.id });
                          await queryClient.invalidateQueries({ queryKey: ['accountingPeriods'] });
                          notifySuccess('Période clôturée', p.code);
                        } catch (err) {
                          notifyError('Clôture refusée', (err as ApiError).message);
                        }
                      }}
                      className="w-full mt-2 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded"
                    >
                      Clôturer la période
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <ModalShell
          open={entryModalOpen}
          onClose={() => setEntryModalOpen(false)}
          title="Nouvelle écriture comptable"
          subtitle="Saisie en partie double stricte (Total Débit = Total Crédit)."
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleCreateEntry} className="space-y-4 text-xs">
            {entryErr && <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded">{entryErr}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium mb-1">Journal</label>
                <select value={journalCode} onChange={(e) => setJournalCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                  <option value="J-OD">J-OD (Opérations Diverses)</option>
                  <option value="J-VTE">J-VTE (Ventes)</option>
                  <option value="J-ACH">J-ACH (Achats / Dépenses)</option>
                  <option value="J-BQ">J-BQ (Banque / Trésorerie)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Référence pièce *</label>
                <input type="text" required value={entryRef} onChange={(e) => setEntryRef(e.target.value)} placeholder="OD-2026-014" className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-medium mb-1">Libellé écriture *</label>
                <input type="text" required value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} placeholder="Régularisation / Virement interne" className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span>Lignes comptables</span>
                <button
                  type="button"
                  onClick={() =>
                    setEntryLines((prev) => [...prev, { accountCode: activeAccounts[0]?.code || '', debit: '0.00', credit: '0.00' }])
                  }
                  className="text-blue-600 hover:underline"
                >
                  + Ajouter une ligne
                </button>
              </div>
              {entryLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.accountCode}
                    onChange={(e) =>
                      setEntryLines((prev) => prev.map((l, i) => (i === idx ? { ...l, accountCode: e.target.value } : l)))
                    }
                    className="col-span-6 px-2.5 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  >
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Débit"
                    value={line.debit}
                    onChange={(e) =>
                      setEntryLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, debit: e.target.value, credit: Number(e.target.value) > 0 ? '0.00' : l.credit } : l))
                      )
                    }
                    className="col-span-2 px-2 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Crédit"
                    value={line.credit}
                    onChange={(e) =>
                      setEntryLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, credit: e.target.value, debit: Number(e.target.value) > 0 ? '0.00' : l.debit } : l))
                      )
                    }
                    className="col-span-2 px-2 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={entryLines.length <= 2}
                    onClick={() => setEntryLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 px-2 py-2 text-red-600 disabled:opacity-30"
                  >
                    Retirer
                  </button>
                </div>
              ))}
              <div className={`p-2.5 rounded border flex justify-between font-mono ${draftBalanced ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                <span>Débit: {draftDebitSum} {orgCurrency}</span>
                <span>Crédit: {draftCreditSum} {orgCurrency}</span>
                <span>{draftBalanced ? 'ÉQUILIBRE OK' : 'DÉSÉQUILIBRÉE'}</span>
              </div>
            </div>

            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={entryDraft} onChange={(e) => setEntryDraft(e.target.checked)} className="rounded border-slate-300" />
              Enregistrer en brouillon (DRAFT) pour validation ultérieure
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setEntryModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={savingEntry || !draftBalanced} className="px-4 py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-50">
                {savingEntry ? 'Enregistrement…' : entryDraft ? 'Enregistrer brouillon' : 'Comptabiliser'}
              </button>
            </div>
          </form>
        </ModalShell>

        <ModalShell
          open={Boolean(reverseTarget)}
          onClose={() => setReverseTarget(null)}
          title={`Contre-passer ${reverseTarget?.entryNumber || ''}`}
          subtitle="Crée une écriture inverse sans jamais supprimer l’écriture d’origine."
          maxWidth="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reverseTarget) void handleTransitionEntry(reverseTarget, 'REVERSE', reverseReason);
            }}
            className="space-y-4 text-xs"
          >
            <div>
              <label className="block font-medium mb-1">Motif de contre-passation *</label>
              <input type="text" required minLength={3} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="Ex. Erreur d’imputation compte fournisseur" className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setReverseTarget(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-amber-600 text-white rounded-md">Générer la contre-passation</button>
            </div>
          </form>
        </ModalShell>

        <ModalShell
          open={accModalOpen}
          onClose={() => setAccModalOpen(false)}
          title={editingAcc ? `Modifier compte ${editingAcc.code}` : 'Nouveau compte comptable'}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleSaveAccount} className="space-y-4 text-xs">
            {accErr && <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded">{accErr}</div>}
            {!editingAcc && (
              <div>
                <label className="block font-medium mb-1">Numéro de compte *</label>
                <input type="text" required value={accCode} onChange={(e) => setAccCode(e.target.value)} placeholder="Ex: 602500" className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            )}
            <div>
              <label className="block font-medium mb-1">Intitulé *</label>
              <input type="text" required value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Ex: Frais bancaires & commissions TPE" className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block font-medium mb-1">Classe comptable *</label>
              <select value={accClass} onChange={(e) => setAccClass(e.target.value as AccountingAccount['accountClass'])} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="ASSET">ASSET (Actif)</option>
                <option value="LIABILITY">LIABILITY (Passif)</option>
                <option value="EQUITY">EQUITY (Capitaux propres)</option>
                <option value="REVENUE">REVENUE (Produits)</option>
                <option value="EXPENSE">EXPENSE (Charges)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setAccModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={savingAcc} className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-md">{savingAcc ? 'Enregistrement…' : t('common.save')}</button>
            </div>
          </form>
        </ModalShell>

        <ModalShell open={periodModalOpen} onClose={() => setPeriodModalOpen(false)} title="Nouvelle période comptable" maxWidth="max-w-md">
          <form onSubmit={handleCreatePeriod} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Code *</label>
                <input type="text" required value={perCode} onChange={(e) => setPerCode(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-medium mb-1">Libellé *</label>
                <input type="text" required value={perName} onChange={(e) => setPerName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Début *</label>
                <input type="date" required value={perStart} onChange={(e) => setPerStart(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block font-medium mb-1">Fin *</label>
                <input type="date" required value={perEnd} onChange={(e) => setPerEnd(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setPeriodModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-md">Créer période</button>
            </div>
          </form>
        </ModalShell>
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
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const canConfigure = hasPermission('settings.manage');

  const { data: orgs = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const org = orgs.find((o) => o.id === activeOrganizationId);
  const allCurrencies: CurrencyCode[] = ['HTG', 'USD', 'EUR', 'DOP'];

  const handleToggleCurrency = async (code: CurrencyCode) => {
    if (!org) return;
    const current = org.supportedCurrencies;
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    try {
      await apiClient.updateOrgCurrencies({
        organizationId: org.id,
        supportedCurrencies: next,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      notifySuccess('Devises mises à jour', next.join(' · '));
    } catch (err) {
      notifyError('Modification refusée', (err as ApiError).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.multiCurrency')}
        subtitle="Règles de devise de base comptable, activation des devises transactionnelles et conversion décimale immuable."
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

      {org && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              Activation des devises en caisse & facturation
            </div>
            {!canConfigure && <span className="text-slate-400">Lecture seule</span>}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {allCurrencies.map((code) => {
              const isBase = org.baseCurrency === code;
              const isEnabled = org.supportedCurrencies.includes(code);
              return (
                <label
                  key={code}
                  className={`flex items-center justify-between p-3 rounded border cursor-pointer ${
                    isEnabled ? 'border-blue-300 bg-blue-50/40 dark:bg-blue-950/20' : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="font-mono font-bold text-sm">{code}</div>
                    <div className="text-[11px] text-slate-500">{isBase ? 'Devise de base' : isEnabled ? 'Active' : 'Désactivée'}</div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canConfigure || isBase}
                    checked={isEnabled}
                    onChange={() => void handleToggleCurrency(code)}
                    className="rounded border-slate-300"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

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
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, language, hasPermission } = useAppStore();
  const canEditRates = hasPermission('accounting.post') || hasPermission('settings.manage');

  const [calcAmount, setCalcAmount] = useState('100.00');
  const [fromCurr, setFromCurr] = useState<CurrencyCode>('USD');
  const [toCurr, setToCurr] = useState<CurrencyCode>(reportingCurrency === 'USD' ? 'HTG' : reportingCurrency);
  const [showArchived, setShowArchived] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [newFrom, setNewFrom] = useState<CurrencyCode>('USD');
  const [newTo, setNewTo] = useState<CurrencyCode>('HTG');
  const [newRate, setNewRate] = useState('132.5000');
  const [newSource, setNewSource] = useState<ExchangeRate['source']>('BRH_REFERENCE');
  const [rateErr, setRateErr] = useState<string | null>(null);
  const [savingRate, setSavingRate] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const visibleRates = showArchived ? data : data.filter((r) => r.isActive);
  const safeAmount = Number(calcAmount) >= 0 ? calcAmount : '0';
  const conversion = convertCurrency(safeAmount || '0', fromCurr, toCurr, data);
  const inverseRate = findActiveRate(data, toCurr, fromCurr);

  const handleCreateRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setRateErr(null);
    setSavingRate(true);
    try {
      const created = await apiClient.createExchangeRate({
        organizationId: activeOrganizationId,
        fromCurrency: newFrom,
        toCurrency: newTo,
        rate: newRate,
        source: newSource,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['exchangeRates'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setCreateOpen(false);
      notifySuccess('Taux publié', `1 ${created.fromCurrency} = ${created.rate} ${created.toCurrency}`);
    } catch (err) {
      setRateErr((err as ApiError).message);
    } finally {
      setSavingRate(false);
    }
  };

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
    ...(canEditRates
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (r: ExchangeRate) => r.id,
            render: (r: ExchangeRate) =>
              r.isActive ? (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      await apiClient.deactivateExchangeRate({ organizationId: activeOrganizationId, rateId: r.id });
                      await queryClient.invalidateQueries({ queryKey: ['exchangeRates'] });
                      notifySuccess('Taux archivé', `${r.fromCurrency} → ${r.toCurrency}`);
                    } catch (err) {
                      notifyError('Archivage impossible', (err as ApiError).message);
                    }
                  }}
                  className="px-2 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded"
                >
                  Archiver
                </button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.exchangeRates')}
        subtitle="Publication des taux officiels avec préservation de l’historique et calculateur en précision décimale."
        actions={
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="rounded border-slate-300" />
              Afficher l’historique
            </label>
            {canEditRates && (
              <button
                type="button"
                onClick={() => {
                  setRateErr(null);
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
              >
                <Plus className="w-4 h-4" />
                Publier un taux
              </button>
            )}
          </div>
        }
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

      <DataTable data={visibleRates} columns={cols} rowKey={(r) => r.id} exportFileName="taux_de_change" />

      <ModalShell
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Publier un nouveau taux de change"
        subtitle="L’ancien taux actif pour cette paire est automatiquement archivé dans l’historique."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateRate} className="space-y-4 text-xs">
          {rateErr && <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded">{rateErr}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Devise source</label>
              <CurrencySelector value={newFrom} onChange={setNewFrom} className="w-full py-2" />
            </div>
            <div>
              <label className="block font-medium mb-1">Devise cible</label>
              <CurrencySelector value={newTo} onChange={setNewTo} className="w-full py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Taux (1 {newFrom} = ? {newTo}) *</label>
              <input type="number" step="0.0001" min="0.0001" required value={newRate} onChange={(e) => setNewRate(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block font-medium mb-1">Source officielle</label>
              <select value={newSource} onChange={(e) => setNewSource(e.target.value as ExchangeRate['source'])} className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="BRH_REFERENCE">BRH_REFERENCE</option>
                <option value="TREASURY_DESK">TREASURY_DESK</option>
                <option value="MANUAL_OVERRIDE">MANUAL_OVERRIDE</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingRate} className="px-4 py-2 font-semibold bg-blue-600 text-white rounded-md">
              {savingRate ? 'Publication…' : 'Publier le taux'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

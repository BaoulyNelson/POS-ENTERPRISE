import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Download,
  Package,
  Printer,
  RotateCcw,
  ShoppingCart,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  CurrencyDisplay,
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
import type { RefundRecord, Sale } from '@/src/types/domain';
import { addMoney, convertCurrency, formatDateTime, formatNumber } from '@/src/utils/money';

type SaleFilter = 'ALL' | 'COMPLETED' | 'REFUNDED' | 'VOIDED' | 'WAITING_SYNC';

export function SalesHistoryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, reportingCurrency, language } = useAppStore();
  const [statusFilter, setStatusFilter] = useState<SaleFilter>('ALL');

  const { data: sales = [], isLoading, error, refetch } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return sales;
    if (statusFilter === 'WAITING_SYNC') {
      return sales.filter((s) => s.syncStatus !== 'SYNCHRONIZED');
    }
    if (statusFilter === 'REFUNDED') {
      return sales.filter((s) => s.status === 'REFUNDED' || s.status === 'PARTIAL_REFUND');
    }
    return sales.filter((s) => s.status === statusFilter);
  }, [sales, statusFilter]);

  const totalVolume = useMemo(() => {
    return filtered.reduce(
      (acc, s) =>
        addMoney(
          acc,
          convertCurrency(s.grandTotal, s.currency, reportingCurrency, rates).convertedAmount
        ),
      '0.00'
    );
  }, [filtered, reportingCurrency, rates]);

  const pendingSyncCount = sales.filter((s) => s.syncStatus !== 'SYNCHRONIZED').length;

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState message={(error as Error).message} onRetry={() => refetch()} />;

  const columns: DataTableColumn<Sale>[] = [
    {
      key: 'receiptNumber',
      header: t('pos.receiptNumber'),
      accessor: (r) => r.receiptNumber,
      render: (r) => (
        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
          {r.receiptNumber}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: t('common.date'),
      accessor: (r) => r.createdAt,
      render: (r) => (
        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
          {formatDateTime(r.createdAt, language)}
        </span>
      ),
    },
    {
      key: 'branchName',
      header: t('common.branch'),
      accessor: (r) => r.branchName,
    },
    {
      key: 'customerName',
      header: t('pos.customer'),
      accessor: (r) => r.customerName,
    },
    {
      key: 'cashierName',
      header: t('dashboard.cashierFilter'),
      accessor: (r) => r.cashierName,
    },
    {
      key: 'grandTotal',
      header: t('common.total'),
      align: 'right',
      accessor: (r) => Number(r.grandTotal),
      render: (r) => <CurrencyDisplay amount={r.grandTotal} currency={r.currency} className="font-semibold" />,
    },
    {
      key: 'status',
      header: t('common.status'),
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'COMPLETED' ? 'success' : r.status === 'VOIDED' ? 'danger' : 'warning'}
          icon={
            r.status === 'COMPLETED' ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : r.status === 'VOIDED' ? (
              <Ban className="w-3.5 h-3.5" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )
          }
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

  const filterTabs: Array<{ id: SaleFilter; label: string }> = [
    { id: 'ALL', label: 'Toutes' },
    { id: 'COMPLETED', label: 'Complétées' },
    { id: 'REFUNDED', label: 'Remboursées' },
    { id: 'VOIDED', label: 'Annulées' },
    { id: 'WAITING_SYNC', label: 'En attente Sync' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.sales')}
        subtitle="Journal consolidé des ventes multi-caisses avec traçabilité de synchronisation et snapshots de change."
        actions={
          <button
            type="button"
            onClick={() => navigate('/pos')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {t('pos.newSale')}
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label={`Volume filtré (${reportingCurrency})`}
          value={<CurrencyDisplay amount={totalVolume} currency={reportingCurrency} />}
        />
        <KpiCard
          label="Transactions affichées"
          value={formatNumber(filtered.length, language)}
        />
        <KpiCard
          label="Transactions en attente Sync"
          value={formatNumber(pendingSyncCount, language)}
          tone={pendingSyncCount > 0 ? 'warning' : 'success'}
          onClick={() => navigate('/sync-center')}
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        exportFileName="historique_ventes"
        onRowClick={(r) => navigate(`/sales/${r.id}`)}
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  statusFilter === tab.id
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

export function SaleDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, language, hasPermission } = useAppStore();

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);

  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  const { data: orgs = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const { data: refunds = [] } = useQuery({
    queryKey: ['refunds', activeOrganizationId],
    queryFn: () => apiClient.getRefunds(activeOrganizationId),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ['stockMovements', activeOrganizationId],
    queryFn: () => apiClient.getStockMovements(activeOrganizationId),
  });

  const sale = sales.find((s) => s.id === id);
  const org = orgs.find((o) => o.id === activeOrganizationId);

  if (isLoading) return <LoadingState />;
  if (!sale) return <ErrorState message="Transaction introuvable dans cette société." onRetry={() => navigate('/sales')} />;

  const linkedRefunds = refunds.filter((r) => r.saleId === sale.id);
  const linkedMovements = movements.filter((m) => m.referenceCode === sale.receiptNumber);

  const handleDownloadReceipt = () => {
    const lines = [
      '========================================',
      `${org?.name || 'POS ENTERPRISE'}`,
      `${sale.branchName} · ${sale.registerName}`,
      `Reçu: ${sale.receiptNumber} (${sale.status})`,
      `Date: ${formatDateTime(sale.createdAt, language)}`,
      `Client: ${sale.customerName}`,
      `Caissier: ${sale.cashierName}`,
      '----------------------------------------',
      ...sale.items.map(
        (i) => `${i.quantity}x ${i.name} (${i.unitPrice} ${sale.currency}) = ${i.lineTotal}`
      ),
      '----------------------------------------',
      `Sous-total: ${sale.subtotal} ${sale.currency}`,
      `Remises:    -${sale.totalDiscount} ${sale.currency}`,
      `Taxes:      ${sale.totalTax} ${sale.currency}`,
      `TOTAL TTC:  ${sale.grandTotal} ${sale.currency}`,
      `Payé:       ${sale.paidAmount} ${sale.currency}`,
      `Monnaie:    ${sale.changeDue} ${sale.currency}`,
      '========================================',
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sale.receiptNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    notifySuccess('Reçu téléchargé', `${sale.receiptNumber}.txt`);
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefundError(null);
    setRefunding(true);
    try {
      const created = await apiClient.createRefund({
        saleId: sale.id,
        amount: refundAmount,
        reason: refundReason,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sales'] }),
        queryClient.invalidateQueries({ queryKey: ['refunds'] }),
        queryClient.invalidateQueries({ queryKey: ['paymentRecords'] }),
      ]);
      setRefundOpen(false);
      setRefundAmount('');
      setRefundReason('');
      notifySuccess('Avoir émis', `${created.refundNumber} (${created.refundAmount} ${created.currency})`);
    } catch (err) {
      const msg = (err as ApiError).message || 'Erreur lors du remboursement.';
      setRefundError(msg);
      notifyError('Remboursement refusé', msg);
    } finally {
      setRefunding(false);
    }
  };

  const handleVoidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoidError(null);
    setVoiding(true);
    try {
      await apiClient.voidSale({
        organizationId: activeOrganizationId,
        saleId: sale.id,
        reason: voidReason,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['sales'] }),
        queryClient.invalidateQueries({ queryKey: ['stockBalances'] }),
        queryClient.invalidateQueries({ queryKey: ['stockMovements'] }),
        queryClient.invalidateQueries({ queryKey: ['cashSessions'] }),
        queryClient.invalidateQueries({ queryKey: ['cashMovements'] }),
        queryClient.invalidateQueries({ queryKey: ['customers'] }),
        queryClient.invalidateQueries({ queryKey: ['accountingEntries'] }),
        queryClient.invalidateQueries({ queryKey: ['paymentRecords'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
      ]);
      setVoidOpen(false);
      setVoidReason('');
      notifySuccess('Facture annulée', `${sale.receiptNumber} annulée avec remise en stock.`);
    } catch (err) {
      const msg = (err as ApiError).message || 'Erreur lors de l’annulation.';
      setVoidError(msg);
      notifyError('Annulation impossible', msg);
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/sales')}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-display font-bold font-mono">{sale.receiptNumber}</h1>
              <StatusText
                tone={sale.status === 'COMPLETED' ? 'success' : sale.status === 'VOIDED' ? 'danger' : 'warning'}
                label={sale.status}
              />
            </div>
            <p className="text-xs text-slate-500">
              {sale.branchName} · {sale.registerName} · {formatDateTime(sale.createdAt, language)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            {t('common.print')}
          </button>
          <button
            type="button"
            onClick={handleDownloadReceipt}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger reçu
          </button>
          {hasPermission('sales.refund') && sale.status === 'COMPLETED' && linkedRefunds.length === 0 && (
            <button
              type="button"
              onClick={() => {
                setVoidError(null);
                setVoidReason('');
                setVoidOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md"
            >
              <Ban className="w-3.5 h-3.5" />
              Annuler la vente
            </button>
          )}
          {hasPermission('sales.refund') && sale.status !== 'REFUNDED' && sale.status !== 'VOIDED' && (
            <button
              type="button"
              onClick={() => {
                setRefundError(null);
                setRefundAmount(sale.grandTotal);
                setRefundOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('nav.refunds')}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
              Lignes de facture
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">SKU / Article</th>
                    <th className="px-4 py-2.5 text-right">Qté</th>
                    <th className="px-4 py-2.5 text-right">PU</th>
                    <th className="px-4 py-2.5 text-right">Taxe</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sale.items.map((item) => (
                    <tr key={item.id} className="h-11">
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">{item.sku}</div>
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{item.quantity}</td>
                      <td className="px-4 py-2 text-right">
                        <CurrencyDisplay amount={item.unitPrice} currency={sale.currency} />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <CurrencyDisplay amount={item.taxAmount} currency={sale.currency} />
                      </td>
                      <td className="px-4 py-2 text-right font-semibold">
                        <CurrencyDisplay amount={item.lineTotal} currency={sale.currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold flex items-center gap-2">
              <Package className="w-4 h-4 text-slate-500" />
              Mouvements de stock générés ({linkedMovements.length})
            </div>
            {linkedMovements.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">Aucun mouvement de stock rattaché à ce numéro de reçu.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Article</th>
                      <th className="px-4 py-2">Entrepôt</th>
                      <th className="px-4 py-2">Type</th>
                      <th className="px-4 py-2 text-right">Variation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {linkedMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2 font-mono text-slate-500">{formatDateTime(m.createdAt, language)}</td>
                        <td className="px-4 py-2 font-medium">{m.productName}</td>
                        <td className="px-4 py-2">{m.warehouseName}</td>
                        <td className="px-4 py-2 font-mono">{m.movementType}</td>
                        <td className={`px-4 py-2 text-right font-mono font-semibold ${m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold mb-2">Synthèse financière (Snapshot figé)</h3>
            <div className="flex justify-between">
              <span className="text-slate-500">Client</span>
              <span className="font-medium">{sale.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Caissier</span>
              <span>{sale.cashierName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Taux historique</span>
              <span className="font-mono">{sale.exchangeRate}</span>
            </div>
            <div className="flex justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800 font-bold text-sm">
              <span>Total TTC</span>
              <CurrencyDisplay amount={sale.grandTotal} currency={sale.currency} />
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Équivalent devise de base</span>
              <CurrencyDisplay amount={sale.baseGrandTotal} currency={sale.baseCurrency} />
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <SyncStatusLabel status={sale.syncStatus} />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2 text-xs">
            <h3 className="text-sm font-semibold mb-1">Règlements enregistrés</h3>
            {sale.payments.map((p) => (
              <div key={p.id} className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>
                  {t(`pos.paymentMethods.${p.method}`)}{' '}
                  {p.reference ? <span className="font-mono text-slate-400">({p.reference})</span> : null}
                </span>
                <CurrencyDisplay amount={p.amount} currency={p.currency} className="font-semibold" />
              </div>
            ))}
          </div>

          {linkedRefunds.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 rounded-lg p-5 space-y-2 text-xs">
              <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                Avoirs & Remboursements liés ({linkedRefunds.length})
              </h3>
              {linkedRefunds.map((r) => (
                <div key={r.id} className="py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0 space-y-0.5">
                  <div className="flex justify-between font-semibold">
                    <span className="font-mono">{r.refundNumber}</span>
                    <CurrencyDisplay amount={r.refundAmount} currency={r.currency} className="text-red-600" />
                  </div>
                  <div className="text-slate-500">{r.reason} · {r.processedBy}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ModalShell
        open={refundOpen}
        title="Émettre un remboursement / avoir"
        subtitle={`Facture ${sale.receiptNumber} · Montant max ${sale.grandTotal} ${sale.currency}`}
        onClose={() => setRefundOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRefundSubmit} className="space-y-4">
          {refundError && (
            <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded">
              {refundError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">
              Montant à rembourser ({sale.currency})
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Motif obligatoire</label>
            <textarea
              required
              rows={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setRefundOpen(false)}
              className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={refunding}
              className="px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md disabled:opacity-60"
            >
              {refunding ? 'Traitement…' : 'Confirmer l’avoir'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={voidOpen}
        title="Annuler la facture"
        subtitle={`${sale.receiptNumber} — Remise en stock et contre-passation comptable automatique`}
        onClose={() => setVoidOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleVoidSubmit} className="space-y-4">
          {voidError && (
            <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded">
              {voidError}
            </div>
          )}
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Cette opération marque la facture <strong>VOIDED</strong> de manière irréversible, restaure les quantités en stock et génère une écriture de contre-passation.
          </p>
          <div>
            <label className="block text-xs font-medium mb-1">Motif d’annulation obligatoire *</label>
            <textarea
              required
              minLength={3}
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Ex. Erreur de facturation caisse signalée par le client"
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setVoidOpen(false)}
              className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={voiding}
              className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md disabled:opacity-60"
            >
              {voiding ? 'Annulation…' : 'Confirmer l’annulation'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function RefundsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, language } = useAppStore();
  const { data: refunds = [], isLoading } = useQuery({
    queryKey: ['refunds', activeOrganizationId],
    queryFn: () => apiClient.getRefunds(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const columns: DataTableColumn<RefundRecord>[] = [
    { key: 'refundNumber', header: 'N° Avoir', accessor: (r) => r.refundNumber, render: (r) => <span className="font-mono font-semibold">{r.refundNumber}</span> },
    { key: 'receiptNumber', header: 'Facture d’origine', accessor: (r) => r.receiptNumber, render: (r) => <span className="font-mono text-blue-600 dark:text-blue-400">{r.receiptNumber}</span> },
    { key: 'customerName', header: 'Client', accessor: (r) => r.customerName },
    { key: 'reason', header: 'Motif', accessor: (r) => r.reason },
    { key: 'refundAmount', header: 'Montant', align: 'right', accessor: (r) => Number(r.refundAmount), render: (r) => <CurrencyDisplay amount={r.refundAmount} currency={r.currency} className="font-semibold text-red-600" /> },
    { key: 'createdAt', header: t('common.date'), accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'syncStatus', header: 'Sync', accessor: (r) => r.syncStatus, render: (r) => <SyncStatusLabel status={r.syncStatus} /> },
  ];

  return (
    <PermissionGuard permission="sales.refund">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.refunds')}
          subtitle="Registre des avoirs et remboursements liés aux factures d’origine (contrôle anti sur-remboursement)."
        />
        <DataTable
          data={refunds}
          columns={columns}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/sales/${r.saleId}`)}
          exportFileName="remboursements"
        />
      </div>
    </PermissionGuard>
  );
}

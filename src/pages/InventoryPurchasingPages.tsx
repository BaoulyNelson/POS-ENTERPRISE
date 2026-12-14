import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Sliders } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  CurrencyDisplay,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  InventoryCount,
  PurchaseOrder,
  StockBalance,
  StockMovement,
  StockTransfer,
  Supplier,
  Warehouse,
} from '@/src/types/domain';
import { formatDateTime, formatNumber } from '@/src/utils/money';

export function StockOverviewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();

  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW' | 'OUT'>('ALL');
  const [adjustRow, setAdjustRow] = useState<StockBalance | null>(null);
  const [delta, setDelta] = useState('0');
  const [reason, setReason] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);

  const { data: balances = [], isLoading } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  const enriched = useMemo(() => {
    return balances.map((b) => {
      const p = products.find((x) => x.id === b.productId);
      return {
        ...b,
        productName: p?.name || b.productId,
        sku: p?.sku || '',
        minStock: p?.minStock ?? 0,
      };
    });
  }, [balances, products]);

  const filtered = useMemo(() => {
    if (stockFilter === 'LOW') return enriched.filter((r) => r.quantityAvailable > 0 && r.quantityAvailable <= r.minStock);
    if (stockFilter === 'OUT') return enriched.filter((r) => r.quantityAvailable <= 0);
    return enriched;
  }, [enriched, stockFilter]);

  const totalUnits = enriched.reduce((s, r) => s + r.quantityOnHand, 0);
  const lowCount = enriched.filter((r) => r.quantityAvailable > 0 && r.quantityAvailable <= r.minStock).length;
  const outCount = enriched.filter((r) => r.quantityAvailable <= 0).length;

  if (isLoading) return <LoadingState />;

  const columns: DataTableColumn<(typeof enriched)[0]>[] = [
    { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
    { key: 'productName', header: 'Produit', accessor: (r) => r.productName, render: (r) => <span className="font-semibold">{r.productName}</span> },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName },
    { key: 'batchNumber', header: 'Lot / Expiration', accessor: (r) => r.batchNumber || '-', render: (r) => <span className="font-mono text-xs">{r.batchNumber || '-'} {r.expirationDate ? `(${r.expirationDate})` : ''}</span> },
    { key: 'quantityOnHand', header: 'Physique', align: 'right', accessor: (r) => r.quantityOnHand },
    { key: 'quantityReserved', header: 'Réservé', align: 'right', accessor: (r) => r.quantityReserved },
    {
      key: 'quantityAvailable',
      header: 'Disponible',
      align: 'right',
      accessor: (r) => r.quantityAvailable,
      render: (r) => (
        <span className={`font-mono font-bold ${r.quantityAvailable <= r.minStock ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
          {r.quantityAvailable}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      sortable: false,
      render: (r) =>
        hasPermission('inventory.adjust') ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAdjustRow(r);
              setDelta('0');
              setReason('');
              setAdjError(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
          >
            <Sliders className="w-3 h-3" /> Ajuster
          </button>
        ) : null,
      accessor: () => '',
    },
  ];

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustRow) return;
    setAdjError(null);
    const parsedDelta = Number(delta);
    if (!Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setAdjError('La variation doit être un entier non nul (+ ou -).');
      return;
    }
    if (reason.trim().length < 3) {
      setAdjError('Veuillez saisir une justification d’audit (min. 3 caractères).');
      return;
    }
    try {
      await apiClient.adjustStock({
        organizationId: activeOrganizationId,
        balanceId: adjustRow.id,
        delta: parsedDelta,
        reason: reason.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances'] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements'] });
      setAdjustRow(null);
    } catch (err) {
      setAdjError((err as ApiError).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.inventory')}
        subtitle="Soldes en temps réel par entrepôt, réservations caisses et ajustements traçables."
        actions={
          <button
            type="button"
            onClick={() => navigate('/inventory/movements')}
            className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Grand-livre des mouvements
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Unités physiques totales" value={formatNumber(totalUnits, language)} />
        <KpiCard label="Alertes stock bas" value={formatNumber(lowCount, language)} tone={lowCount > 0 ? 'warning' : 'success'} />
        <KpiCard label="Ruptures de stock" value={formatNumber(outCount, language)} tone={outCount > 0 ? 'danger' : 'success'} />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        exportFileName="etat_stocks"
        toolbarExtra={
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {[
              { id: 'ALL' as const, label: 'Tout' },
              { id: 'LOW' as const, label: 'Stock bas' },
              { id: 'OUT' as const, label: 'Ruptures' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  stockFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
      />

      <ModalShell
        open={Boolean(adjustRow)}
        title="Ajustement de stock traçable"
        subtitle={adjustRow ? `Entrepôt : ${adjustRow.warehouseName} · Solde actuel : ${adjustRow.quantityOnHand}` : ''}
        onClose={() => setAdjustRow(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          {adjError && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{adjError}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Variation (+ entrée / - sortie)</label>
            <input type="number" required value={delta} onChange={(e) => setDelta(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Justification d’audit</label>
            <input type="text" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex: Casse constatée rayon #3" className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setAdjustRow(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md">Enregistrer le mouvement</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function StockMovementsPage() {
  const { activeOrganizationId, language } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['stockMovements', activeOrganizationId],
    queryFn: () => apiClient.getStockMovements(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const cols: DataTableColumn<StockMovement>[] = [
    { key: 'createdAt', header: 'Horodatage', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
    { key: 'productName', header: 'Produit', accessor: (r) => r.productName },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName },
    { key: 'movementType', header: 'Type', accessor: (r) => r.movementType, render: (r) => <span className="font-mono text-xs">{r.movementType}</span> },
    { key: 'quantityDelta', header: 'Delta', align: 'right', accessor: (r) => r.quantityDelta, render: (r) => <span className={`font-mono font-bold ${r.quantityDelta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{r.quantityDelta > 0 ? `+${r.quantityDelta}` : r.quantityDelta}</span> },
    { key: 'balanceAfter', header: 'Solde après', align: 'right', accessor: (r) => r.balanceAfter },
    { key: 'referenceCode', header: 'Référence', accessor: (r) => r.referenceCode, render: (r) => <span className="font-mono text-xs">{r.referenceCode}</span> },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Grand-livre des mouvements de stock" subtitle="Registre immuable de chaque entrée, sortie POS, retour, transfert et ajustement." />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="mouvements_stock" />
    </div>
  );
}

export function WarehousesPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const cols: DataTableColumn<Warehouse>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Entrepôt', accessor: (r) => r.name },
    { key: 'type', header: 'Type', accessor: (r) => r.type },
    { key: 'isActive', header: t('common.status'), accessor: (r) => (r.isActive ? 'Actif' : 'Inactif') },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.warehouses')} subtitle="Surfaces de vente, réserves et dépôts centraux rattachés aux succursales." />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="entrepots" />
    </div>
  );
}

export function StockTransfersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [fromWh, setFromWh] = useState('');
  const [toWh, setToWh] = useState('');
  const [itemsCount, setItemsCount] = useState('1');
  const [totalUnits, setTotalUnits] = useState('10');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['transfers', activeOrganizationId],
    queryFn: () => apiClient.getStockTransfers(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const effectiveFrom = fromWh || warehouses[0]?.name || '';
  const effectiveTo = toWh || warehouses[1]?.name || warehouses[0]?.name || '';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createStockTransfer({
        organizationId: activeOrganizationId,
        fromWarehouseName: effectiveFrom,
        toWarehouseName: effectiveTo,
        itemsCount: Number(itemsCount) || 1,
        totalUnits: Number(totalUnits) || 0,
      });
      await queryClient.invalidateQueries({ queryKey: ['transfers', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<StockTransfer>[] = [
    { key: 'transferNumber', header: 'N° Transfert', accessor: (r) => r.transferNumber, render: (r) => <span className="font-mono font-semibold">{r.transferNumber}</span> },
    { key: 'fromWarehouseName', header: 'Origine', accessor: (r) => r.fromWarehouseName },
    { key: 'toWarehouseName', header: 'Destination', accessor: (r) => r.toWarehouseName },
    { key: 'totalUnits', header: 'Unités', align: 'right', accessor: (r) => r.totalUnits },
    { key: 'status', header: 'Statut', accessor: (r) => r.status },
    { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.transfers')}
        subtitle="Mouvements inter-entrepôts et suivi du transit entre succursales."
        actions={
          hasPermission('inventory.transfer') && warehouses.length >= 2 ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouveau transfert
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="transferts_stock" />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Initier un transfert de stock" maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Entrepôt source *</label>
            <select value={effectiveFrom} onChange={(e) => setFromWh(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {warehouses.map((w) => <option key={w.id} value={w.name}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Entrepôt destination *</label>
            <select value={effectiveTo} onChange={(e) => setToWh(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {warehouses.map((w) => <option key={w.id} value={w.name}>{w.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Nb. références</label>
              <input type="number" min="1" required value={itemsCount} onChange={(e) => setItemsCount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Total unités *</label>
              <input type="number" min="1" required value={totalUnits} onChange={(e) => setTotalUnits(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Envoi…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function InventoryCountsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [warehouseName, setWarehouseName] = useState('');
  const [scope, setScope] = useState('Comptage cyclique mensuel');
  const [itemsCounted, setItemsCounted] = useState('25');
  const [varianceUnits, setVarianceUnits] = useState('0');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['counts', activeOrganizationId],
    queryFn: () => apiClient.getInventoryCounts(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const effectiveWh = warehouseName || warehouses[0]?.name || 'Entrepôt Principal';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createInventoryCount({
        organizationId: activeOrganizationId,
        warehouseName: effectiveWh,
        scope,
        itemsCounted: Number(itemsCounted) || 0,
        varianceUnits: Number(varianceUnits) || 0,
      });
      await queryClient.invalidateQueries({ queryKey: ['counts', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<InventoryCount>[] = [
    { key: 'countNumber', header: 'N° Inventaire', accessor: (r) => r.countNumber, render: (r) => <span className="font-mono font-semibold">{r.countNumber}</span> },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName },
    { key: 'scope', header: 'Périmètre', accessor: (r) => r.scope },
    { key: 'itemsCounted', header: 'Articles comptés', align: 'right', accessor: (r) => r.itemsCounted },
    { key: 'varianceUnits', header: 'Écart unités', align: 'right', accessor: (r) => r.varianceUnits },
    { key: 'status', header: 'Statut', accessor: (r) => r.status },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.counts')}
        subtitle="Campagnes de comptage cyclique et réconciliation des écarts d’inventaire."
        actions={
          hasPermission('inventory.adjust') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvel inventaire
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="inventaires" />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Nouvelle campagne d’inventaire" maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Entrepôt *</label>
            <select value={effectiveWh} onChange={(e) => setWarehouseName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {warehouses.map((w) => <option key={w.id} value={w.name}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Périmètre *</label>
            <input type="text" required value={scope} onChange={(e) => setScope(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Articles comptés</label>
              <input type="number" min="0" required value={itemsCounted} onChange={(e) => setItemsCounted(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Écart constaté (u.)</label>
              <input type="number" required value={varianceUnits} onChange={(e) => setVarianceUnits(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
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

export function PurchaseOrdersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, reportingCurrency, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [totalAmount, setTotalAmount] = useState('25000.00');
  const [expectedDate, setExpectedDate] = useState('2026-12-28');
  const [itemsCount, setItemsCount] = useState('3');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['purchaseOrders', activeOrganizationId],
    queryFn: () => apiClient.getPurchaseOrders(activeOrganizationId),
  });
  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers', activeOrganizationId],
    queryFn: () => apiClient.getSuppliers(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const effectiveSupplierId = supplierId || suppliers[0]?.id || '';
  const effectiveWarehouseId = warehouseId || warehouses[0]?.id || '';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createPurchaseOrder({
        organizationId: activeOrganizationId,
        branchId: activeBranchId,
        warehouseId: effectiveWarehouseId,
        supplierId: effectiveSupplierId,
        currency: reportingCurrency,
        totalAmount,
        expectedDate,
        itemsCount: Number(itemsCount) || 1,
      });
      await queryClient.invalidateQueries({ queryKey: ['purchaseOrders', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<PurchaseOrder>[] = [
    { key: 'poNumber', header: 'N° Bon Commande', accessor: (r) => r.poNumber, render: (r) => <span className="font-mono font-semibold">{r.poNumber}</span> },
    { key: 'supplierName', header: 'Fournisseur', accessor: (r) => r.supplierName },
    { key: 'expectedDate', header: 'Livraison prévue', accessor: (r) => r.expectedDate },
    { key: 'totalAmount', header: 'Montant', align: 'right', accessor: (r) => Number(r.totalAmount), render: (r) => <CurrencyDisplay amount={r.totalAmount} currency={r.currency} className="font-semibold" /> },
    { key: 'status', header: 'Statut', accessor: (r) => r.status },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.purchasing')}
        subtitle="Bons de commande fournisseurs, approbations et suivi des coûts d’achat."
        actions={
          hasPermission('purchasing.manage') && suppliers.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouveau bon de commande
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="commandes_fournisseurs" />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Émettre un bon de commande fournisseur" maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Fournisseur *</label>
            <select value={effectiveSupplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Entrepôt de réception *</label>
            <select value={effectiveWarehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Montant estimé ({reportingCurrency}) *</label>
              <input type="number" step="0.01" min="0.01" required value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nb. lignes</label>
              <input type="number" min="1" required value={itemsCount} onChange={(e) => setItemsCount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Date de livraison attendue *</label>
            <input type="date" required value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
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

export function GoodsReceivingPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['purchaseOrders', activeOrganizationId],
    queryFn: () => apiClient.getPurchaseOrders(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const approved = data.filter((p) => p.status === 'APPROVED' || p.status === 'PARTIAL_RECEIVED' || p.status === 'RECEIVED');
  const cols: DataTableColumn<PurchaseOrder>[] = [
    { key: 'poNumber', header: 'Bon d’origine', accessor: (r) => r.poNumber, render: (r) => <span className="font-mono font-semibold">{r.poNumber}</span> },
    { key: 'supplierName', header: 'Fournisseur', accessor: (r) => r.supplierName },
    { key: 'itemsCount', header: 'Lignes attendues', align: 'right', accessor: (r) => r.itemsCount },
    { key: 'status', header: 'Statut réception', accessor: (r) => r.status },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.receiving')} subtitle="Contrôle des livraisons entrantes et génération des mouvements de stock." />
      <DataTable data={approved} columns={cols} rowKey={(r) => r.id} exportFileName="receptions_marchandises" />
    </div>
  );
}

export function SuppliersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('Haïti');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['suppliers', activeOrganizationId],
    queryFn: () => apiClient.getSuppliers(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createSupplier({
        organizationId: activeOrganizationId,
        code,
        name,
        contactPerson,
        phone,
        email,
        country,
        currency: reportingCurrency,
        paymentTermsDays: Number(paymentTermsDays) || 30,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      setCode('');
      setName('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<Supplier>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono">{r.code}</span> },
    { key: 'name', header: 'Fournisseur', accessor: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'contactPerson', header: 'Contact', accessor: (r) => r.contactPerson },
    { key: 'country', header: 'Pays', accessor: (r) => r.country },
    { key: 'paymentTermsDays', header: 'Délai (j)', align: 'right', accessor: (r) => r.paymentTermsDays },
    { key: 'currentBalance', header: 'Solde dû', align: 'right', accessor: (r) => Number(r.currentBalance), render: (r) => <CurrencyDisplay amount={r.currentBalance} currency={r.currency} className="font-semibold" /> },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.suppliers')}
        subtitle="Annuaire des fournisseurs locaux et internationaux, délais et encours à payer."
        actions={
          hasPermission('purchasing.manage') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouveau fournisseur
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="fournisseurs" />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Ajouter un fournisseur" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Code *</label>
              <input type="text" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SUP-09" className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Raison sociale *</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Import Caraïbe S.A." className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Contact principal</label>
              <input type="text" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone *</label>
              <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+509 ..." className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pays *</label>
              <input type="text" required value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Délai (jours)</label>
              <input type="number" min="0" value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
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

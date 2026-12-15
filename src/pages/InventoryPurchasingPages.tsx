import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Check,
  Edit3,
  Eye,
  Lock,
  PackageCheck,
  Plus,
  RotateCcw,
  Send,
  Sliders,
  Trash2,
  Truck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  ConfirmDialog,
  CurrencyDisplay,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
  StatusText,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import type {
  InventoryCount,
  PurchaseOrder,
  PurchaseReturn,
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
  const { activeOrganizationId, reportingCurrency, hasPermission, language } = useAppStore();
  const canAdjust = hasPermission('inventory.adjust');

  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW' | 'OUT'>('ALL');
  const [opModal, setOpModal] = useState<{
    mode: 'ADJUST' | 'RESERVE' | 'RELEASE';
    row: StockBalance & { productName: string };
  } | null>(null);
  const [qtyOrDelta, setQtyOrDelta] = useState('1');
  const [reason, setReason] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);
  const [savingOp, setSavingOp] = useState(false);

  const { data: balances = [], isLoading, isFetching, refetch } = useQuery({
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
      const costNum = Number(p?.costPrice || 0);
      return {
        ...b,
        productName: p?.name || b.productId,
        sku: p?.sku || '',
        minStock: p?.minStock ?? 0,
        valuation: (b.quantityOnHand * costNum).toFixed(2),
      };
    });
  }, [balances, products]);

  const filtered = useMemo(() => {
    if (stockFilter === 'LOW') return enriched.filter((r) => r.quantityAvailable > 0 && r.quantityAvailable <= r.minStock);
    if (stockFilter === 'OUT') return enriched.filter((r) => r.quantityAvailable <= 0);
    return enriched;
  }, [enriched, stockFilter]);

  const totalUnits = enriched.reduce((s, r) => s + r.quantityOnHand, 0);
  const totalValuation = enriched.reduce((s, r) => s + Number(r.valuation), 0).toFixed(2);
  const lowCount = enriched.filter((r) => r.quantityAvailable > 0 && r.quantityAvailable <= r.minStock).length;
  const outCount = enriched.filter((r) => r.quantityAvailable <= 0).length;

  if (isLoading) return <LoadingState />;

  const columns: DataTableColumn<(typeof enriched)[0]>[] = [
    { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
    { key: 'productName', header: 'Produit', accessor: (r) => r.productName, render: (r) => <span className="font-semibold">{r.productName}</span> },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName },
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
      key: 'valuation',
      header: 'Valeur coût',
      align: 'right',
      accessor: (r) => Number(r.valuation),
      render: (r) => <CurrencyDisplay amount={r.valuation} currency={reportingCurrency} />,
    },
    ...(canAdjust
      ? [
          {
            key: 'actions',
            header: t('common.actions'),
            sortable: false,
            align: 'right' as const,
            accessor: (r: (typeof enriched)[0]) => r.id,
            render: (r: (typeof enriched)[0]) => (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  title="Ajustement physique"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpModal({ mode: 'ADJUST', row: r });
                    setQtyOrDelta('0');
                    setReason('');
                    setAdjError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                >
                  <Sliders className="w-3 h-3" /> Ajuster
                </button>
                <button
                  type="button"
                  title="Réserver des unités"
                  disabled={r.quantityAvailable <= 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpModal({ mode: 'RESERVE', row: r });
                    setQtyOrDelta('1');
                    setReason('');
                    setAdjError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 rounded disabled:opacity-40"
                >
                  <Lock className="w-3 h-3" /> Réserver
                </button>
                {r.quantityReserved > 0 && (
                  <button
                    type="button"
                    title="Libérer une réservation"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpModal({ mode: 'RELEASE', row: r });
                      setQtyOrDelta(String(r.quantityReserved));
                      setReason('');
                      setAdjError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 rounded"
                  >
                    <Unlock className="w-3 h-3" /> Libérer
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const handleOpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opModal) return;
    setAdjError(null);
    setSavingOp(true);
    try {
      const val = Number(qtyOrDelta);
      if (opModal.mode === 'ADJUST') {
        await apiClient.adjustStock({
          organizationId: activeOrganizationId,
          balanceId: opModal.row.id,
          delta: val,
          reason: reason.trim(),
        });
        notifySuccess('Ajustement enregistré', `${opModal.row.productName} (${val > 0 ? `+${val}` : val})`);
      } else if (opModal.mode === 'RESERVE') {
        await apiClient.reserveStock({
          organizationId: activeOrganizationId,
          balanceId: opModal.row.id,
          quantity: val,
          reason: reason.trim(),
        });
        notifySuccess('Stock réservé', `${val} u. de ${opModal.row.productName}`);
      } else {
        await apiClient.releaseStock({
          organizationId: activeOrganizationId,
          balanceId: opModal.row.id,
          quantity: val,
          reason: reason.trim(),
        });
        notifySuccess('Réservation libérée', `${val} u. de ${opModal.row.productName}`);
      }
      await queryClient.invalidateQueries({ queryKey: ['stockBalances'] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements'] });
      setOpModal(null);
    } catch (err) {
      setAdjError((err as ApiError).message);
    } finally {
      setSavingOp(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.inventory')}
        subtitle="Soldes en temps réel par entrepôt, réservations, valorisation et ajustements traçables."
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Unités physiques totales" value={formatNumber(totalUnits, language)} />
        <KpiCard label="Valorisation globale (coût)" value={<CurrencyDisplay amount={totalValuation} currency={reportingCurrency} />} />
        <KpiCard label="Alertes stock bas" value={formatNumber(lowCount, language)} tone={lowCount > 0 ? 'warning' : 'success'} />
        <KpiCard label="Ruptures de stock" value={formatNumber(outCount, language)} tone={outCount > 0 ? 'danger' : 'success'} />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        exportFileName="etat_stocks"
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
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
        open={Boolean(opModal)}
        title={
          opModal?.mode === 'ADJUST'
            ? `Ajustement de stock — ${opModal.row.productName}`
            : opModal?.mode === 'RESERVE'
            ? `Réserver du stock — ${opModal?.row.productName}`
            : `Libérer une réservation — ${opModal?.row.productName}`
        }
        subtitle={
          opModal
            ? `Entrepôt : ${opModal.row.warehouseName} · Physique : ${opModal.row.quantityOnHand} · Réservé : ${opModal.row.quantityReserved} · Dispo : ${opModal.row.quantityAvailable}`
            : ''
        }
        onClose={() => setOpModal(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleOpSubmit} className="space-y-4">
          {adjError && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{adjError}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">
              {opModal?.mode === 'ADJUST' ? 'Variation (+ entrée / - sortie) *' : 'Quantité *'}
            </label>
            <input
              type="number"
              min={opModal?.mode === 'ADJUST' ? undefined : 1}
              required
              value={qtyOrDelta}
              onChange={(e) => setQtyOrDelta(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Justification d’audit *</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={opModal?.mode === 'RESERVE' ? 'Ex: Commande pro-forma réservée' : 'Ex: Casse constatée rayon #3'}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setOpModal(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingOp} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {savingOp ? 'Enregistrement…' : 'Enregistrer le mouvement'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function StockMovementsPage() {
  const { activeOrganizationId, language } = useAppStore();
  const { data = [], isLoading, isFetching, refetch } = useQuery({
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
    { key: 'reason', header: 'Motif', accessor: (r) => r.reason || '—' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Grand-livre des mouvements de stock" subtitle="Registre immuable de chaque entrée, sortie POS, retour, transfert, réservation et ajustement." />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="mouvements_stock" onRefresh={() => void refetch()} isRefreshing={isFetching} />
    </div>
  );
}

export function WarehousesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, hasPermission } = useAppStore();
  const canManage = hasPermission('admin.branches');

  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [branchId, setBranchId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<Warehouse['type']>('RETAIL_FLOOR');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState<Warehouse | null>(null);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    return data.filter((w) => {
      if (statusFilter === 'ACTIVE' && !w.isActive) return false;
      if (statusFilter === 'ARCHIVED' && w.isActive) return false;
      return true;
    });
  }, [data, statusFilter]);

  if (isLoading) return <LoadingState />;

  const openCreate = () => {
    setEditing(null);
    setBranchId(activeBranchId || branches[0]?.id || '');
    setCode('');
    setName('');
    setType('RETAIL_FLOOR');
    setErr(null);
    setModalOpen(true);
  };

  const openEdit = (w: Warehouse) => {
    setEditing(w);
    setBranchId(w.branchId);
    setCode(w.code);
    setName(w.name);
    setType(w.type);
    setErr(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editing) {
        const updated = await apiClient.updateWarehouse({
          organizationId: activeOrganizationId,
          warehouseId: editing.id,
          name,
          type,
        });
        notifySuccess('Entrepôt mis à jour', updated.name);
      } else {
        const created = await apiClient.createWarehouse({
          organizationId: activeOrganizationId,
          branchId: branchId || activeBranchId,
          code,
          name,
          type,
        });
        notifySuccess('Entrepôt créé', `${created.name} (${created.code})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!confirmArchive) return;
    try {
      const updated = await apiClient.updateWarehouse({
        organizationId: activeOrganizationId,
        warehouseId: confirmArchive.id,
        isActive: !confirmArchive.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Entrepôt réactivé' : 'Entrepôt archivé', updated.name);
      setConfirmArchive(null);
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
      setConfirmArchive(null);
    }
  };

  const cols: DataTableColumn<Warehouse>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.code}</span> },
    { key: 'name', header: 'Entrepôt', accessor: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    {
      key: 'branchId',
      header: 'Succursale',
      accessor: (r) => branches.find((b) => b.id === r.branchId)?.name || r.branchId,
    },
    { key: 'type', header: 'Type', accessor: (r) => r.type },
    {
      key: 'units',
      header: 'Unités en stock',
      align: 'right',
      accessor: (r) => balances.filter((b) => b.warehouseId === r.id).reduce((s, b) => s + b.quantityOnHand, 0),
    },
    {
      key: 'isActive',
      header: t('common.status'),
      accessor: (r) => (r.isActive ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => <StatusText tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'Actif' : 'Archivé'} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button type="button" title="Détails & stocks" onClick={() => navigate(`/warehouses/${r.id}`)} className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800">
            <Eye className="w-3.5 h-3.5" />
          </button>
          {canManage && (
            <>
              <button type="button" title="Modifier" onClick={() => openEdit(r)} className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800">
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button type="button" title={r.isActive ? 'Archiver' : 'Réactiver'} onClick={() => setConfirmArchive(r)} className="p-1.5 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800">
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
        title={t('nav.warehouses')}
        subtitle="Surfaces de vente, réserves et dépôts centraux rattachés aux succursales."
        actions={
          canManage ? (
            <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md whitespace-nowrap">
              <Plus className="w-4 h-4" /> Nouvel entrepôt
            </button>
          ) : undefined
        }
      />
      <DataTable
        data={filtered}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/warehouses/${r.id}`)}
        exportFileName="entrepots"
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        toolbarExtra={
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ACTIVE' | 'ARCHIVED' | 'ALL')} className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md">
            <option value="ACTIVE">Actifs</option>
            <option value="ARCHIVED">Archivés</option>
            <option value="ALL">Tous</option>
          </select>
        }
      />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Modifier — ${editing.name}` : 'Créer un entrepôt'} maxWidth="max-w-md">
        <form onSubmit={handleSave} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          {!editing && (
            <div>
              <label className="block text-xs font-medium mb-1">Succursale de rattachement *</label>
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {branches.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name} ({b.city})</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Code *</label>
              <input type="text" required disabled={Boolean(editing)} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="WH-03" className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 disabled:opacity-60" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Nom *</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Dépôt Nord — Delmas" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Type d’entrepôt</label>
            <select value={type} onChange={(e) => setType(e.target.value as Warehouse['type'])} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              <option value="RETAIL_FLOOR">Surface de vente (RETAIL_FLOOR)</option>
              <option value="BACKROOM">Réserve succursale (BACKROOM)</option>
              <option value="CENTRAL_DEPOT">Dépôt central (CENTRAL_DEPOT)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">{saving ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmArchive)}
        title={confirmArchive?.isActive ? 'Archiver l’entrepôt' : 'Réactiver l’entrepôt'}
        message={confirmArchive?.isActive ? `Archiver « ${confirmArchive.name} » ? Impossible tant que du stock physique y est présent.` : `Réactiver « ${confirmArchive?.name} » ?`}
        confirmLabel={confirmArchive?.isActive ? 'Archiver' : 'Réactiver'}
        danger={Boolean(confirmArchive?.isActive)}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setConfirmArchive(null)}
      />
    </div>
  );
}

export function StockTransfersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canTransfer = hasPermission('inventory.transfer');

  const [modalOpen, setModalOpen] = useState(false);
  const [fromWhId, setFromWhId] = useState('');
  const [toWhId, setToWhId] = useState('');
  const [notes, setNotes] = useState('');
  const [dispatchNow, setDispatchNow] = useState(true);
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string }>>([{ productId: '', quantity: '1' }]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmCancelTr, setConfirmCancelTr] = useState<StockTransfer | null>(null);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['transfers', activeOrganizationId],
    queryFn: () => apiClient.getStockTransfers(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const activeWarehouses = warehouses.filter((w) => w.isActive);
  const activeProducts = products.filter((p) => p.isActive);

  const openModal = () => {
    setFromWhId(activeWarehouses[0]?.id || '');
    setToWhId(activeWarehouses[1]?.id || activeWarehouses[0]?.id || '');
    setNotes('');
    setDispatchNow(true);
    setLines([{ productId: activeProducts[0]?.id || '', quantity: '1' }]);
    setErr(null);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const tr = await apiClient.createDetailedStockTransfer({
        organizationId: activeOrganizationId,
        fromWarehouseId: fromWhId,
        toWarehouseId: toWhId,
        lines: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) || 0 })),
        notes: notes || undefined,
        dispatchNow,
      });
      await queryClient.invalidateQueries({ queryKey: ['transfers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      notifySuccess(dispatchNow ? 'Transfert expédié' : 'Brouillon créé', tr.transferNumber);
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const runTransition = async (tr: StockTransfer, action: 'DISPATCH' | 'RECEIVE' | 'CANCEL') => {
    try {
      await apiClient.transitionStockTransfer({
        organizationId: activeOrganizationId,
        transferId: tr.id,
        action,
      });
      await queryClient.invalidateQueries({ queryKey: ['transfers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      notifySuccess(
        action === 'DISPATCH' ? 'Transfert expédié' : action === 'RECEIVE' ? 'Transfert réceptionné' : 'Transfert annulé',
        tr.transferNumber
      );
      setConfirmCancelTr(null);
    } catch (error) {
      notifyError('Transition refusée', (error as ApiError).message);
      setConfirmCancelTr(null);
    }
  };

  const cols: DataTableColumn<StockTransfer>[] = [
    { key: 'transferNumber', header: 'N° Transfert', accessor: (r) => r.transferNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.transferNumber}</span> },
    { key: 'fromWarehouseName', header: 'Origine', accessor: (r) => r.fromWarehouseName },
    { key: 'toWarehouseName', header: 'Destination', accessor: (r) => r.toWarehouseName },
    { key: 'itemsCount', header: 'Lignes', align: 'right', accessor: (r) => r.itemsCount },
    { key: 'totalUnits', header: 'Unités', align: 'right', accessor: (r) => r.totalUnits },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'RECEIVED' ? 'success' : r.status === 'IN_TRANSIT' ? 'warning' : r.status === 'CANCELLED' ? 'danger' : 'neutral'}
          label={r.status}
        />
      ),
    },
    { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
    ...(canTransfer
      ? [
          {
            key: 'actions',
            header: 'Actions',
            sortable: false,
            align: 'right' as const,
            accessor: (r: StockTransfer) => r.id,
            render: (r: StockTransfer) => (
              <div className="inline-flex items-center gap-1">
                {r.status === 'DRAFT' && (
                  <button type="button" onClick={() => void runTransition(r, 'DISPATCH')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-blue-600 text-white rounded">
                    <Truck className="w-3 h-3" /> Expédier
                  </button>
                )}
                {r.status === 'IN_TRANSIT' && (
                  <button type="button" onClick={() => void runTransition(r, 'RECEIVE')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-emerald-600 text-white rounded">
                    <PackageCheck className="w-3 h-3" /> Réceptionner
                  </button>
                )}
                {(r.status === 'DRAFT' || r.status === 'IN_TRANSIT') && (
                  <button type="button" onClick={() => setConfirmCancelTr(r)} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300 rounded">
                    <XCircle className="w-3 h-3" /> Annuler
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.transfers')}
        subtitle="Mouvements inter-entrepôts, expéditions, réceptions et écritures automatiques de stock."
        actions={
          canTransfer && activeWarehouses.length >= 2 ? (
            <button type="button" onClick={openModal} className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap">
              <Plus className="w-4 h-4" /> Nouveau transfert
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="transferts_stock" onRefresh={() => void refetch()} isRefreshing={isFetching} />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title="Initier un transfert de stock multi-articles" maxWidth="max-w-lg">
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Entrepôt source *</label>
              <select value={fromWhId} onChange={(e) => setFromWhId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {activeWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Entrepôt destination *</label>
              <select value={toWhId} onChange={(e) => setToWhId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {activeWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Articles à transférer *</label>
              <button
                type="button"
                onClick={() => setLines([...lines, { productId: activeProducts[0]?.id || '', quantity: '1' }])}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
              >
                <Plus className="w-3 h-3" /> Ajouter ligne
              </button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={line.productId}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx].productId = e.target.value;
                    setLines(next);
                  }}
                  className="col-span-8 px-2.5 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  required
                  value={line.quantity}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx].quantity = e.target.value;
                    setLines(next);
                  }}
                  className="col-span-3 px-2.5 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
                {lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1.5 text-red-500 hover:bg-red-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Notes logistiques</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex: Camion navette #2" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={dispatchNow} onChange={(e) => setDispatchNow(e.target.checked)} />
            <span>Expédier immédiatement (déduit l’entrepôt source et passe en transit)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Envoi…' : dispatchNow ? 'Expédier transfert' : 'Enregistrer brouillon'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmCancelTr)}
        title="Annuler le transfert"
        message={`Annuler le transfert ${confirmCancelTr?.transferNumber} ? Si déjà expédié, les unités seront réintégrées dans l’entrepôt source.`}
        confirmLabel="Confirmer l’annulation"
        danger
        onConfirm={() => confirmCancelTr && void runTransition(confirmCancelTr, 'CANCEL')}
        onCancel={() => setConfirmCancelTr(null)}
      />
    </div>
  );
}

export function InventoryCountsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const canAdjust = hasPermission('inventory.adjust');

  const [modalOpen, setModalOpen] = useState(false);
  const [warehouseName, setWarehouseName] = useState('');
  const [scope, setScope] = useState('Comptage cyclique mensuel');
  const [itemsCounted, setItemsCounted] = useState('25');
  const [varianceUnits, setVarianceUnits] = useState('0');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [reconcileTarget, setReconcileTarget] = useState<InventoryCount | null>(null);
  const [recProductId, setRecProductId] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recErr, setRecErr] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['counts', activeOrganizationId],
    queryFn: () => apiClient.getInventoryCounts(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const effectiveWh = warehouseName || warehouses[0]?.name || 'Entrepôt Principal';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const cnt = await apiClient.createInventoryCount({
        organizationId: activeOrganizationId,
        warehouseName: effectiveWh,
        scope,
        itemsCounted: Number(itemsCounted) || 0,
        varianceUnits: Number(varianceUnits) || 0,
      });
      await queryClient.invalidateQueries({ queryKey: ['counts', activeOrganizationId] });
      notifySuccess('Campagne d’inventaire enregistrée', cnt.countNumber);
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget) return;
    setRecErr(null);
    setReconciling(true);
    try {
      const updated = await apiClient.reconcileInventoryCount({
        organizationId: activeOrganizationId,
        countId: reconcileTarget.id,
        productId: recProductId || products[0]?.id,
        notes: recNotes,
      });
      await queryClient.invalidateQueries({ queryKey: ['counts', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      notifySuccess('Inventaire réconcilié', `${updated.countNumber} (écart ${updated.varianceUnits} u.)`);
      setReconcileTarget(null);
    } catch (error) {
      setRecErr((error as ApiError).message);
    } finally {
      setReconciling(false);
    }
  };

  const cols: DataTableColumn<InventoryCount>[] = [
    { key: 'countNumber', header: 'N° Inventaire', accessor: (r) => r.countNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.countNumber}</span> },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName },
    { key: 'scope', header: 'Périmètre', accessor: (r) => r.scope },
    { key: 'itemsCounted', header: 'Articles comptés', align: 'right', accessor: (r) => r.itemsCounted },
    {
      key: 'varianceUnits',
      header: 'Écart unités',
      align: 'right',
      accessor: (r) => r.varianceUnits,
      render: (r) => (
        <span className={`font-mono font-semibold ${r.varianceUnits === 0 ? 'text-slate-500' : r.varianceUnits > 0 ? 'text-emerald-600' : 'text-red-600'}`}>
          {r.varianceUnits > 0 ? `+${r.varianceUnits}` : r.varianceUnits}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => <StatusText tone={r.status === 'RECONCILED' ? 'success' : 'warning'} label={r.status} />,
    },
    ...(canAdjust
      ? [
          {
            key: 'actions',
            header: 'Actions',
            sortable: false,
            align: 'right' as const,
            accessor: (r: InventoryCount) => r.id,
            render: (r: InventoryCount) =>
              r.status !== 'RECONCILED' ? (
                <button
                  type="button"
                  onClick={() => {
                    setReconcileTarget(r);
                    setRecProductId(products[0]?.id || '');
                    setRecNotes('');
                    setRecErr(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded"
                >
                  <Check className="w-3 h-3" /> Réconcilier
                </button>
              ) : null,
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.counts')}
        subtitle="Campagnes de comptage cyclique et réconciliation traçable des écarts d’inventaire."
        actions={
          canAdjust ? (
            <button type="button" onClick={() => { setErr(null); setModalOpen(true); }} className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md whitespace-nowrap">
              <Plus className="w-4 h-4" /> Nouvel inventaire
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="inventaires" onRefresh={() => void refetch()} isRefreshing={isFetching} />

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
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md disabled:opacity-60">{saving ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        title={`Réconcilier — ${reconcileTarget?.countNumber}`}
        subtitle={reconcileTarget ? `Écart constaté : ${reconcileTarget.varianceUnits} unité(s) sur ${reconcileTarget.warehouseName}` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReconcile} className="space-y-4">
          {recErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{recErr}</div>}
          {reconcileTarget && reconcileTarget.varianceUnits !== 0 && (
            <div>
              <label className="block text-xs font-medium mb-1">Produit d’imputation de l’écart</label>
              <select value={recProductId} onChange={(e) => setRecProductId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Commentaire de validation</label>
            <input type="text" value={recNotes} onChange={(e) => setRecNotes(e.target.value)} placeholder="Ex: Écart validé par chef d’entrepôt" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setReconcileTarget(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={reconciling} className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md">{reconciling ? 'Réconciliation…' : 'Valider la réconciliation'}</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function PurchaseOrdersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, reportingCurrency, hasPermission } = useAppStore();
  const canManage = hasPermission('purchasing.manage');
  const canApprove = hasPermission('purchasing.approve') || canManage;

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [expectedDate, setExpectedDate] = useState('2026-12-28');
  const [notes, setNotes] = useState('');
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [lines, setLines] = useState<Array<{ productId: string; orderedQty: string; unitCost: string }>>([]);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmCancelPo, setConfirmCancelPo] = useState<PurchaseOrder | null>(null);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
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
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return data;
    return data.filter((p) => p.status === statusFilter);
  }, [data, statusFilter]);

  if (isLoading) return <LoadingState />;

  const activeProds = products.filter((p) => p.isActive);

  const openCreate = () => {
    setEditingPo(null);
    setSupplierId(suppliers[0]?.id || '');
    setWarehouseId(warehouses[0]?.id || '');
    setExpectedDate(new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));
    setNotes('');
    setSaveAsDraft(false);
    const firstProd = activeProds[0];
    setLines([{ productId: firstProd?.id || '', orderedQty: '10', unitCost: firstProd?.costPrice || '100.00' }]);
    setErr(null);
    setModalOpen(true);
  };

  const openEditDraft = (po: PurchaseOrder) => {
    setEditingPo(po);
    setSupplierId(po.supplierId);
    setWarehouseId(po.warehouseId);
    setExpectedDate(po.expectedDate);
    setNotes(po.notes || '');
    setSaveAsDraft(true);
    setLines(
      po.lines && po.lines.length > 0
        ? po.lines.map((l) => ({ productId: l.productId, orderedQty: String(l.orderedQty), unitCost: l.unitCost }))
        : [{ productId: activeProds[0]?.id || '', orderedQty: '1', unitCost: activeProds[0]?.costPrice || '100.00' }]
    );
    setErr(null);
    setModalOpen(true);
  };

  const estimatedTotal = lines.reduce((sum, l) => sum + (Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0), 0).toFixed(2);

  const handleSavePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const payloadLines = lines.map((l) => ({
        productId: l.productId,
        orderedQty: Number(l.orderedQty) || 0,
        unitCost: l.unitCost,
      }));
      if (editingPo) {
        const updated = await apiClient.updateDraftPurchaseOrder({
          organizationId: activeOrganizationId,
          poId: editingPo.id,
          supplierId,
          warehouseId,
          expectedDate,
          notes: notes || undefined,
          lines: payloadLines,
        });
        notifySuccess('Brouillon mis à jour', updated.poNumber);
      } else {
        const created = await apiClient.createDetailedPurchaseOrder({
          organizationId: activeOrganizationId,
          branchId: activeBranchId,
          warehouseId,
          supplierId,
          currency: reportingCurrency,
          expectedDate,
          notes: notes || undefined,
          saveAsDraft,
          lines: payloadLines,
        });
        notifySuccess(saveAsDraft ? 'Brouillon PO créé' : 'Bon de commande soumis', created.poNumber);
      }
      await queryClient.invalidateQueries({ queryKey: ['purchaseOrders', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (po: PurchaseOrder, action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'CANCEL') => {
    try {
      const updated = await apiClient.transitionPurchaseOrder({
        organizationId: activeOrganizationId,
        poId: po.id,
        action,
      });
      await queryClient.invalidateQueries({ queryKey: ['purchaseOrders', activeOrganizationId] });
      notifySuccess(`Bon ${updated.poNumber} → ${updated.status}`);
      setConfirmCancelPo(null);
    } catch (error) {
      notifyError('Transition refusée', (error as ApiError).message);
      setConfirmCancelPo(null);
    }
  };

  const cols: DataTableColumn<PurchaseOrder>[] = [
    { key: 'poNumber', header: 'N° Bon Commande', accessor: (r) => r.poNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.poNumber}</span> },
    { key: 'supplierName', header: 'Fournisseur', accessor: (r) => r.supplierName },
    { key: 'itemsCount', header: 'Lignes', align: 'right', accessor: (r) => r.itemsCount },
    { key: 'expectedDate', header: 'Livraison prévue', accessor: (r) => r.expectedDate },
    { key: 'totalAmount', header: 'Montant', align: 'right', accessor: (r) => Number(r.totalAmount), render: (r) => <CurrencyDisplay amount={r.totalAmount} currency={r.currency} className="font-semibold" /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'RECEIVED' || r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' || r.status === 'CANCELLED' ? 'danger' : r.status === 'DRAFT' ? 'neutral' : 'warning'}
          label={r.status}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Workflow',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          {canManage && r.status === 'DRAFT' && (
            <>
              <button type="button" title="Modifier brouillon" onClick={() => openEditDraft(r)} className="p-1.5 text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded">
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => void handleTransition(r, 'SUBMIT')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-blue-600 text-white rounded">
                <Send className="w-3 h-3" /> Soumettre
              </button>
            </>
          )}
          {canApprove && r.status === 'PENDING_APPROVAL' && (
            <>
              <button type="button" onClick={() => void handleTransition(r, 'APPROVE')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-emerald-600 text-white rounded">
                <Check className="w-3 h-3" /> Approuver
              </button>
              <button type="button" onClick={() => void handleTransition(r, 'REJECT')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-red-50 text-red-700 rounded">
                Rejeter
              </button>
            </>
          )}
          {(r.status === 'APPROVED' || r.status === 'PARTIAL_RECEIVED') && (
            <button type="button" onClick={() => navigate('/receiving')} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200">
              <PackageCheck className="w-3 h-3" /> Réceptionner
            </button>
          )}
          {canManage && ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(r.status) && (
            <button type="button" title="Annuler le bon" onClick={() => setConfirmCancelPo(r)} className="p-1.5 text-red-500 hover:bg-red-50 rounded">
              <XCircle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.purchasing')}
        subtitle="Bons de commande multi-lignes, brouillons, workflow d’approbation et suivi des achats."
        actions={
          canManage && suppliers.length > 0 ? (
            <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md whitespace-nowrap">
              <Plus className="w-4 h-4" /> Nouveau bon de commande
            </button>
          ) : undefined
        }
      />
      <DataTable
        data={filtered}
        columns={cols}
        rowKey={(r) => r.id}
        exportFileName="commandes_fournisseurs"
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        toolbarExtra={
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md">
            <option value="ALL">Tous statuts</option>
            <option value="DRAFT">Brouillons (DRAFT)</option>
            <option value="PENDING_APPROVAL">En attente d’approbation</option>
            <option value="APPROVED">Approuvés</option>
            <option value="PARTIAL_RECEIVED">Réception partielle</option>
            <option value="RECEIVED">Reçus</option>
            <option value="REJECTED">Rejetés</option>
            <option value="CANCELLED">Annulés</option>
          </select>
        }
      />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title={editingPo ? `Modifier brouillon — ${editingPo.poNumber}` : 'Émettre un bon de commande fournisseur'} maxWidth="max-w-2xl">
        <form onSubmit={handleSavePo} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Fournisseur *</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {suppliers.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Entrepôt réception *</label>
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {warehouses.filter((w) => w.isActive).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Livraison prévue *</label>
              <input type="date" required value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Lignes d’achat ({reportingCurrency}) *</label>
              <button
                type="button"
                onClick={() => {
                  const p = activeProds[0];
                  setLines([...lines, { productId: p?.id || '', orderedQty: '5', unitCost: p?.costPrice || '100.00' }]);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
              >
                <Plus className="w-3 h-3" /> Ajouter ligne
              </button>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={l.productId}
                  onChange={(e) => {
                    const p = activeProds.find((x) => x.id === e.target.value);
                    const next = [...lines];
                    next[idx].productId = e.target.value;
                    if (p) next[idx].unitCost = p.costPrice;
                    setLines(next);
                  }}
                  className="col-span-6 px-2.5 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  {activeProds.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                </select>
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="Qté"
                  value={l.orderedQty}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx].orderedQty = e.target.value;
                    setLines(next);
                  }}
                  className="col-span-2 px-2.5 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="Coût u."
                  value={l.unitCost}
                  onChange={(e) => {
                    const next = [...lines];
                    next[idx].unitCost = e.target.value;
                    setLines(next);
                  }}
                  className="col-span-3 px-2.5 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
                {lines.length > 1 && (
                  <button type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="col-span-1 p-1.5 text-red-500 hover:bg-red-50 rounded">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            <div className="flex justify-end text-xs font-semibold pt-1">
              Total estimé : <span className="ml-2 font-mono"><CurrencyDisplay amount={estimatedTotal} currency={reportingCurrency} /></span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Notes / Conditions</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>

          {!editingPo && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={saveAsDraft} onChange={(e) => setSaveAsDraft(e.target.checked)} />
              <span>Enregistrer en brouillon (DRAFT) sans soumettre à l’approbation</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : editingPo ? 'Mettre à jour brouillon' : saveAsDraft ? 'Enregistrer brouillon' : 'Soumettre commande'}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmCancelPo)}
        title="Annuler le bon de commande"
        message={`Confirmer l’annulation du bon ${confirmCancelPo?.poNumber} ?`}
        confirmLabel="Annuler le bon"
        danger
        onConfirm={() => confirmCancelPo && void handleTransition(confirmCancelPo, 'CANCEL')}
        onCancel={() => setConfirmCancelPo(null)}
      />
    </div>
  );
}

export function GoodsReceivingPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canManage = hasPermission('purchasing.manage');

  const [receivePo, setReceivePo] = useState<PurchaseOrder | null>(null);
  const [lineQtys, setLineQtys] = useState<Record<string, string>>({});
  const [fallbackProductId, setFallbackProductId] = useState('');
  const [fallbackQty, setFallbackQty] = useState('1');
  const [recNotes, setRecNotes] = useState('');
  const [recErr, setRecErr] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);

  const [returnPo, setReturnPo] = useState<PurchaseOrder | null>(null);
  const [retProductId, setRetProductId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retReason, setRetReason] = useState('');
  const [retErr, setRetErr] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['purchaseOrders', activeOrganizationId],
    queryFn: () => apiClient.getPurchaseOrders(activeOrganizationId),
  });
  const { data: returns = [] } = useQuery({
    queryKey: ['purchaseReturns', activeOrganizationId],
    queryFn: () => apiClient.getPurchaseReturns(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const eligible = data.filter((p) => p.status === 'APPROVED' || p.status === 'PARTIAL_RECEIVED' || p.status === 'RECEIVED');

  const openReceiveModal = (po: PurchaseOrder) => {
    setReceivePo(po);
    const map: Record<string, string> = {};
    if (po.lines && po.lines.length > 0) {
      for (const l of po.lines) {
        map[l.productId] = String(Math.max(0, l.orderedQty - l.receivedQty));
      }
    }
    setLineQtys(map);
    setFallbackProductId(products[0]?.id || '');
    setFallbackQty(String(po.itemsCount || 1));
    setRecNotes('');
    setRecErr(null);
  };

  const openReturnModal = (po: PurchaseOrder) => {
    setReturnPo(po);
    setRetProductId(po.lines?.[0]?.productId || products[0]?.id || '');
    setRetQty('1');
    setRetReason('');
    setRetErr(null);
  };

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivePo) return;
    setRecErr(null);
    setReceiving(true);
    try {
      const updated = await apiClient.receivePurchaseOrder({
        organizationId: activeOrganizationId,
        poId: receivePo.id,
        receivedLines:
          receivePo.lines && receivePo.lines.length > 0
            ? receivePo.lines.map((l) => ({ productId: l.productId, quantity: Number(lineQtys[l.productId] || 0) }))
            : undefined,
        fallbackProductId: receivePo.lines && receivePo.lines.length > 0 ? undefined : fallbackProductId,
        fallbackQty: receivePo.lines && receivePo.lines.length > 0 ? undefined : Number(fallbackQty) || 1,
        notes: recNotes || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['purchaseOrders', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      notifySuccess('Réception enregistrée', `${updated.poNumber} → ${updated.status}`);
      setReceivePo(null);
    } catch (error) {
      setRecErr((error as ApiError).message);
    } finally {
      setReceiving(false);
    }
  };

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnPo) return;
    setRetErr(null);
    setReturning(true);
    try {
      const created = await apiClient.createPurchaseReturn({
        organizationId: activeOrganizationId,
        poId: returnPo.id,
        productId: retProductId,
        quantity: Number(retQty) || 0,
        reason: retReason,
      });
      await queryClient.invalidateQueries({ queryKey: ['purchaseReturns', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      notifySuccess('Retour fournisseur créé', `${created.returnNumber} (-${created.quantity} u.)`);
      setReturnPo(null);
    } catch (error) {
      setRetErr((error as ApiError).message);
    } finally {
      setReturning(false);
    }
  };

  const cols: DataTableColumn<PurchaseOrder>[] = [
    { key: 'poNumber', header: 'Bon d’origine', accessor: (r) => r.poNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.poNumber}</span> },
    { key: 'supplierName', header: 'Fournisseur', accessor: (r) => r.supplierName },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName || r.warehouseId },
    { key: 'itemsCount', header: 'Lignes', align: 'right', accessor: (r) => r.itemsCount },
    {
      key: 'status',
      header: 'Statut réception',
      accessor: (r) => r.status,
      render: (r) => <StatusText tone={r.status === 'RECEIVED' ? 'success' : 'warning'} label={r.status} />,
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            sortable: false,
            align: 'right' as const,
            accessor: (r: PurchaseOrder) => r.id,
            render: (r: PurchaseOrder) => (
              <div className="inline-flex items-center gap-1">
                {(r.status === 'APPROVED' || r.status === 'PARTIAL_RECEIVED') && (
                  <button type="button" onClick={() => openReceiveModal(r)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded">
                    <PackageCheck className="w-3 h-3" /> Réceptionner
                  </button>
                )}
                {(r.status === 'PARTIAL_RECEIVED' || r.status === 'RECEIVED') && (
                  <button type="button" onClick={() => openReturnModal(r)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 rounded">
                    <RotateCcw className="w-3 h-3" /> Retour fournisseur
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const retCols: DataTableColumn<PurchaseReturn>[] = [
    { key: 'returnNumber', header: 'N° Retour', accessor: (r) => r.returnNumber, render: (r) => <span className="font-mono font-semibold">{r.returnNumber}</span> },
    { key: 'poNumber', header: 'Bon d’origine', accessor: (r) => r.poNumber },
    { key: 'supplierName', header: 'Fournisseur', accessor: (r) => r.supplierName },
    { key: 'productName', header: 'Produit', accessor: (r) => r.productName },
    { key: 'quantity', header: 'Qté', align: 'right', accessor: (r) => r.quantity },
    { key: 'amount', header: 'Avoir estimé', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} /> },
    { key: 'reason', header: 'Motif', accessor: (r) => r.reason },
    { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.receiving')} subtitle="Réceptions partielles/complètes de marchandises, mouvements d’entrée et retours fournisseurs." />
      <DataTable data={eligible} columns={cols} rowKey={(r) => r.id} exportFileName="receptions_marchandises" onRefresh={() => void refetch()} isRefreshing={isFetching} />

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">Historique des retours fournisseurs ({returns.length})</h2>
        <DataTable data={returns} columns={retCols} rowKey={(r) => r.id} exportFileName="retours_fournisseurs" emptyTitle="Aucun retour fournisseur enregistré." />
      </div>

      <ModalShell open={Boolean(receivePo)} onClose={() => setReceivePo(null)} title={`Réceptionner — ${receivePo?.poNumber}`} subtitle={receivePo?.supplierName} maxWidth="max-w-lg">
        <form onSubmit={handleReceive} className="space-y-4">
          {recErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{recErr}</div>}
          {receivePo?.lines && receivePo.lines.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold">Quantités reçues par article (partiel ou complet)</div>
              {receivePo.lines.map((l) => {
                const remaining = Math.max(0, l.orderedQty - l.receivedQty);
                return (
                  <div key={l.productId} className="grid grid-cols-12 gap-2 items-center text-xs p-2 bg-slate-50 dark:bg-slate-800/50 rounded">
                    <div className="col-span-6">
                      <div className="font-medium">{l.productName}</div>
                      <div className="text-[11px] text-slate-500">Commandé: {l.orderedQty} · Reçu: {l.receivedQty} · Reste: {remaining}</div>
                    </div>
                    <div className="col-span-6">
                      <input
                        type="number"
                        min="0"
                        max={remaining}
                        value={lineQtys[l.productId] ?? '0'}
                        onChange={(e) => setLineQtys({ ...lineQtys, [l.productId]: e.target.value })}
                        className="w-full px-2.5 py-1.5 font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Produit reçu</label>
                <select value={fallbackProductId} onChange={(e) => setFallbackProductId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                  {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Quantité reçue</label>
                <input type="number" min="1" required value={fallbackQty} onChange={(e) => setFallbackQty(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Observation / N° bordereau livraison</label>
            <input type="text" value={recNotes} onChange={(e) => setRecNotes(e.target.value)} placeholder="Ex: BL-4421 conforme" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setReceivePo(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={receiving} className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md">{receiving ? 'Validation…' : 'Valider la réception'}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell open={Boolean(returnPo)} onClose={() => setReturnPo(null)} title={`Retour fournisseur — ${returnPo?.poNumber}`} subtitle="Déduit le stock disponible, crée un mouvement PURCHASE_RETURN et réduit le solde fournisseur." maxWidth="max-w-md">
        <form onSubmit={handleReturn} className="space-y-4">
          {retErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{retErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Produit retourné *</label>
            <select value={retProductId} onChange={(e) => setRetProductId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              {(returnPo?.lines && returnPo.lines.length > 0 ? returnPo.lines : products.map((p) => ({ productId: p.id, productName: p.name }))).map((item) => (
                <option key={item.productId} value={item.productId}>{item.productName}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Quantité retournée *</label>
            <input type="number" min="1" required value={retQty} onChange={(e) => setRetQty(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Motif de retour *</label>
            <input type="text" required value={retReason} onChange={(e) => setRetReason(e.target.value)} placeholder="Ex: Lot endommagé à la livraison" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setReturnPo(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={returning} className="px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md">{returning ? 'Traitement…' : 'Confirmer le retour'}</button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function SuppliersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, hasPermission } = useAppStore();
  const canManage = hasPermission('purchasing.manage');

  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'ARCHIVED' | 'ALL'>('ACTIVE');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [country, setCountry] = useState('Haïti');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState<Supplier | null>(null);

  const { data = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['suppliers', activeOrganizationId],
    queryFn: () => apiClient.getSuppliers(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    return data.filter((s) => {
      if (statusFilter === 'ACTIVE' && !s.isActive) return false;
      if (statusFilter === 'ARCHIVED' && s.isActive) return false;
      return true;
    });
  }, [data, statusFilter]);

  if (isLoading) return <LoadingState />;

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setContactPerson('');
    setPhone('');
    setEmail('');
    setAddress('');
    setTaxId('');
    setCountry('Haïti');
    setPaymentTermsDays('30');
    setNotes('');
    setErr(null);
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setCode(s.code);
    setName(s.name);
    setContactPerson(s.contactPerson || '');
    setPhone(s.phone || '');
    setEmail(s.email || '');
    setAddress(s.address || '');
    setTaxId(s.taxId || '');
    setCountry(s.country || 'Haïti');
    setPaymentTermsDays(String(s.paymentTermsDays));
    setNotes(s.notes || '');
    setErr(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editing) {
        const updated = await apiClient.updateSupplier({
          organizationId: activeOrganizationId,
          supplierId: editing.id,
          name,
          contactPerson,
          phone,
          email,
          address,
          taxId,
          country,
          paymentTermsDays: Number(paymentTermsDays) || 30,
          notes,
        });
        notifySuccess('Fournisseur mis à jour', updated.name);
      } else {
        const created = await apiClient.createSupplier({
          organizationId: activeOrganizationId,
          code,
          name,
          contactPerson,
          phone,
          email,
          address: address || undefined,
          taxId: taxId || undefined,
          country,
          currency: reportingCurrency,
          paymentTermsDays: Number(paymentTermsDays) || 30,
          notes: notes || undefined,
        });
        notifySuccess('Fournisseur enregistré', `${created.name} (${created.code})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!confirmArchive) return;
    try {
      const updated = await apiClient.updateSupplier({
        organizationId: activeOrganizationId,
        supplierId: confirmArchive.id,
        isActive: !confirmArchive.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Fournisseur réactivé' : 'Fournisseur archivé', updated.name);
      setConfirmArchive(null);
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
      setConfirmArchive(null);
    }
  };

  const cols: DataTableColumn<Supplier>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.code}</span> },
    {
      key: 'name',
      header: 'Fournisseur',
      accessor: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-semibold">{r.name}</div>
          {r.email && <div className="text-[11px] text-slate-400">{r.email}</div>}
        </div>
      ),
    },
    { key: 'contactPerson', header: 'Contact', accessor: (r) => r.contactPerson },
    { key: 'country', header: 'Pays', accessor: (r) => r.country },
    { key: 'paymentTermsDays', header: 'Délai (j)', align: 'right', accessor: (r) => r.paymentTermsDays },
    { key: 'currentBalance', header: 'Solde dû', align: 'right', accessor: (r) => Number(r.currentBalance), render: (r) => <CurrencyDisplay amount={r.currentBalance} currency={r.currency} className="font-semibold" /> },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => <StatusText tone={r.isActive ? 'success' : 'neutral'} label={r.isActive ? 'Actif' : 'Archivé'} />,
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
            title="Fiche fournisseur, factures & paiements"
            onClick={() => navigate(`/suppliers/${r.id}`)}
            className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          {canManage && (
            <>
              <button
                type="button"
                title="Modifier"
                onClick={() => openEdit(r)}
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
        title={t('nav.suppliers')}
        subtitle="Annuaire des fournisseurs locaux et internationaux, délais, factures et encours à payer."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouveau fournisseur
            </button>
          ) : undefined
        }
      />
      <DataTable
        data={filtered}
        columns={cols}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/suppliers/${r.id}`)}
        exportFileName="fournisseurs"
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        toolbarExtra={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ACTIVE' | 'ARCHIVED' | 'ALL')}
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="ACTIVE">Actifs</option>
            <option value="ARCHIVED">Archivés</option>
            <option value="ALL">Tous statuts</option>
          </select>
        }
      />

      <ModalShell open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Modifier — ${editing.name}` : 'Ajouter un fournisseur'} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Code *</label>
              <input type="text" required disabled={Boolean(editing)} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SUP-09" className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 disabled:opacity-60" />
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">NIF / Tax ID</label>
              <input type="text" value={taxId} onChange={(e) => setTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmArchive)}
        title={confirmArchive?.isActive ? 'Archiver le fournisseur' : 'Réactiver le fournisseur'}
        message={
          confirmArchive?.isActive
            ? `Archiver « ${confirmArchive.name} » ? Refusé tant qu’un solde fournisseur reste dû.`
            : `Réactiver « ${confirmArchive?.name} » ?`
        }
        confirmLabel={confirmArchive?.isActive ? 'Archiver' : 'Réactiver'}
        danger={Boolean(confirmArchive?.isActive)}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setConfirmArchive(null)}
      />
    </div>
  );
}

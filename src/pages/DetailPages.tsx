import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  Banknote,
  Edit3,
  FileText,
  RotateCcw,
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
  StatusText,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import type {
  CurrencyCode,
  PurchaseOrder,
  SupplierInvoice,
  SupplierPayment,
} from '@/src/types/domain';
import { compareMoney, formatDateTime } from '@/src/utils/money';

export function SupplierDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canManage = hasPermission('purchasing.manage');

  const [tab, setTab] = useState<'PO' | 'INVOICES' | 'PAYMENTS' | 'NOTES'>('PO');

  const [editOpen, setEditOpen] = useState(false);
  const [edName, setEdName] = useState('');
  const [edContact, setEdContact] = useState('');
  const [edPhone, setEdPhone] = useState('');
  const [edEmail, setEdEmail] = useState('');
  const [edAddress, setEdAddress] = useState('');
  const [edTaxId, setEdTaxId] = useState('');
  const [edCountry, setEdCountry] = useState('');
  const [edTerms, setEdTerms] = useState('30');
  const [edNotes, setEdNotes] = useState('');
  const [edErr, setEdErr] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [invOpen, setInvOpen] = useState(false);
  const [invNumber, setInvNumber] = useState('');
  const [invPoId, setInvPoId] = useState('');
  const [invCurrency, setInvCurrency] = useState<CurrencyCode>('HTG');
  const [invAmount, setInvAmount] = useState('');
  const [invDate, setInvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invDueDate, setInvDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)
  );
  const [invNotes, setInvNotes] = useState('');
  const [invErr, setInvErr] = useState<string | null>(null);
  const [savingInv, setSavingInv] = useState(false);

  const [payOpen, setPayOpen] = useState(false);
  const [payInvId, setPayInvId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>('HTG');
  const [payMethod, setPayMethod] = useState<'BANK_TRANSFER' | 'CASH' | 'CARD' | 'MONCASH' | 'NATCASH'>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payErr, setPayErr] = useState<string | null>(null);
  const [savingPay, setSavingPay] = useState(false);

  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);

  const { data: suppliers = [], isLoading } = useQuery({
    queryKey: ['suppliers', activeOrganizationId],
    queryFn: () => apiClient.getSuppliers(activeOrganizationId),
  });
  const { data: purchaseOrders = [] } = useQuery({
    queryKey: ['purchaseOrders', activeOrganizationId],
    queryFn: () => apiClient.getPurchaseOrders(activeOrganizationId),
  });
  const { data: invoices = [] } = useQuery({
    queryKey: ['supplierInvoices', activeOrganizationId, id],
    queryFn: () => apiClient.getSupplierInvoices(activeOrganizationId, id),
    enabled: Boolean(id),
  });
  const { data: payments = [] } = useQuery({
    queryKey: ['supplierPayments', activeOrganizationId, id],
    queryFn: () => apiClient.getSupplierPayments(activeOrganizationId, id),
    enabled: Boolean(id),
  });
  const { data: auditLogs = [] } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const supplier = suppliers.find((s) => s.id === id);
  if (!supplier) {
    return (
      <ErrorState
        message="Fournisseur introuvable dans cette société."
        onRetry={() => navigate('/suppliers')}
      />
    );
  }

  const supplierPOs = purchaseOrders.filter((p) => p.supplierId === supplier.id);
  const openInvoices = invoices.filter((i) => i.status !== 'PAID');
  const supplierAudit = auditLogs.filter(
    (a) =>
      a.entityId === supplier.code ||
      invoices.some((i) => i.invoiceNumber === a.entityId) ||
      payments.some((p) => p.paymentNumber === a.entityId)
  );

  const openEdit = () => {
    setEdName(supplier.name);
    setEdContact(supplier.contactPerson || '');
    setEdPhone(supplier.phone || '');
    setEdEmail(supplier.email || '');
    setEdAddress(supplier.address || '');
    setEdTaxId(supplier.taxId || '');
    setEdCountry(supplier.country || 'Haïti');
    setEdTerms(String(supplier.paymentTermsDays));
    setEdNotes(supplier.notes || '');
    setEdErr(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdErr(null);
    setSavingEdit(true);
    try {
      await apiClient.updateSupplier({
        organizationId: activeOrganizationId,
        supplierId: supplier.id,
        name: edName,
        contactPerson: edContact,
        phone: edPhone,
        email: edEmail,
        address: edAddress,
        taxId: edTaxId,
        country: edCountry,
        paymentTermsDays: Number(edTerms) || 30,
        notes: edNotes,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Fournisseur mis à jour', edName);
      setEditOpen(false);
    } catch (err) {
      setEdErr((err as ApiError).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setInvErr(null);
    setSavingInv(true);
    try {
      const inv = await apiClient.createSupplierInvoice({
        organizationId: activeOrganizationId,
        supplierId: supplier.id,
        invoiceNumber: invNumber,
        poId: invPoId || undefined,
        currency: invCurrency,
        totalAmount: invAmount,
        invoiceDate: invDate,
        dueDate: invDueDate,
        notes: invNotes || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['supplierInvoices', activeOrganizationId, supplier.id] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Facture fournisseur enregistrée', `${inv.invoiceNumber} — ${inv.totalAmount} ${inv.currency}`);
      setInvNumber('');
      setInvAmount('');
      setInvNotes('');
      setInvOpen(false);
      setTab('INVOICES');
    } catch (err) {
      setInvErr((err as ApiError).message);
    } finally {
      setSavingInv(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayErr(null);
    setSavingPay(true);
    try {
      const pay = await apiClient.recordSupplierPayment({
        organizationId: activeOrganizationId,
        supplierId: supplier.id,
        invoiceId: payInvId || undefined,
        amount: payAmount,
        currency: payCurrency,
        method: payMethod,
        reference: payRef || undefined,
        notes: payNotes || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['supplierInvoices', activeOrganizationId, supplier.id] });
      await queryClient.invalidateQueries({ queryKey: ['supplierPayments', activeOrganizationId, supplier.id] });
      await queryClient.invalidateQueries({ queryKey: ['accountingEntries', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Paiement fournisseur enregistré', `${pay.paymentNumber} — ${pay.amount} ${pay.currency}`);
      setPayOpen(false);
      setTab('PAYMENTS');
    } catch (err) {
      setPayErr((err as ApiError).message);
    } finally {
      setSavingPay(false);
    }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await apiClient.updateSupplier({
        organizationId: activeOrganizationId,
        supplierId: supplier.id,
        notes: notesDraft ?? supplier.notes ?? '',
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      setNotesDraft(null);
      notifySuccess('Notes enregistrées');
    } catch (err) {
      notifyError('Sauvegarde impossible', (err as ApiError).message);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleArchiveToggle = async () => {
    try {
      const updated = await apiClient.updateSupplier({
        organizationId: activeOrganizationId,
        supplierId: supplier.id,
        isActive: !supplier.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['suppliers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Fournisseur réactivé' : 'Fournisseur archivé', updated.name);
      setArchiveConfirm(false);
    } catch (err) {
      notifyError('Action impossible', (err as ApiError).message);
      setArchiveConfirm(false);
    }
  };

  const poCols: DataTableColumn<PurchaseOrder>[] = [
    { key: 'poNumber', header: 'N° Bon', accessor: (r) => r.poNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.poNumber}</span> },
    { key: 'warehouseName', header: 'Entrepôt', accessor: (r) => r.warehouseName || r.warehouseId },
    { key: 'itemsCount', header: 'Lignes', align: 'right', accessor: (r) => r.itemsCount },
    { key: 'totalAmount', header: 'Montant', align: 'right', accessor: (r) => Number(r.totalAmount), render: (r) => <CurrencyDisplay amount={r.totalAmount} currency={r.currency} className="font-semibold" /> },
    { key: 'expectedDate', header: 'Livraison prévue', accessor: (r) => r.expectedDate },
    { key: 'status', header: 'Statut', accessor: (r) => r.status },
  ];

  const invCols: DataTableColumn<SupplierInvoice>[] = [
    { key: 'invoiceNumber', header: 'N° Facture', accessor: (r) => r.invoiceNumber, render: (r) => <span className="font-mono font-semibold text-blue-600">{r.invoiceNumber}</span> },
    { key: 'poNumber', header: 'Bon lié', accessor: (r) => r.poNumber || '—' },
    { key: 'invoiceDate', header: 'Émission', accessor: (r) => r.invoiceDate },
    { key: 'dueDate', header: 'Échéance', accessor: (r) => r.dueDate },
    { key: 'totalAmount', header: 'Total', align: 'right', accessor: (r) => Number(r.totalAmount), render: (r) => <CurrencyDisplay amount={r.totalAmount} currency={r.currency} className="font-semibold" /> },
    { key: 'paidAmount', header: 'Payé', align: 'right', accessor: (r) => Number(r.paidAmount), render: (r) => <CurrencyDisplay amount={r.paidAmount} currency={r.currency} /> },
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'PAID' ? 'success' : r.status === 'PARTIAL' ? 'warning' : 'danger'}
          label={r.status}
        />
      ),
    },
  ];

  const payCols: DataTableColumn<SupplierPayment>[] = [
    { key: 'paymentNumber', header: 'N° Paiement', accessor: (r) => r.paymentNumber, render: (r) => <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{r.paymentNumber}</span> },
    { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
    { key: 'invoiceNumber', header: 'Facture imputée', accessor: (r) => r.invoiceNumber || '—' },
    { key: 'method', header: 'Méthode', accessor: (r) => r.method },
    { key: 'reference', header: 'Référence', accessor: (r) => r.reference || '—' },
    { key: 'amount', header: 'Montant réglé', align: 'right', accessor: (r) => Number(r.amount), render: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: 'recordedBy', header: 'Opérateur', accessor: (r) => r.recordedBy },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/suppliers')}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl md:text-2xl font-display font-bold">{supplier.name}</h1>
              <span className="font-mono text-xs text-slate-500">{supplier.code} · {supplier.country}</span>
              <StatusText tone={supplier.isActive ? 'success' : 'neutral'} label={supplier.isActive ? 'Actif' : 'Archivé'} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Contact : {supplier.contactPerson || '—'} · {supplier.phone || '—'} · {supplier.email || '—'}
              {supplier.address ? ` · ${supplier.address}` : ''}
              {supplier.taxId ? ` · NIF ${supplier.taxId}` : ''}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInvCurrency(supplier.currency);
                setInvErr(null);
                setInvOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50"
            >
              <FileText className="w-3.5 h-3.5" />
              Facture fournisseur
            </button>
            <button
              type="button"
              disabled={compareMoney(supplier.currentBalance, '0') <= 0}
              onClick={() => {
                setPayInvId(openInvoices[0]?.id || '');
                setPayAmount(supplier.currentBalance);
                setPayCurrency(supplier.currency);
                setPayErr(null);
                setPayOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-40"
            >
              <Banknote className="w-3.5 h-3.5" />
              Régler fournisseur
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
              {supplier.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              {supplier.isActive ? 'Archiver' : 'Réactiver'}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Solde dû fournisseur"
          value={<CurrencyDisplay amount={supplier.currentBalance} currency={supplier.currency} />}
          tone={compareMoney(supplier.currentBalance, '0') > 0 ? 'warning' : 'success'}
        />
        <KpiCard label="Bons de commande" value={supplierPOs.length} />
        <KpiCard label="Factures ouvertes" value={openInvoices.length} hint={`${invoices.length} enregistrée(s)`} />
        <KpiCard label="Délai contractuel" value={`${supplier.paymentTermsDays} j`} />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {([
          { id: 'PO', label: `Bons de commande (${supplierPOs.length})` },
          { id: 'INVOICES', label: `Factures fournisseurs (${invoices.length})` },
          { id: 'PAYMENTS', label: `Paiements effectués (${payments.length})` },
          { id: 'NOTES', label: `Notes & Audit (${supplierAudit.length})` },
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

      {tab === 'PO' && (
        <DataTable
          data={supplierPOs}
          columns={poCols}
          rowKey={(r) => r.id}
          exportFileName={`po_${supplier.code}`}
          emptyTitle="Aucun bon de commande associé à ce fournisseur."
        />
      )}

      {tab === 'INVOICES' && (
        <DataTable
          data={invoices}
          columns={invCols}
          rowKey={(r) => r.id}
          exportFileName={`factures_fournisseur_${supplier.code}`}
          emptyTitle="Aucune facture fournisseur enregistrée."
        />
      )}

      {tab === 'PAYMENTS' && (
        <DataTable
          data={payments}
          columns={payCols}
          rowKey={(r) => r.id}
          exportFileName={`paiements_fournisseur_${supplier.code}`}
          emptyTitle="Aucun paiement fournisseur enregistré."
        />
      )}

      {tab === 'NOTES' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold">Notes fournisseur & conditions</h2>
            <textarea
              rows={5}
              disabled={!canManage}
              value={notesDraft ?? supplier.notes ?? ''}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="RIB / Coordonnées bancaires, incoterms, contacts logistiques…"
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
            <h2 className="text-sm font-semibold">Journal d’audit fournisseur</h2>
            <AuditTimeline logs={supplierAudit} />
          </div>
        </div>
      )}

      <ModalShell open={editOpen} onClose={() => setEditOpen(false)} title={`Modifier — ${supplier.name}`} maxWidth="max-w-lg">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          {edErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{edErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Raison sociale *</label>
            <input type="text" required value={edName} onChange={(e) => setEdName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Contact principal</label>
              <input type="text" value={edContact} onChange={(e) => setEdContact(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone</label>
              <input type="text" value={edPhone} onChange={(e) => setEdPhone(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input type="email" value={edEmail} onChange={(e) => setEdEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pays *</label>
              <input type="text" required value={edCountry} onChange={(e) => setEdCountry(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Délai (jours)</label>
              <input type="number" min="0" value={edTerms} onChange={(e) => setEdTerms(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={edAddress} onChange={(e) => setEdAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">NIF / Tax ID</label>
              <input type="text" value={edTaxId} onChange={(e) => setEdTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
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

      <ModalShell open={invOpen} onClose={() => setInvOpen(false)} title="Enregistrer une facture fournisseur" subtitle="Incrémente le solde dû fournisseur et prépare l’imputation du règlement." maxWidth="max-w-md">
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          {invErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{invErr}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">N° Facture fournisseur *</label>
              <input type="text" required value={invNumber} onChange={(e) => setInvNumber(e.target.value.toUpperCase())} placeholder="FF-2026-089" className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Bon de commande lié</label>
              <select value={invPoId} onChange={(e) => setInvPoId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="">Aucun</option>
                {supplierPOs.map((p) => <option key={p.id} value={p.id}>{p.poNumber} ({p.totalAmount} {p.currency})</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Montant TTC *</label>
              <input type="number" step="0.01" min="0.01" required value={invAmount} onChange={(e) => setInvAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={invCurrency} onChange={setInvCurrency} className="w-full py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Date facture</label>
              <input type="date" required value={invDate} onChange={(e) => setInvDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Date d’échéance</label>
              <input type="date" required value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Observation</label>
            <input type="text" value={invNotes} onChange={(e) => setInvNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setInvOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingInv} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">{savingInv ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell open={payOpen} onClose={() => setPayOpen(false)} title="Régler un fournisseur" subtitle={`Solde dû actuel : ${supplier.currentBalance} ${supplier.currency}`} maxWidth="max-w-md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{payErr}</div>}
          {openInvoices.length > 0 && (
            <div>
              <label className="block text-xs font-medium mb-1">Imputer sur la facture (optionnel)</label>
              <select value={payInvId} onChange={(e) => setPayInvId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="">Règlement libre sur solde fournisseur</option>
                {openInvoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNumber} — reste {(Number(i.totalAmount) - Number(i.paidAmount)).toFixed(2)} {i.currency}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1">Montant payé *</label>
              <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Devise</label>
              <CurrencySelector value={payCurrency} onChange={setPayCurrency} className="w-full py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Méthode</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'MONCASH' | 'NATCASH')} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                <option value="BANK_TRANSFER">Virement bancaire</option>
                <option value="CASH">Espèces</option>
                <option value="CARD">Carte</option>
                <option value="MONCASH">MonCash</option>
                <option value="NATCASH">NatCash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Référence virement/chèque</label>
              <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Observation</label>
            <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setPayOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingPay} className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md">{savingPay ? 'Enregistrement…' : 'Confirmer paiement'}</button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={archiveConfirm}
        title={supplier.isActive ? 'Archiver le fournisseur' : 'Réactiver le fournisseur'}
        message={
          supplier.isActive
            ? `Archiver « ${supplier.name} » ? Impossible tant qu’un solde fournisseur reste dû.`
            : `Réactiver « ${supplier.name} » ?`
        }
        confirmLabel={supplier.isActive ? 'Archiver' : 'Réactiver'}
        danger={supplier.isActive}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setArchiveConfirm(false)}
      />
    </div>
  );
}

export function WarehouseDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, hasPermission, language } = useAppStore();
  const canManageWh = hasPermission('admin.branches');
  const canAdjust = hasPermission('inventory.adjust');

  const [tab, setTab] = useState<'STOCK' | 'MOVEMENTS'>('STOCK');
  const [editOpen, setEditOpen] = useState(false);
  const [edName, setEdName] = useState('');
  const [edType, setEdType] = useState<'RETAIL_FLOOR' | 'BACKROOM' | 'CENTRAL_DEPOT'>('RETAIL_FLOOR');
  const [edErr, setEdErr] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);

  const [stockModal, setStockModal] = useState<{
    mode: 'ADJUST' | 'RESERVE' | 'RELEASE';
    rowId: string;
    productName: string;
    onHand: number;
    reserved: number;
    available: number;
  } | null>(null);
  const [qtyInput, setQtyInput] = useState('1');
  const [reasonInput, setReasonInput] = useState('');
  const [stockErr, setStockErr] = useState<string | null>(null);
  const [savingStock, setSavingStock] = useState(false);

  const { data: warehouses = [], isLoading } = useQuery({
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
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ['stockMovements', activeOrganizationId],
    queryFn: () => apiClient.getStockMovements(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const warehouse = warehouses.find((w) => w.id === id);
  if (!warehouse) {
    return <ErrorState message="Entrepôt introuvable." onRetry={() => navigate('/warehouses')} />;
  }

  const branch = branches.find((b) => b.id === warehouse.branchId);
  const whBalances = balances
    .filter((b) => b.warehouseId === warehouse.id)
    .map((b) => {
      const p = products.find((x) => x.id === b.productId);
      return {
        ...b,
        productName: p?.name || b.productId,
        sku: p?.sku || '',
        costPrice: Number(p?.costPrice || 0),
        minStock: p?.minStock ?? 0,
      };
    });
  const whMovements = movements.filter((m) => m.warehouseId === warehouse.id);

  const totalOnHand = whBalances.reduce((s, b) => s + b.quantityOnHand, 0);
  const totalReserved = whBalances.reduce((s, b) => s + b.quantityReserved, 0);
  const valuation = whBalances.reduce((s, b) => s + b.quantityOnHand * b.costPrice, 0).toFixed(2);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdErr(null);
    setSavingEdit(true);
    try {
      await apiClient.updateWarehouse({
        organizationId: activeOrganizationId,
        warehouseId: warehouse.id,
        name: edName,
        type: edType,
      });
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      notifySuccess('Entrepôt mis à jour', edName);
      setEditOpen(false);
    } catch (err) {
      setEdErr((err as ApiError).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleArchiveToggle = async () => {
    try {
      const updated = await apiClient.updateWarehouse({
        organizationId: activeOrganizationId,
        warehouseId: warehouse.id,
        isActive: !warehouse.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Entrepôt réactivé' : 'Entrepôt archivé', updated.name);
      setArchiveConfirm(false);
    } catch (err) {
      notifyError('Action impossible', (err as ApiError).message);
      setArchiveConfirm(false);
    }
  };

  const handleStockOp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModal) return;
    setStockErr(null);
    setSavingStock(true);
    try {
      const qty = Number(qtyInput);
      if (stockModal.mode === 'ADJUST') {
        await apiClient.adjustStock({
          organizationId: activeOrganizationId,
          balanceId: stockModal.rowId,
          delta: qty,
          reason: reasonInput,
        });
        notifySuccess('Stock ajusté', `${stockModal.productName} (${qty > 0 ? `+${qty}` : qty})`);
      } else if (stockModal.mode === 'RESERVE') {
        await apiClient.reserveStock({
          organizationId: activeOrganizationId,
          balanceId: stockModal.rowId,
          quantity: qty,
          reason: reasonInput,
        });
        notifySuccess('Stock réservé', `${qty} u. de ${stockModal.productName}`);
      } else {
        await apiClient.releaseStock({
          organizationId: activeOrganizationId,
          balanceId: stockModal.rowId,
          quantity: qty,
          reason: reasonInput,
        });
        notifySuccess('Réservation libérée', `${qty} u. de ${stockModal.productName}`);
      }
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockMovements', activeOrganizationId] });
      setStockModal(null);
    } catch (err) {
      setStockErr((err as ApiError).message);
    } finally {
      setSavingStock(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/warehouses')}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl md:text-2xl font-display font-bold">{warehouse.name}</h1>
              <span className="font-mono text-xs text-slate-500">{warehouse.code} · {warehouse.type}</span>
              <StatusText tone={warehouse.isActive ? 'success' : 'neutral'} label={warehouse.isActive ? 'Actif' : 'Archivé'} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Succursale : {branch ? `${branch.name} (${branch.city})` : warehouse.branchId}
            </p>
          </div>
        </div>
        {canManageWh && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEdName(warehouse.name);
                setEdType(warehouse.type);
                setEdErr(null);
                setEditOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
            >
              <Edit3 className="w-3.5 h-3.5" /> Modifier
            </button>
            <button
              type="button"
              onClick={() => setArchiveConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50"
            >
              {warehouse.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              {warehouse.isActive ? 'Archiver' : 'Réactiver'}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Références stockées" value={whBalances.length} />
        <KpiCard label="Unités physiques" value={totalOnHand} />
        <KpiCard label="Unités réservées" value={totalReserved} tone={totalReserved > 0 ? 'warning' : 'default'} />
        <KpiCard label="Valorisation (coût)" value={<CurrencyDisplay amount={valuation} currency={reportingCurrency} />} />
      </div>

      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setTab('STOCK')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-md ${tab === 'STOCK' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
        >
          Soldes en stock ({whBalances.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('MOVEMENTS')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-md ${tab === 'MOVEMENTS' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
        >
          Mouvements de l’entrepôt ({whMovements.length})
        </button>
      </div>

      {tab === 'STOCK' ? (
        <DataTable
          data={whBalances}
          columns={[
            { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
            { key: 'productName', header: 'Produit', accessor: (r) => r.productName, render: (r) => <span className="font-semibold">{r.productName}</span> },
            { key: 'quantityOnHand', header: 'Physique', align: 'right', accessor: (r) => r.quantityOnHand },
            { key: 'quantityReserved', header: 'Réservé', align: 'right', accessor: (r) => r.quantityReserved },
            { key: 'quantityAvailable', header: 'Disponible', align: 'right', accessor: (r) => r.quantityAvailable },
            ...(canAdjust
              ? [
                  {
                    key: 'actions',
                    header: 'Opérations',
                    sortable: false,
                    align: 'right' as const,
                    accessor: (r: (typeof whBalances)[0]) => r.id,
                    render: (r: (typeof whBalances)[0]) => (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setStockModal({ mode: 'ADJUST', rowId: r.id, productName: r.productName, onHand: r.quantityOnHand, reserved: r.quantityReserved, available: r.quantityAvailable });
                            setQtyInput('1');
                            setReasonInput('');
                            setStockErr(null);
                          }}
                          className="px-2 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200"
                        >
                          Ajuster
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStockModal({ mode: 'RESERVE', rowId: r.id, productName: r.productName, onHand: r.quantityOnHand, reserved: r.quantityReserved, available: r.quantityAvailable });
                            setQtyInput('1');
                            setReasonInput('');
                            setStockErr(null);
                          }}
                          className="px-2 py-1 text-[11px] bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 rounded"
                        >
                          Réserver
                        </button>
                        {r.quantityReserved > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setStockModal({ mode: 'RELEASE', rowId: r.id, productName: r.productName, onHand: r.quantityOnHand, reserved: r.quantityReserved, available: r.quantityAvailable });
                              setQtyInput(String(r.quantityReserved));
                              setReasonInput('');
                              setStockErr(null);
                            }}
                            className="px-2 py-1 text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 rounded"
                          >
                            Libérer
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
          rowKey={(r) => r.id}
          exportFileName={`stock_${warehouse.code}`}
        />
      ) : (
        <DataTable
          data={whMovements}
          columns={[
            { key: 'createdAt', header: 'Date', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs">{formatDateTime(r.createdAt, language)}</span> },
            { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
            { key: 'productName', header: 'Produit', accessor: (r) => r.productName },
            { key: 'movementType', header: 'Type', accessor: (r) => r.movementType },
            { key: 'quantityDelta', header: 'Delta', align: 'right', accessor: (r) => r.quantityDelta },
            { key: 'balanceAfter', header: 'Solde', align: 'right', accessor: (r) => r.balanceAfter },
            { key: 'referenceCode', header: 'Référence', accessor: (r) => r.referenceCode },
            { key: 'reason', header: 'Motif', accessor: (r) => r.reason || '—' },
          ]}
          rowKey={(r) => r.id}
          exportFileName={`mouvements_${warehouse.code}`}
        />
      )}

      <ModalShell open={editOpen} onClose={() => setEditOpen(false)} title={`Modifier — ${warehouse.name}`} maxWidth="max-w-md">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          {edErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{edErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Nom de l’entrepôt *</label>
            <input type="text" required value={edName} onChange={(e) => setEdName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Type</label>
            <select value={edType} onChange={(e) => setEdType(e.target.value as 'RETAIL_FLOOR' | 'BACKROOM' | 'CENTRAL_DEPOT')} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
              <option value="RETAIL_FLOOR">Surface de vente (RETAIL_FLOOR)</option>
              <option value="BACKROOM">Réserve succursale (BACKROOM)</option>
              <option value="CENTRAL_DEPOT">Dépôt central (CENTRAL_DEPOT)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingEdit} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">{savingEdit ? 'Enregistrement…' : t('common.save')}</button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(stockModal)}
        onClose={() => setStockModal(null)}
        title={
          stockModal?.mode === 'ADJUST'
            ? `Ajuster stock — ${stockModal.productName}`
            : stockModal?.mode === 'RESERVE'
            ? `Réserver stock — ${stockModal?.productName}`
            : `Libérer réservation — ${stockModal?.productName}`
        }
        subtitle={stockModal ? `Physique: ${stockModal.onHand} · Réservé: ${stockModal.reserved} · Dispo: ${stockModal.available}` : ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStockOp} className="space-y-4">
          {stockErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{stockErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">
              {stockModal?.mode === 'ADJUST' ? 'Variation (+ / -)' : 'Quantité *'}
            </label>
            <input
              type="number"
              min={stockModal?.mode === 'ADJUST' ? undefined : 1}
              required
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Motif traçable *</label>
            <input type="text" required value={reasonInput} onChange={(e) => setReasonInput(e.target.value)} placeholder="Ex: Commande B2B en attente d’enlèvement" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setStockModal(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={savingStock} className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md">{savingStock ? 'Enregistrement…' : 'Confirmer'}</button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={archiveConfirm}
        title={warehouse.isActive ? 'Archiver l’entrepôt' : 'Réactiver l’entrepôt'}
        message={
          warehouse.isActive
            ? `Archiver « ${warehouse.name} » ? Impossible tant qu’il contient du stock physique.`
            : `Réactiver « ${warehouse.name} » ?`
        }
        confirmLabel={warehouse.isActive ? 'Archiver' : 'Réactiver'}
        danger={warehouse.isActive}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setArchiveConfirm(false)}
      />
    </div>
  );
}

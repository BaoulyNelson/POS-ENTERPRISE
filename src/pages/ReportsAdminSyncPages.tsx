import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  Bell,
  Building2,
  Check,
  CheckCheck,
  CheckCircle2,
  CloudOff,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  History,
  Mail,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sliders,
  Trash2,
  UserPlus,
  Warehouse as WarehouseIcon,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CreateOrganizationModal } from '@/src/components/ui/CreateOrganizationModal';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import { ImageUploadField } from '@/src/components/ui/ImageUploadField';
import {
  AuditTimeline,
  ConfirmDialog,
  CurrencyDisplay,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
  PermissionGuard,
  StatusText,
  SyncStatusLabel,
} from '@/src/components/ui/SharedWidgets';
import { ROLE_PERMISSION_MAP } from '@/src/data/demoSeed';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import type {
  ApiMode,
  AppNotification,
  AuditLog,
  Branch,
  Device,
  NotificationPreference,
  Organization,
  PermissionCode,
  RoleCode,
  RoleDefinition,
  SyncOutboxEvent,
  User,
} from '@/src/types/domain';
import {
  addMoney,
  compareMoney,
  divMoney,
  formatDateTime,
  formatNumber,
  mulMoney,
  subMoney,
} from '@/src/utils/money';
import { exportTablePdf } from '@/src/utils/tablePdf';

export function FinancialReportsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['accounts', activeOrganizationId],
    queryFn: () => apiClient.getAccounts(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const revenues = accounts.filter((a) => a.accountClass === 'REVENUE');
  const expenses = accounts.filter((a) => a.accountClass === 'EXPENSE');
  const currency = accounts[0]?.currency || 'HTG';
  const totalRevenue = revenues.reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const totalExpenses = expenses.reduce((acc, a) => addMoney(acc, a.balance), '0.00');
  const netIncome = subMoney(totalRevenue, totalExpenses);

  const handleExportFinancialPdf = () => {
    const rows: Array<Array<string | number>> = [
      ...revenues.map((a) => [a.code, a.name, 'Produit', `${a.balance} ${a.currency}`]),
      ['', 'Sous-total Produits', 'Sous-total', `${totalRevenue} ${currency}`],
      ...expenses.map((a) => [a.code, a.name, 'Charge', `${a.balance} ${a.currency}`]),
      ['', 'Sous-total Charges', 'Sous-total', `${totalExpenses} ${currency}`],
      ['', 'Résultat net d’exploitation', 'Résultat', `${netIncome} ${currency}`],
    ];
    exportTablePdf({
      title: 'Compte de résultat synthétique',
      fileName: 'rapport_financier',
      subtitle: `Devise ${currency}`,
      columns: [
        { header: 'Code' },
        { header: 'Compte' },
        { header: 'Classe' },
        { header: 'Solde', align: 'right' },
      ],
      rows,
    });
  };

  return (
    <PermissionGuard permission="reports.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.financialReports')}
          subtitle="Compte de résultat synthétique basé sur les soldes validés du grand-livre comptable."
          actions={
            <button
              type="button"
              onClick={handleExportFinancialPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileText className="w-3.5 h-3.5" />
              {t('common.exportPdf')}
            </button>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard
            label="Total Produits d’exploitation"
            value={<CurrencyDisplay amount={totalRevenue} currency={currency} />}
          />
          <KpiCard
            label="Total Coûts & Charges"
            value={<CurrencyDisplay amount={totalExpenses} currency={currency} />}
          />
          <KpiCard
            label="Résultat net d’exploitation"
            value={<CurrencyDisplay amount={netIncome} currency={currency} />}
            tone={compareMoney(netIncome, '0') >= 0 ? 'success' : 'danger'}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Produits d’exploitation (Chiffres comptables)
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {revenues.map((a) => (
                <div key={a.id} className="flex justify-between py-2">
                  <span>
                    <span className="font-mono text-slate-400 mr-1.5">{a.code}</span>
                    {a.name}
                  </span>
                  <CurrencyDisplay amount={a.balance} currency={a.currency} className="font-semibold" />
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between font-bold text-sm">
              <span>Sous-total Produits</span>
              <CurrencyDisplay amount={totalRevenue} currency={currency} />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Coûts & Charges
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((a) => (
                <div key={a.id} className="flex justify-between py-2">
                  <span>
                    <span className="font-mono text-slate-400 mr-1.5">{a.code}</span>
                    {a.name}
                  </span>
                  <CurrencyDisplay amount={a.balance} currency={a.currency} className="font-semibold" />
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between font-bold text-sm">
              <span>Sous-total Charges</span>
              <CurrencyDisplay amount={totalExpenses} currency={currency} />
            </div>
          </div>
        </div>
      </div>
    </PermissionGuard>
  );
}

export function SalesReportsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, language } = useAppStore();
  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const baseCurrency = sales[0]?.baseCurrency || 'HTG';
  const totalBase = sales.reduce((acc, s) => addMoney(acc, s.baseGrandTotal), '0.00');
  const totalTax = sales.reduce((acc, s) => addMoney(acc, s.totalTax), '0.00');
  const avgTicket = sales.length > 0 ? divMoney(totalBase, sales.length, 2) : '0.00';

  return (
    <PermissionGuard permission="reports.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.salesReports')}
          subtitle="Analyse consolidée des ventes par succursale, caissier et contre-valeur en devise de base."
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard
            label={`CA consolidé (${baseCurrency})`}
            value={<CurrencyDisplay amount={totalBase} currency={baseCurrency} />}
          />
          <KpiCard
            label="Panier moyen"
            value={<CurrencyDisplay amount={avgTicket} currency={baseCurrency} />}
            hint={`${formatNumber(sales.length, language)} transaction(s)`}
          />
          <KpiCard
            label="Taxes collectées (TCA)"
            value={<CurrencyDisplay amount={totalTax} currency={baseCurrency} />}
          />
        </div>
        <DataTable
          data={sales}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/sales/${r.id}`)}
          exportFileName="rapport_ventes"
          columns={[
            { key: 'receiptNumber', header: 'Facture', accessor: (r) => r.receiptNumber, render: (r) => <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{r.receiptNumber}</span> },
            { key: 'branchName', header: 'Succursale', accessor: (r) => r.branchName },
            { key: 'cashierName', header: 'Caissier', accessor: (r) => r.cashierName },
            { key: 'grandTotal', header: 'Montant TTC', align: 'right', accessor: (r) => Number(r.grandTotal), render: (r) => <CurrencyDisplay amount={r.grandTotal} currency={r.currency} /> },
            { key: 'baseGrandTotal', header: 'Base', align: 'right', accessor: (r) => Number(r.baseGrandTotal), render: (r) => <CurrencyDisplay amount={r.baseGrandTotal} currency={r.baseCurrency} className="font-semibold" /> },
          ]}
        />
      </div>
    </PermissionGuard>
  );
}

export function InventoryReportsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId, language } = useAppStore();
  const { data: balances = [], isLoading } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const rows = balances.map((b) => {
    const p = products.find((x) => x.id === b.productId);
    const val = p ? mulMoney(p.costPrice, b.quantityOnHand) : '0.00';
    return {
      id: b.id,
      sku: p?.sku || '-',
      name: p?.name || '-',
      warehouse: b.warehouseName,
      qty: b.quantityOnHand,
      val,
      currency: p?.currency || 'HTG',
    };
  });

  const baseCurrency = rows[0]?.currency || 'HTG';
  const totalUnits = rows.reduce((acc, r) => acc + r.qty, 0);
  const totalValue = rows.reduce((acc, r) => addMoney(acc, r.val), '0.00');

  return (
    <PermissionGuard permission="reports.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.inventoryReports')}
          subtitle="Valorisation comptable du stock disponible au coût unitaire moyen par entrepôt."
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Unités en inventaire" value={formatNumber(totalUnits, language)} />
          <KpiCard
            label={`Valorisation coût totale (${baseCurrency})`}
            value={<CurrencyDisplay amount={totalValue} currency={baseCurrency} />}
          />
          <KpiCard label="Lignes de stock valorisées" value={formatNumber(rows.length, language)} />
        </div>
        <DataTable
          data={rows}
          rowKey={(r) => r.id}
          exportFileName="valorisation_stocks"
          columns={[
            { key: 'sku', header: 'SKU', accessor: (r) => r.sku, render: (r) => <span className="font-mono font-semibold">{r.sku}</span> },
            { key: 'name', header: 'Produit', accessor: (r) => r.name },
            { key: 'warehouse', header: 'Entrepôt', accessor: (r) => r.warehouse },
            { key: 'qty', header: 'Qté', align: 'right', accessor: (r) => r.qty, render: (r) => <span className="font-mono tabular-nums">{formatNumber(r.qty, language)}</span> },
            { key: 'val', header: 'Valorisation coût', align: 'right', accessor: (r) => Number(r.val), render: (r) => <CurrencyDisplay amount={r.val} currency={r.currency} className="font-semibold" /> },
          ]}
        />
      </div>
    </PermissionGuard>
  );
}

const ROLE_OPTION_LABELS: Array<{ code: RoleCode; label: string }> = [
  { code: 'COMPANY_ADMIN', label: 'Administrateur Société' },
  { code: 'BRANCH_MANAGER', label: 'Directeur de Succursale' },
  { code: 'SALES_MANAGER', label: 'Responsable Ventes' },
  { code: 'CASHIER', label: 'Caissier POS' },
  { code: 'INVENTORY_MANAGER', label: 'Gestionnaire Stock' },
  { code: 'PURCHASING_MANAGER', label: 'Responsable Achats' },
  { code: 'ACCOUNTANT', label: 'Comptable' },
  { code: 'AUDITOR', label: 'Auditeur' },
  { code: 'SUPER_ADMIN', label: 'Super Administrateur' },
];

const PERMISSION_GROUPS: Array<{
  group: string;
  items: Array<{ code: PermissionCode; label: string }>;
}> = [
  {
    group: 'POS & Ventes',
    items: [
      { code: 'dashboard.view', label: 'Tableau de bord' },
      { code: 'pos.operate', label: 'Encaisser en caisse POS' },
      { code: 'pos.discount', label: 'Appliquer des remises' },
      { code: 'pos.price_override', label: 'Modifier prix en caisse' },
      { code: 'sales.view', label: 'Consulter les ventes' },
      { code: 'sales.refund', label: 'Rembourser / Annuler ventes' },
      { code: 'sales.export', label: 'Exporter les ventes' },
    ],
  },
  {
    group: 'Catalogue & Tarifs',
    items: [
      { code: 'catalog.view', label: 'Consulter catalogue' },
      { code: 'catalog.manage', label: 'Créer / Modifier produits & catégories' },
      { code: 'pricing.manage', label: 'Gérer tarifs & promotions' },
    ],
  },
  {
    group: 'Stocks & Achats',
    items: [
      { code: 'inventory.view', label: 'Consulter stocks & entrepôts' },
      { code: 'inventory.adjust', label: 'Ajuster & inventorier' },
      { code: 'inventory.transfer', label: 'Transférer entre entrepôts' },
      { code: 'purchasing.view', label: 'Consulter achats & fournisseurs' },
      { code: 'purchasing.manage', label: 'Créer / Recevoir commandes' },
      { code: 'purchasing.approve', label: 'Approuver / Rejeter bons de commande' },
    ],
  },
  {
    group: 'Clients & Trésorerie',
    items: [
      { code: 'customers.view', label: 'Consulter clients' },
      { code: 'customers.credit', label: 'Gérer crédit & règlements clients' },
      { code: 'cash.view', label: 'Consulter caisses & mouvements' },
      { code: 'cash.open_close', label: 'Ouvrir / Clôturer caisses & dépenses' },
    ],
  },
  {
    group: 'Comptabilité & Rapports',
    items: [
      { code: 'accounting.view', label: 'Consulter grand-livre & balance' },
      { code: 'accounting.post', label: 'Valider / Contrepasser écritures & taux' },
      { code: 'reports.view', label: 'Consulter états financiers & rapports' },
      { code: 'reports.export', label: 'Exporter rapports comptables' },
    ],
  },
  {
    group: 'Administration & Système',
    items: [
      { code: 'admin.users', label: 'Gérer utilisateurs & rôles RBAC' },
      { code: 'admin.branches', label: 'Gérer succursales & terminaux' },
      { code: 'admin.audit', label: 'Consulter journaux d’audit' },
      { code: 'sync.manage', label: 'Synchroniser Outbox & résoudre conflits' },
      { code: 'settings.manage', label: 'Configurer sociétés & API' },
    ],
  },
];

export function EmployeesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, currentUser, language } = useAppStore();

  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'INACTIVE' | 'ALL'>('ACTIVE');
  const [modalOpen, setModalOpen] = useState(false);
  const [invitationMode, setInvitationMode] = useState<'INVITE' | 'PASSWORD'>('INVITE');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleCode, setRoleCode] = useState<string>('CASHIER');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [defaultBranchId, setDefaultBranchId] = useState('');
  const [password, setPassword] = useState('');
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{
    fullName: string;
    email: string;
    roleName: string;
    inviteToken?: string;
    invitationStatus?: 'INVITED' | 'ACTIVE';
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRoleCode, setEditRoleCode] = useState('CASHIER');
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editDefaultBranchId, setEditDefaultBranchId] = useState('');
  const [editMfaEnabled, setEditMfaEnabled] = useState(false);
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [activityUser, setActivityUser] = useState<User | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['users', activeOrganizationId],
    queryFn: () => apiClient.getUsers(activeOrganizationId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  const { data: roleDefinitions = [] } = useQuery({
    queryKey: ['roleDefinitions', activeOrganizationId],
    queryFn: () => apiClient.getRoleDefinitions(activeOrganizationId),
  });
  const { data: auditLogs = [] } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const availableRoles: Array<{ code: string; label: string; permCount: number }> =
    roleDefinitions.length > 0
      ? roleDefinitions
          .filter((r) => r.code !== 'SUPER_ADMIN' || currentUser.roleCode === 'SUPER_ADMIN')
          .map((r) => ({
            code: r.code,
            label: r.isSystem ? r.name : `${r.name} (Personnalisé)`,
            permCount: r.permissions.length,
          }))
      : ROLE_OPTION_LABELS.filter(
          (r) => r.code !== 'SUPER_ADMIN' || currentUser.roleCode === 'SUPER_ADMIN'
        ).map((r) => ({
          code: r.code,
          label: r.label,
          permCount: ROLE_PERMISSION_MAP[r.code].length,
        }));

  const visibleUsers = data.filter((u) =>
    statusFilter === 'ACTIVE' ? u.isActive : statusFilter === 'INACTIVE' ? !u.isActive : true
  );

  const openModal = () => {
    const initialBranch =
      branches.find((b) => b.id === activeBranchId)?.id || branches[0]?.id || '';
    setInvitationMode('INVITE');
    setFullName('');
    setEmail('');
    setRoleCode('CASHIER');
    setSelectedBranchIds(initialBranch ? [initialBranch] : []);
    setDefaultBranchId(initialBranch);
    setPassword('');
    setMfaEnabled(false);
    setAvatarUrl('');
    setErr(null);
    setCreatedInvite(null);
    setCopiedInvite(false);
    setModalOpen(true);
  };

  const openEditModal = (u: User) => {
    setEditingUser(u);
    setEditFullName(u.fullName);
    setEditEmail(u.email);
    setEditRoleCode(u.roleCode);
    setEditBranchIds([...u.branchIds]);
    setEditDefaultBranchId(u.defaultBranchId || u.branchIds[0] || '');
    setEditMfaEnabled(u.mfaEnabled);
    setEditAvatarUrl(u.avatarUrl || '');
    setEditErr(null);
  };

  const toggleBranchSelection = (branchId: string) => {
    setSelectedBranchIds((prev) => {
      const exists = prev.includes(branchId);
      const next = exists ? prev.filter((id) => id !== branchId) : [...prev, branchId];
      if (next.length > 0 && !next.includes(defaultBranchId)) {
        setDefaultBranchId(next[0]);
      } else if (next.length === 0) {
        setDefaultBranchId('');
      }
      return next;
    });
  };

  const toggleEditBranchSelection = (branchId: string) => {
    setEditBranchIds((prev) => {
      const exists = prev.includes(branchId);
      const next = exists ? prev.filter((id) => id !== branchId) : [...prev, branchId];
      if (next.length > 0 && !next.includes(editDefaultBranchId)) {
        setEditDefaultBranchId(next[0]);
      } else if (next.length === 0) {
        setEditDefaultBranchId('');
      }
      return next;
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const result = await apiClient.createUser({
        organizationId: activeOrganizationId,
        fullName,
        email,
        roleCode,
        branchIds: selectedBranchIds,
        defaultBranchId: defaultBranchId || selectedBranchIds[0],
        mfaEnabled,
        avatarUrl: avatarUrl || undefined,
        invitationMode,
        password: invitationMode === 'PASSWORD' ? password : undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(
        result.invitationStatus === 'INVITED' ? 'Invitation générée' : 'Collaborateur créé',
        `${result.fullName} (${result.roleName})`
      );
      if (result.invitationStatus === 'INVITED' && result.inviteToken) {
        setCreatedInvite({
          fullName: result.fullName,
          email: result.email,
          roleName: result.roleName,
          inviteToken: result.inviteToken,
          invitationStatus: result.invitationStatus,
        });
      } else {
        setModalOpen(false);
      }
    } catch (error) {
      const msg = (error as ApiError).message || 'Erreur lors de la création de l’utilisateur.';
      setErr(msg);
      notifyError('Création impossible', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditErr(null);
    setEditSaving(true);
    try {
      const updated = await apiClient.updateUser({
        organizationId: activeOrganizationId,
        userId: editingUser.id,
        fullName: editFullName,
        email: editEmail,
        roleCode: editRoleCode,
        branchIds: editBranchIds,
        defaultBranchId: editDefaultBranchId || editBranchIds[0],
        mfaEnabled: editMfaEnabled,
        avatarUrl: editAvatarUrl,
      });
      if (updated.id === currentUser.id) {
        useAppStore.getState().updateCurrentUser(updated);
      }
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Profil mis à jour', `${updated.fullName} · ${updated.roleName}`);
      setEditingUser(null);
    } catch (error) {
      const msg = (error as ApiError).message || 'Erreur lors de la mise à jour.';
      setEditErr(msg);
      notifyError('Modification refusée', msg);
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleStatus = async (target: User) => {
    setTogglingUserId(target.id);
    setErr(null);
    try {
      const updated = await apiClient.toggleUserStatus({
        organizationId: activeOrganizationId,
        userId: target.id,
        isActive: !target.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(
        updated.isActive ? 'Compte réactivé' : 'Compte désactivé',
        `${updated.fullName}`
      );
    } catch (error) {
      const msg = (error as ApiError).message;
      setErr(msg);
      notifyError('Action impossible', msg);
    } finally {
      setTogglingUserId(null);
    }
  };

  const inviteUrl = createdInvite?.inviteToken
    ? `${window.location.origin}/login?invite=${encodeURIComponent(createdInvite.inviteToken)}`
    : '';

  const mfaCount = data.filter((u) => u.mfaEnabled).length;
  const activeCount = data.filter((u) => u.isActive).length;
  const userLogs = activityUser
    ? auditLogs.filter(
        (l) => l.userId === activityUser.id || l.userName === activityUser.fullName || l.entityId === activityUser.email
      )
    : [];

  const cols: DataTableColumn<User>[] = [
    {
      key: 'fullName',
      header: 'Employé',
      accessor: (r) => r.fullName,
      render: (r) => (
        <div className="flex items-center gap-2.5">
          {r.avatarUrl ? (
            <img
              src={r.avatarUrl}
              alt={r.fullName}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold flex items-center justify-center shrink-0">
              {r.fullName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <span className="font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</span>
        </div>
      ),
    },
    { key: 'email', header: 'E-mail', accessor: (r) => r.email, render: (r) => <span className="font-mono text-xs">{r.email}</span> },
    { key: 'roleName', header: 'Rôle', accessor: (r) => r.roleName },
    {
      key: 'branchIds',
      header: 'Succursales',
      accessor: (r) => r.branchIds.length,
      render: (r) => (
        <span className="font-mono text-xs text-slate-500">
          {r.branchIds.length} affectation{r.branchIds.length > 1 ? 's' : ''}
        </span>
      ),
    },
    {
      key: 'mfaEnabled',
      header: 'MFA',
      accessor: (r) => (r.mfaEnabled ? 'Activé' : 'Désactivé'),
      render: (r) => (
        <StatusText
          tone={r.mfaEnabled ? 'success' : 'warning'}
          icon={r.mfaEnabled ? <ShieldCheck className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
          label={r.mfaEnabled ? 'Activé' : 'Désactivé'}
        />
      ),
    },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'Actif' : 'Inactif'),
      render: (r) => (
        <StatusText
          tone={r.isActive ? 'success' : 'neutral'}
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          label={r.isActive ? 'Actif' : 'Inactif'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      accessor: (r) => r.id,
      render: (r) => {
        const isSelf = r.id === currentUser.id;
        return (
          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => openEditModal(r)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Pencil className="w-3 h-3" />
              Modifier
            </button>
            <button
              type="button"
              onClick={() => setActivityUser(r)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <History className="w-3 h-3" />
              Activité
            </button>
            <button
              type="button"
              disabled={isSelf || togglingUserId === r.id}
              onClick={() => handleToggleStatus(r)}
              title={isSelf ? 'Compte connecté actuellement' : undefined}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {r.isActive ? 'Désactiver' : 'Réactiver'}
            </button>
          </div>
        );
      },
    },
  ];
  return (
    <PermissionGuard permission="admin.users">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.employees')}
          subtitle="Gestion des opérateurs, rôles personnalisés, affectations multi-succursales et état MFA."
          actions={
            <button
              type="button"
              onClick={openModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Ajouter / Inviter
            </button>
          }
        />
        {err && !modalOpen && (
          <div className="p-3 text-xs bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-md">
            {err}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Collaborateurs actifs" value={`${activeCount} / ${data.length}`} />
          <KpiCard label="Comptes protégés MFA" value={`${mfaCount} / ${data.length}`} tone={mfaCount === data.length ? 'success' : 'warning'} />
          <KpiCard label="Rôles assignés" value={new Set(data.map((u) => u.roleCode)).size} />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
          {([
            { id: 'ACTIVE', label: `Actifs (${activeCount})` },
            { id: 'INACTIVE', label: `Inactifs (${data.length - activeCount})` },
            { id: 'ALL', label: `Tous (${data.length})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <DataTable data={visibleUsers} columns={cols} rowKey={(r) => r.id} exportFileName="employes" />

        <ModalShell
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={createdInvite ? 'Invitation prête à transmettre' : 'Ajouter ou inviter un utilisateur'}
          subtitle={
            createdInvite
              ? 'Le compte a été provisionné dans le tenant actif.'
              : 'Attribuez un rôle RBAC et les succursales autorisées dans la société active.'
          }
          maxWidth="max-w-lg"
        >
          {createdInvite ? (
            <div className="space-y-4">
              <div className="p-4 rounded-md bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  <Mail className="w-4 h-4" />
                  {createdInvite.fullName} ({createdInvite.roleName})
                </div>
                <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  {createdInvite.email}
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Lien d’activation à usage unique
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteUrl}
                    className="flex-1 px-3 py-2 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteUrl);
                      setCopiedInvite(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white shrink-0"
                  >
                    {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedInvite ? 'Copié' : 'Copier'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Sans serveur SMTP configuré, transmettez ce lien au collaborateur pour qu’il définisse son mot de passe. En mode Démo, le compte est immédiatement testable depuis l’écran de connexion.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={openModal}
                  className="px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Inviter un autre
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
                >
                  Fermer
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreateUser} className="space-y-4">
              {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-950 rounded-md border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setInvitationMode('INVITE')}
                  className={`py-1.5 px-2 text-xs font-semibold rounded transition-colors ${
                    invitationMode === 'INVITE'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Inviter par lien
                </button>
                <button
                  type="button"
                  onClick={() => setInvitationMode('PASSWORD')}
                  className={`py-1.5 px-2 text-xs font-semibold rounded transition-colors ${
                    invitationMode === 'PASSWORD'
                      ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Créer avec mot de passe
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Nom complet *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex: Marie-Ange Désir"
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Adresse e-mail *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nom@entreprise.ht"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Rôle RBAC *</label>
                <select
                  value={roleCode}
                  onChange={(e) => setRoleCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  {availableRoles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label} ({r.permCount} permissions)
                    </option>
                  ))}
                </select>
              </div>

              {invitationMode === 'PASSWORD' && (
                <div>
                  <label className="block text-xs font-medium mb-1">Mot de passe initial (min. 8 caractères) *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                  />
                </div>
              )}

              {branches.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-medium">Succursales autorisées</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto p-2.5 border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50/50 dark:bg-slate-950">
                    {branches.map((b) => (
                      <label key={b.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedBranchIds.includes(b.id)}
                          onChange={() => toggleBranchSelection(b.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <span className="truncate">{b.name}</span>
                      </label>
                    ))}
                  </div>
                  {selectedBranchIds.length > 1 && (
                    <div>
                      <label className="block text-xs font-medium mb-1">Succursale par défaut</label>
                      <select
                        value={defaultBranchId}
                        onChange={(e) => setDefaultBranchId(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                      >
                        {branches
                          .filter((b) => selectedBranchIds.includes(b.id))
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={mfaEnabled}
                  onChange={(e) => setMfaEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Exiger l’authentification multi-facteurs (MFA)
              </label>

              <ImageUploadField
                label="Photo de profil (optionnel)"
                value={avatarUrl}
                onChange={setAvatarUrl}
                shape="circle"
                fallbackText={fullName}
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-50"
                >
                  {saving
                    ? 'Traitement...'
                    : invitationMode === 'INVITE'
                      ? 'Générer l’invitation'
                      : 'Créer le compte'}
                </button>
              </div>
            </form>
          )}
        </ModalShell>

        <ModalShell
          open={Boolean(editingUser)}
          onClose={() => setEditingUser(null)}
          title={editingUser ? `Modifier : ${editingUser.fullName}` : 'Modifier utilisateur'}
          subtitle="Mettez à jour le rôle RBAC, les succursales affectées et les paramètres de sécurité."
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleUpdateUser} className="space-y-4">
            {editErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{editErr}</div>}
            <ImageUploadField
              label="Photo de profil"
              value={editAvatarUrl}
              onChange={setEditAvatarUrl}
              shape="circle"
              fallbackText={editFullName}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nom complet *</label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Adresse e-mail *</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Rôle RBAC *</label>
              <select
                value={editRoleCode}
                onChange={(e) => setEditRoleCode(e.target.value)}
                disabled={editingUser?.roleCode === 'SUPER_ADMIN' && currentUser.roleCode !== 'SUPER_ADMIN'}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                {availableRoles.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label} ({r.permCount} permissions)
                  </option>
                ))}
              </select>
            </div>
            {branches.length > 0 && (
              <div className="space-y-2">
                <label className="block text-xs font-medium">Succursales autorisées *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto p-2.5 border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50/50 dark:bg-slate-950">
                  {branches.map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editBranchIds.includes(b.id)}
                        onChange={() => toggleEditBranchSelection(b.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <span className="truncate">{b.name}</span>
                    </label>
                  ))}
                </div>
                {editBranchIds.length > 1 && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Succursale par défaut</label>
                    <select
                      value={editDefaultBranchId}
                      onChange={(e) => setEditDefaultBranchId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                    >
                      {branches
                        .filter((b) => editBranchIds.includes(b.id))
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={editMfaEnabled}
                onChange={(e) => setEditMfaEnabled(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              Authentification multi-facteurs (MFA) exigée
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-50"
              >
                {editSaving ? 'Enregistrement…' : t('common.save')}
              </button>
            </div>
          </form>
        </ModalShell>

        <ModalShell
          open={Boolean(activityUser)}
          onClose={() => setActivityUser(null)}
          title={activityUser ? `Activité récente — ${activityUser.fullName}` : 'Activité'}
          subtitle={activityUser ? `${activityUser.email} · ${activityUser.roleName}` : undefined}
          maxWidth="max-w-2xl"
        >
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            <AuditTimeline logs={userLogs} />
          </div>
        </ModalShell>
      </div>
    </PermissionGuard>
  );
}

export function RolesPermissionsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, currentUser } = useAppStore();

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDefinition | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<PermissionCode[]>(['dashboard.view']);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingRole, setDeletingRole] = useState<RoleDefinition | null>(null);

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ['roleDefinitions', activeOrganizationId],
    queryFn: () => apiClient.getRoleDefinitions(activeOrganizationId),
  });
  const { data: users = [] } = useQuery({
    queryKey: ['users', activeOrganizationId],
    queryFn: () => apiClient.getUsers(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const openCreateRole = (template?: RoleDefinition) => {
    setEditingRole(null);
    setCode(template ? `${template.code}_CUSTOM` : '');
    setName(template ? `${template.name} (Copie)` : '');
    setDescription(template?.description || '');
    setSelectedPerms(template ? [...template.permissions] : ['dashboard.view', 'catalog.view']);
    setErr(null);
    setRoleModalOpen(true);
  };

  const openEditRole = (role: RoleDefinition) => {
    setEditingRole(role);
    setCode(role.code);
    setName(role.name);
    setDescription(role.description || '');
    setSelectedPerms([...role.permissions]);
    setErr(null);
    setRoleModalOpen(true);
  };

  const togglePerm = (perm: PermissionCode) => {
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const toggleGroup = (items: PermissionCode[]) => {
    const allSelected = items.every((p) => selectedPerms.includes(p));
    if (allSelected) {
      setSelectedPerms((prev) => prev.filter((p) => !items.includes(p)));
    } else {
      setSelectedPerms((prev) => Array.from(new Set([...prev, ...items])));
    }
  };

  const handleSubmitRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editingRole) {
        const updated = await apiClient.updateRoleDefinition({
          organizationId: activeOrganizationId,
          roleId: editingRole.id,
          name,
          description,
          permissions: selectedPerms,
        });
        notifySuccess('Rôle mis à jour', `${updated.name} (${updated.permissions.length} permissions)`);
      } else {
        const created = await apiClient.createRoleDefinition({
          organizationId: activeOrganizationId,
          code,
          name,
          description,
          permissions: selectedPerms,
        });
        notifySuccess('Rôle personnalisé créé', `${created.name} (${created.code})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['roleDefinitions', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      setRoleModalOpen(false);
    } catch (error) {
      const msg = (error as ApiError).message || 'Erreur lors de l’enregistrement du rôle.';
      setErr(msg);
      notifyError('Opération refusée', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRole) return;
    try {
      await apiClient.deleteRoleDefinition({
        organizationId: activeOrganizationId,
        roleId: deletingRole.id,
      });
      await queryClient.invalidateQueries({ queryKey: ['roleDefinitions', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Rôle supprimé', deletingRole.name);
      setDeletingRole(null);
    } catch (error) {
      notifyError('Suppression impossible', (error as ApiError).message);
      setDeletingRole(null);
    }
  };

  const customCount = roles.filter((r) => !r.isSystem).length;

  return (
    <PermissionGuard permission="admin.users">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.roles')}
          subtitle="Matrice RBAC granulaire et création de rôles personnalisés par société."
          actions={
            <button
              type="button"
              onClick={() => openCreateRole()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouveau rôle personnalisé
            </button>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Rôles actifs" value={roles.length} />
          <KpiCard label="Rôles personnalisés" value={customCount} tone={customCount > 0 ? 'success' : 'default'} />
          <KpiCard label="Permissions système" value={29} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((role) => {
            const assignedCount = users.filter((u) => u.roleCode === role.code).length;
            const canEdit = role.code !== 'SUPER_ADMIN' || currentUser.roleCode === 'SUPER_ADMIN';
            return (
              <div
                key={role.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
                        <ShieldCheck className={`w-4 h-4 ${role.isSystem ? 'text-blue-600' : 'text-emerald-600'}`} />
                        {role.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {role.code} · {role.isSystem ? 'Système' : 'Personnalisé'} · {assignedCount} util.
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-500 shrink-0">
                      {role.permissions.length} perm.
                    </span>
                  </div>
                  {role.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{role.description}</p>
                  )}
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-4">
                    {role.permissions.join(' · ')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => openEditRole(role)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Pencil className="w-3 h-3" />
                    Modifier
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateRole(role)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Copy className="w-3 h-3" />
                    Cloner
                  </button>
                  {!role.isSystem && (
                    <button
                      type="button"
                      onClick={() => setDeletingRole(role)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/30 ml-auto"
                    >
                      <Trash2 className="w-3 h-3" />
                      Supprimer
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <ModalShell
          open={roleModalOpen}
          onClose={() => setRoleModalOpen(false)}
          title={editingRole ? `Modifier le rôle — ${editingRole.code}` : 'Nouveau rôle personnalisé'}
          subtitle="Sélectionnez les permissions accordées. Les modifications s’appliquent immédiatement aux utilisateurs affectés."
          maxWidth="max-w-3xl"
        >
          <form onSubmit={handleSubmitRole} className="space-y-4">
            {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Code rôle *</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingRole)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, '_'))}
                  placeholder="SUPERVISOR_CAISSE"
                  className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Libellé du rôle *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Superviseur Caisse & Remises"
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {!editingRole && (
              <div>
                <label className="block text-xs font-medium mb-1">Pré-remplir depuis un modèle (optionnel)</label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = roles.find((r) => r.code === e.target.value);
                    if (tpl) setSelectedPerms([...tpl.permissions]);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  <option value="">— Sélectionner un modèle —</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name} ({r.permissions.length} permissions)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Portée opérationnelle du rôle"
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>

            <div className="space-y-3 max-h-[45vh] overflow-y-auto pr-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>Matrice des permissions ({selectedPerms.length} sélectionnée{selectedPerms.length > 1 ? 's' : ''})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {PERMISSION_GROUPS.map((grp) => {
                  const codes = grp.items.map((i) => i.code);
                  const allOn = codes.every((c) => selectedPerms.includes(c));
                  return (
                    <div
                      key={grp.group}
                      className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 space-y-2"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-1.5">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{grp.group}</span>
                        <button
                          type="button"
                          onClick={() => toggleGroup(codes)}
                          className="text-[11px] font-medium text-blue-600 hover:underline"
                        >
                          {allOn ? 'Tout décocher' : 'Tout cocher'}
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {grp.items.map((item) => (
                          <label key={item.code} className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedPerms.includes(item.code)}
                              onChange={() => togglePerm(item.code)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                            <span className="font-mono text-[10px] text-slate-400 ml-auto">{item.code}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60"
              >
                {saving ? 'Enregistrement…' : t('common.save')}
              </button>
            </div>
          </form>
        </ModalShell>

        <ConfirmDialog
          open={Boolean(deletingRole)}
          danger
          title="Supprimer le rôle personnalisé"
          message={
            deletingRole
              ? `Confirmez-vous la suppression définitive du rôle « ${deletingRole.name} » (${deletingRole.code}) ? Les utilisateurs doivent d’abord être réaffectés.`
              : ''
          }
          confirmLabel="Supprimer"
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeletingRole(null)}
        />
      </div>
    </PermissionGuard>
  );
}

export function BranchesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [managerName, setManagerName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editManagerName, setEditManagerName] = useState('');
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [archivingBranch, setArchivingBranch] = useState<Branch | null>(null);
  const [detailBranch, setDetailBranch] = useState<Branch | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });
  const { data: registers = [] } = useQuery({
    queryKey: ['registers', activeOrganizationId],
    queryFn: () => apiClient.getRegisters(activeOrganizationId),
  });
  const { data: devices = [] } = useQuery({
    queryKey: ['devices', activeOrganizationId],
    queryFn: () => apiClient.getDevices(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const visibleBranches = showArchived ? data : data.filter((b) => b.isActive);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const created = await apiClient.createBranch({
        organizationId: activeOrganizationId,
        code,
        name,
        city,
        address,
        phone,
        managerName,
      });
      await queryClient.invalidateQueries({ queryKey: ['branches', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['registers', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Succursale créée', `${created.name} (${created.code})`);
      setCode('');
      setName('');
      setCity('');
      setAddress('');
      setPhone('');
      setManagerName('');
      setModalOpen(false);
    } catch (error) {
      const msg = (error as ApiError).message;
      setErr(msg);
      notifyError('Création refusée', msg);
    } finally {
      setSaving(false);
    }
  };

  const openEditBranch = (b: Branch) => {
    setEditingBranch(b);
    setEditName(b.name);
    setEditCity(b.city);
    setEditAddress(b.address || '');
    setEditPhone(b.phone || '');
    setEditManagerName(b.managerName || '');
    setEditErr(null);
  };

  const handleUpdateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    setEditErr(null);
    setEditSaving(true);
    try {
      const updated = await apiClient.updateBranch({
        organizationId: activeOrganizationId,
        branchId: editingBranch.id,
        name: editName,
        city: editCity,
        address: editAddress,
        phone: editPhone,
        managerName: editManagerName,
      });
      await queryClient.invalidateQueries({ queryKey: ['branches', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Succursale mise à jour', updated.name);
      setEditingBranch(null);
    } catch (error) {
      const msg = (error as ApiError).message;
      setEditErr(msg);
      notifyError('Modification refusée', msg);
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleArchive = async (b: Branch, nextActive: boolean) => {
    try {
      const updated = await apiClient.updateBranch({
        organizationId: activeOrganizationId,
        branchId: b.id,
        isActive: nextActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['branches', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(
        nextActive ? 'Succursale réactivée' : 'Succursale archivée',
        updated.name
      );
      setArchivingBranch(null);
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
      setArchivingBranch(null);
    }
  };

  const cols: DataTableColumn<Branch>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Succursale', accessor: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'city', header: 'Ville', accessor: (r) => r.city },
    { key: 'managerName', header: 'Responsable', accessor: (r) => r.managerName },
    { key: 'phone', header: 'Téléphone', accessor: (r) => r.phone, render: (r) => <span className="font-mono text-xs">{r.phone || '-'}</span> },
    {
      key: 'isMain',
      header: 'Statut',
      accessor: (r) => `${r.isMain ? 'Siège' : 'Succursale'} ${r.isActive ? 'Actif' : 'Archivée'}`,
      render: (r) => (
        <StatusText
          tone={!r.isActive ? 'neutral' : r.isMain ? 'info' : 'success'}
          icon={!r.isActive ? <Archive className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          label={!r.isActive ? 'Archivée' : r.isMain ? 'Siège principal' : 'Active'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => openEditBranch(r)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Pencil className="w-3 h-3" />
            Modifier
          </button>
          {r.isActive ? (
            <button
              type="button"
              disabled={r.isMain}
              title={r.isMain ? 'La succursale principale ne peut pas être archivée' : undefined}
              onClick={() => setArchivingBranch(r)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Archive className="w-3 h-3" />
              Archiver
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleToggleArchive(r, true)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
            >
              <RotateCcw className="w-3 h-3" />
              Réactiver
            </button>
          )}
        </div>
      ),
    },
  ];

  const detailWarehouses = detailBranch ? warehouses.filter((w) => w.branchId === detailBranch.id) : [];
  const detailRegisters = detailBranch ? registers.filter((r) => r.branchId === detailBranch.id) : [];
  const detailDevices = detailBranch ? devices.filter((d) => d.branchId === detailBranch.id) : [];

  return (
    <PermissionGuard permission="admin.branches">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.branches')}
          subtitle="Points de vente, entrepôts rattachés et caisses POS isolés au sein de la société active."
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Afficher archivées
              </label>
              <button
                type="button"
                onClick={() => {
                  setErr(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Nouvelle succursale
              </button>
            </div>
          }
        />

        <DataTable
          data={visibleBranches}
          columns={cols}
          rowKey={(r) => r.id}
          onRowClick={(r) => setDetailBranch(r)}
          exportFileName="succursales"
        />

        <ModalShell
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title="Ajouter une succursale"
          subtitle="Provisionne automatiquement un entrepôt et une caisse POS pour cette succursale."
          maxWidth="max-w-md"
        >
          <form onSubmit={handleCreate} className="space-y-4">
            {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Code *</label>
                <input type="text" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="JAC-01" className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium mb-1">Nom de la succursale *</label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Succursale Jacmel" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Ville *</label>
                <input type="text" required value={city} onChange={(e) => setCity(e.target.value)} placeholder="Jacmel" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Téléphone</label>
                <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+509 ..." className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Rue, quartier..." className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Responsable</label>
              <input type="text" value={managerName} onChange={(e) => setManagerName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Création…' : t('common.save')}</button>
            </div>
          </form>
        </ModalShell>

        <ModalShell
          open={Boolean(editingBranch)}
          onClose={() => setEditingBranch(null)}
          title={editingBranch ? `Modifier — ${editingBranch.code}` : 'Modifier succursale'}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleUpdateBranch} className="space-y-4">
            {editErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{editErr}</div>}
            <div>
              <label className="block text-xs font-medium mb-1">Nom de la succursale *</label>
              <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Ville *</label>
                <input type="text" required value={editCity} onChange={(e) => setEditCity(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Téléphone</label>
                <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Responsable</label>
              <input type="text" value={editManagerName} onChange={(e) => setEditManagerName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setEditingBranch(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={editSaving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{editSaving ? 'Enregistrement…' : t('common.save')}</button>
            </div>
          </form>
        </ModalShell>

        <ModalShell
          open={Boolean(detailBranch)}
          onClose={() => setDetailBranch(null)}
          title={detailBranch ? `${detailBranch.name} (${detailBranch.code})` : 'Détail succursale'}
          subtitle={detailBranch ? `${detailBranch.city}${detailBranch.address ? ` · ${detailBranch.address}` : ''}` : undefined}
          maxWidth="max-w-2xl"
        >
          {detailBranch && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Responsable</div>
                  <div className="font-semibold mt-0.5">{detailBranch.managerName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Téléphone</div>
                  <div className="font-mono mt-0.5">{detailBranch.phone || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Statut</div>
                  <div className="font-semibold mt-0.5">{detailBranch.isActive ? (detailBranch.isMain ? 'Siège actif' : 'Active') : 'Archivée'}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    <WarehouseIcon className="w-3.5 h-3.5 text-blue-600" />
                    Entrepôts ({detailWarehouses.length})
                  </div>
                  {detailWarehouses.length === 0 ? (
                    <div className="text-slate-400">Aucun entrepôt</div>
                  ) : (
                    detailWarehouses.map((w) => (
                      <div key={w.id} className="py-1 border-t border-slate-100 dark:border-slate-800">
                        <div className="font-medium">{w.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">{w.code} · {w.type}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                    Caisses POS ({detailRegisters.length})
                  </div>
                  {detailRegisters.length === 0 ? (
                    <div className="text-slate-400">Aucune caisse</div>
                  ) : (
                    detailRegisters.map((reg) => (
                      <div key={reg.id} className="py-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium">{reg.name}</div>
                          <div className="font-mono text-[10px] text-slate-400">{reg.code}</div>
                        </div>
                        <span className={`font-mono text-[10px] font-semibold ${reg.status === 'OPEN' ? 'text-emerald-600' : 'text-slate-500'}`}>
                          {reg.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    <Monitor className="w-3.5 h-3.5 text-amber-600" />
                    Terminaux ({detailDevices.length})
                  </div>
                  {detailDevices.length === 0 ? (
                    <div className="text-slate-400">Aucun terminal</div>
                  ) : (
                    detailDevices.map((d) => (
                      <div key={d.id} className="py-1 border-t border-slate-100 dark:border-slate-800">
                        <div className="font-medium">{d.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">{d.code} · {d.status}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </ModalShell>

        <ConfirmDialog
          open={Boolean(archivingBranch)}
          danger
          title="Archiver cette succursale"
          message={
            archivingBranch
              ? `Confirmez-vous l’archivage de « ${archivingBranch.name} » ? L’opération est bloquée s’il reste du stock ou une session de caisse ouverte.`
              : ''
          }
          confirmLabel="Archiver"
          onConfirm={() => archivingBranch && handleToggleArchive(archivingBranch, false)}
          onCancel={() => setArchivingBranch(null)}
        />
      </div>
    </PermissionGuard>
  );
}

export function DevicesPage() {
  const { t } = useTranslation();
  const { activeOrganizationId, language } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['devices', activeOrganizationId],
    queryFn: () => apiClient.getDevices(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const onlineCount = data.filter((d) => d.status === 'ONLINE').length;
  const offlineOrPending = data.length - onlineCount;
  const maxCursor = data.reduce((m, d) => Math.max(m, d.syncCursor), 0);

  const cols: DataTableColumn<Device>[] = [
    { key: 'code', header: 'Identifiant', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Appareil', accessor: (r) => r.name },
    { key: 'type', header: 'Type', accessor: (r) => r.type },
    { key: 'osVersion', header: 'Système', accessor: (r) => r.osVersion },
    { key: 'syncCursor', header: 'Curseur Sync', align: 'right', accessor: (r) => r.syncCursor, render: (r) => <span className="font-mono tabular-nums">{r.syncCursor}</span> },
    { key: 'lastHeartbeatAt', header: 'Dernier signal', accessor: (r) => r.lastHeartbeatAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.lastHeartbeatAt, language)}</span> },
    {
      key: 'status',
      header: 'État',
      accessor: (r) => r.status,
      render: (r) => (
        <StatusText
          tone={r.status === 'ONLINE' ? 'success' : r.status === 'SYNC_PENDING' ? 'warning' : 'danger'}
          icon={r.status === 'ONLINE' ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          label={r.status}
        />
      ),
    },
  ];
  return (
    <PermissionGuard permission="admin.branches">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.devices')}
          subtitle="Parc de terminaux POS, serveurs Edge locaux et curseurs de réplication."
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Terminaux en ligne" value={formatNumber(onlineCount, language)} tone="success" />
          <KpiCard
            label="Hors ligne / Sync en attente"
            value={formatNumber(offlineOrPending, language)}
            tone={offlineOrPending > 0 ? 'warning' : 'default'}
          />
          <KpiCard label="Curseur de réplication max" value={`#${formatNumber(maxCursor, language)}`} />
        </div>
        <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="terminaux" />
      </div>
    </PermissionGuard>
  );
}

export function NotificationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, language } = useAppStore();
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AppNotification['category']>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | AppNotification['severity']>('ALL');
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsDraft, setPrefsDraft] = useState<NotificationPreference | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['notifications', activeOrganizationId],
    queryFn: () => apiClient.getNotifications(activeOrganizationId),
  });
  const { data: prefs } = useQuery({
    queryKey: ['notificationPreferences', activeOrganizationId],
    queryFn: () => apiClient.getNotificationPreferences(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const unreadCount = data.filter((n) => !n.read).length;
  const visible = data.filter((n) => {
    if (filter === 'UNREAD' && n.read) return false;
    if (categoryFilter !== 'ALL' && n.category !== categoryFilter) return false;
    if (severityFilter !== 'ALL' && n.severity !== severityFilter) return false;
    return true;
  });

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      const res = await apiClient.markAllNotificationsRead(activeOrganizationId);
      await queryClient.invalidateQueries({ queryKey: ['notifications', activeOrganizationId] });
      notifySuccess('Notifications mises à jour', `${res.updatedCount} notification(s) marquée(s) lue(s)`);
    } catch (error) {
      notifyError('Erreur', (error as ApiError).message);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenNotification = async (n: AppNotification) => {
    if (!n.read) {
      await apiClient.markNotificationRead(n.id);
      await queryClient.invalidateQueries({ queryKey: ['notifications', activeOrganizationId] });
    }
    if (n.targetRoute) {
      navigate(n.targetRoute);
    }
  };

  const openPrefsModal = () => {
    setPrefsDraft(
      prefs || {
        organizationId: activeOrganizationId,
        stockAlerts: true,
        syncAlerts: true,
        cashDiscrepancyAlerts: true,
        purchasingAlerts: true,
        securityAlerts: true,
        emailDigest: false,
      }
    );
    setPrefsOpen(true);
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefsDraft) return;
    setSavingPrefs(true);
    try {
      await apiClient.saveNotificationPreferences(prefsDraft);
      await queryClient.invalidateQueries({ queryKey: ['notificationPreferences', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Préférences enregistrées', 'Les canaux d’alerte ont été mis à jour.');
      setPrefsOpen(false);
    } catch (error) {
      notifyError('Erreur', (error as ApiError).message);
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title={t('nav.notifications')}
        subtitle="Alertes stock critique, synchronisation Outbox, écarts de caisse et sécurité."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openPrefsModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Sliders className="w-3.5 h-3.5" />
              Préférences
            </button>
            <button
              type="button"
              disabled={unreadCount === 0 || markingAll}
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-40"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Tout marquer comme lu
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              filter === 'ALL' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-500'
            }`}
          >
            Toutes ({data.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('UNREAD')}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              filter === 'UNREAD' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-500'
            }`}
          >
            Non lues ({unreadCount})
          </button>
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | AppNotification['category'])}
          className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
        >
          <option value="ALL">Toutes catégories</option>
          <option value="STOCK">STOCK</option>
          <option value="SYNC">SYNC</option>
          <option value="CASH">CASH</option>
          <option value="PURCHASING">PURCHASING</option>
          <option value="SECURITY">SECURITY</option>
        </select>

        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | AppNotification['severity'])}
          className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
        >
          <option value="ALL">Toutes sévérités</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="WARNING">WARNING</option>
          <option value="INFO">INFO</option>
          <option value="SUCCESS">SUCCESS</option>
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
        {visible.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aucune notification dans cette vue.
          </div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              onClick={() => n.targetRoute && handleOpenNotification(n)}
              className={`p-4 flex items-start justify-between gap-4 text-xs transition-colors ${
                n.targetRoute ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50' : ''
              } ${!n.read ? 'bg-blue-50/30 dark:bg-blue-950/10' : ''}`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.read && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                  <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {n.title}
                  </span>
                  <StatusText
                    tone={n.severity === 'CRITICAL' ? 'danger' : n.severity === 'WARNING' ? 'warning' : n.severity === 'SUCCESS' ? 'success' : 'info'}
                    icon={n.severity === 'CRITICAL' || n.severity === 'WARNING' ? <AlertTriangle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    label={n.severity}
                  />
                </div>
                <p className="text-slate-600 dark:text-slate-400">{n.message}</p>
                <div className="font-mono text-[11px] text-slate-400">
                  {formatDateTime(n.createdAt, language)} · {n.category}
                  {n.targetRoute ? ` · ${n.targetRoute}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                {n.targetRoute && (
                  <button
                    type="button"
                    onClick={() => handleOpenNotification(n)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Ouvrir
                  </button>
                )}
                {!n.read && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiClient.markNotificationRead(n.id);
                      await queryClient.invalidateQueries({ queryKey: ['notifications', activeOrganizationId] });
                    }}
                    className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md font-medium transition-colors"
                  >
                    Marquer lu
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <ModalShell
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        title="Préférences d’alertes opérationnelles"
        subtitle="Activez ou désactivez les alertes en temps réel pour cette société."
        maxWidth="max-w-md"
      >
        {prefsDraft && (
          <form onSubmit={handleSavePrefs} className="space-y-3 text-xs">
            {([
              { key: 'stockAlerts', label: 'Alertes rupture & seuils de stock' },
              { key: 'syncAlerts', label: 'Alertes synchronisation Outbox & conflits' },
              { key: 'cashDiscrepancyAlerts', label: 'Écarts de caisse & clôtures Z-Report' },
              { key: 'purchasingAlerts', label: 'Approbations & réceptions achats' },
              { key: 'securityAlerts', label: 'Sécurité, rôles RBAC & accès sensibles' },
              { key: 'emailDigest', label: 'Résumé quotidien par e-mail direction' },
            ] as const).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between p-2.5 rounded-md border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefsDraft[item.key]}
                  onChange={(e) => setPrefsDraft({ ...prefsDraft, [item.key]: e.target.checked })}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
              </label>
            ))}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={savingPrefs}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60"
              >
                <Bell className="w-3.5 h-3.5" />
                {savingPrefs ? 'Enregistrement…' : t('common.save')}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

export function AuditLogsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId, language } = useAppStore();
  const [query, setQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
  });

  const uniqueActions = useMemo(() => Array.from(new Set(data.map((d) => d.action))).sort(), [data]);
  const uniqueEntities = useMemo(() => Array.from(new Set(data.map((d) => d.entity))).sort(), [data]);
  const uniqueUsers = useMemo(() => Array.from(new Set(data.map((d) => d.userName))).sort(), [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.filter((l) => {
      if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
      if (entityFilter !== 'ALL' && l.entity !== entityFilter) return false;
      if (userFilter !== 'ALL' && l.userName !== userFilter) return false;
      if (dateFrom && l.createdAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && l.createdAt.slice(0, 10) > dateTo) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.entity.toLowerCase().includes(q) ||
        l.entityId.toLowerCase().includes(q) ||
        l.userName.toLowerCase().includes(q) ||
        l.deviceId.toLowerCase().includes(q) ||
        l.correlationId.toLowerCase().includes(q)
      );
    });
  }, [data, query, actionFilter, entityFilter, userFilter, dateFrom, dateTo]);

  if (isLoading) return <LoadingState />;

  const cols: DataTableColumn<AuditLog>[] = [
    {
      key: 'createdAt',
      header: 'Horodatage',
      accessor: (r) => r.createdAt,
      render: (r) => <span className="font-mono text-[11px] text-slate-500">{formatDateTime(r.createdAt, language)}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      accessor: (r) => r.action,
      render: (r) => <span className="font-mono font-semibold text-xs text-slate-900 dark:text-slate-100">{r.action}</span>,
    },
    {
      key: 'entity',
      header: 'Entité',
      accessor: (r) => `${r.entity} ${r.entityId}`,
      render: (r) => <span className="font-mono text-xs text-blue-600 dark:text-blue-400">{r.entity} #{r.entityId}</span>,
    },
    { key: 'userName', header: 'Opérateur', accessor: (r) => r.userName },
    {
      key: 'newState',
      header: 'Changement',
      accessor: (r) => r.newState || r.reason || '',
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-xs block">
          {r.previousState ? `${r.previousState} → ` : ''}
          {r.newState || r.reason || '-'}
        </span>
      ),
    },
    {
      key: 'deviceId',
      header: 'Terminal',
      accessor: (r) => r.deviceId,
      render: (r) => <span className="font-mono text-[11px] text-slate-400">{r.deviceId}</span>,
    },
  ];

  return (
    <PermissionGuard permission="admin.audit">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.auditLogs')}
          subtitle="Journal immuable des actions sensibles, états avant/après, terminaux et identifiants de corrélation."
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher action, entité, corrélation…"
              className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="ALL">Toutes actions</option>
            {uniqueActions.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="ALL">Toutes entités</option>
            {uniqueEntities.map((ent) => (
              <option key={ent} value={ent}>{ent}</option>
            ))}
          </select>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="ALL">Tous opérateurs</option>
            {uniqueUsers.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Date début"
              className="w-full px-2 py-2 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Date fin"
              className="w-full px-2 py-2 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
            />
          </div>
        </div>

        {(actionFilter !== 'ALL' || entityFilter !== 'ALL' || userFilter !== 'ALL' || dateFrom || dateTo || query) && (
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{filtered.length} événement(s) filtré(s) sur {data.length}</span>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActionFilter('ALL');
                setEntityFilter('ALL');
                setUserFilter('ALL');
                setDateFrom('');
                setDateTo('');
              }}
              className="text-blue-600 hover:underline font-medium"
            >
              Réinitialiser les filtres
            </button>
          </div>
        )}

        <DataTable
          data={filtered}
          columns={cols}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelectedLog(r)}
          exportFileName="journal_audit"
        />

        <ModalShell
          open={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          title={selectedLog ? `Audit — ${selectedLog.action}` : 'Détail d’audit'}
          subtitle={selectedLog ? `${selectedLog.entity} #${selectedLog.entityId}` : undefined}
          maxWidth="max-w-lg"
        >
          {selectedLog && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Correlation ID</div>
                  <div className="font-mono font-semibold mt-0.5">{selectedLog.correlationId}</div>
                </div>
                <div>
                  <div className="text-slate-500">Horodatage</div>
                  <div className="font-mono mt-0.5">{formatDateTime(selectedLog.createdAt, language)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Opérateur</div>
                  <div className="font-semibold mt-0.5">{selectedLog.userName}</div>
                </div>
                <div>
                  <div className="text-slate-500">Terminal / Succursale</div>
                  <div className="font-mono mt-0.5">
                    {selectedLog.deviceId}
                    {selectedLog.branchName ? ` · ${selectedLog.branchName}` : ''}
                  </div>
                </div>
              </div>
              {selectedLog.previousState && (
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 mb-1">État antérieur</div>
                  <div className="font-mono text-slate-800 dark:text-slate-200 break-words">{selectedLog.previousState}</div>
                </div>
              )}
              {selectedLog.newState && (
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 mb-1">Nouvel état</div>
                  <div className="font-mono text-slate-800 dark:text-slate-200 break-words">{selectedLog.newState}</div>
                </div>
              )}
              {selectedLog.reason && (
                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 mb-1">Motif / Justification</div>
                  <div className="text-slate-800 dark:text-slate-200">{selectedLog.reason}</div>
                </div>
              )}
            </div>
          )}
        </ModalShell>
      </div>
    </PermissionGuard>
  );
}

export function SyncCenterPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, isOnline, setSimulatedOffline, lastSyncAt, language } = useAppStore();
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const { data: outbox = [], isLoading } = useQuery({
    queryKey: ['outbox', activeOrganizationId],
    queryFn: () => apiClient.getOutboxEvents(activeOrganizationId),
  });
  const { data: conflicts = [] } = useQuery({
    queryKey: ['conflicts', activeOrganizationId],
    queryFn: () => apiClient.getSyncConflicts(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncErr(null);
    setSyncMsg(null);
    try {
      const res = await apiClient.synchronizeOutbox(activeOrganizationId);
      setSyncMsg(`${res.syncedCount} événement(s) Outbox synchronisé(s) vers l’Inbox Django Central.`);
      await queryClient.invalidateQueries({ queryKey: ['outbox'] });
      await queryClient.invalidateQueries({ queryKey: ['sales'] });
    } catch (err) {
      setSyncErr((err as ApiError).message);
    } finally {
      setSyncing(false);
    }
  };

  const pendingCount = outbox.filter((e) => e.status === 'WAITING_SYNC' || e.status === 'LOCALLY_RECORDED').length;

  const outboxCols: DataTableColumn<SyncOutboxEvent>[] = [
    { key: 'sequenceNumber', header: 'Seq #', accessor: (r) => r.sequenceNumber, render: (r) => <span className="font-mono font-semibold">#{r.sequenceNumber}</span> },
    { key: 'eventUuid', header: 'UUID Événement', accessor: (r) => r.eventUuid, render: (r) => <span className="font-mono text-xs">{r.eventUuid.slice(0, 14)}…</span> },
    { key: 'entityType', header: 'Entité', accessor: (r) => r.entityType },
    { key: 'summary', header: 'Opération', accessor: (r) => r.summary },
    { key: 'amountLabel', header: 'Montant', align: 'right', accessor: (r) => r.amountLabel || '-', render: (r) => <span className="font-mono tabular-nums">{r.amountLabel || '-'}</span> },
    { key: 'status', header: 'Statut', accessor: (r) => r.status, render: (r) => <SyncStatusLabel status={r.status} /> },
    { key: 'createdAt', header: 'Créé le', accessor: (r) => r.createdAt, render: (r) => <span className="font-mono text-xs text-slate-500">{formatDateTime(r.createdAt, language)}</span> },
  ];

  return (
    <PermissionGuard permission="sync.manage">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.syncCenter')}
          subtitle="Architecture hybride : React POS → Edge Local PostgreSQL → Outbox IndexedDB → Django Central API."
          actions={
            <>
              <button
                type="button"
                onClick={() => setSimulatedOffline(isOnline)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <CloudOff className="w-3.5 h-3.5" />
                {isOnline ? t('sync.simulateOffline') : t('sync.restoreOnline')}
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncNow}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {t('sync.syncNow')}
              </button>
            </>
          }
        />

        {syncMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-md text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {syncMsg}
          </div>
        )}
        {syncErr && (
          <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-md text-xs">
            {syncErr}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <KpiCard
            label="Connectivité Django Central"
            value={isOnline ? t('sync.online') : t('sync.offline')}
            tone={isOnline ? 'success' : 'warning'}
          />
          <KpiCard
            label="File Outbox locale (IndexedDB)"
            value={`${outbox.length} événement(s)`}
            hint={`${pendingCount} en attente d’envoi`}
            tone={pendingCount > 0 ? 'warning' : 'default'}
          />
          <KpiCard
            label="Dernière synchronisation"
            value={lastSyncAt ? formatDateTime(lastSyncAt, language) : '-'}
          />
        </div>

        {conflicts.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              Conflits de réplication détectés (Aucune écriture financière écrasée)
            </h2>
            {conflicts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{c.entityLabel}</div>
                  <div className="text-slate-500">
                    Edge : {c.edgeValue} · Central : {c.centralValue}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {c.status === 'OPEN' ? (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiClient.resolveConflict(c.id, 'RESOLVED_CENTRAL');
                          await queryClient.invalidateQueries({ queryKey: ['conflicts'] });
                        }}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-medium"
                      >
                        Appliquer Siège Central
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiClient.resolveConflict(c.id, 'RESOLVED_EDGE');
                          await queryClient.invalidateQueries({ queryKey: ['conflicts'] });
                        }}
                        className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md font-medium"
                      >
                        Conserver Edge
                      </button>
                    </>
                  ) : (
                    <StatusText tone="success" icon={<CheckCircle2 className="w-3.5 h-3.5" />} label={c.status} />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <DataTable data={outbox} columns={outboxCols} rowKey={(r) => r.id} exportFileName="outbox_sync" />
      </div>
    </PermissionGuard>
  );
}

const DJANGO_ENDPOINTS = [
  { method: 'GET', path: '/api/v1/organizations/', purpose: 'Liste des sociétés & paramètres fiscaux' },
  { method: 'GET', path: '/api/v1/branches/?organization=', purpose: 'Succursales filtrées par locataire' },
  { method: 'GET', path: '/api/v1/products/?organization=', purpose: 'Catalogue articles, variantes & taxes' },
  { method: 'POST', path: '/api/v1/sales/', purpose: 'Validation transactionnelle + Idempotency-Key' },
  { method: 'POST', path: '/api/v1/sync/push/', purpose: 'Réception batch Outbox vers Inbox Django' },
  { method: 'GET', path: '/api/v1/sync/pull/?cursor=', purpose: 'Réplication incrémentale vers Edge/POS' },
];

function isHttpOrHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function SettingsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, apiMode, djangoApiUrl, edgeApiUrl, setApiConfig, setOrganization } = useAppStore();
  const [mode, setMode] = useState<ApiMode>(apiMode);
  const [djangoUrl, setDjangoUrl] = useState(djangoApiUrl);
  const [edgeUrl, setEdgeUrl] = useState(edgeApiUrl);
  const [saved, setSaved] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);

  const [editingOrg, setEditingOrg] = useState<Organization | null>(null);
  const [orgName, setOrgName] = useState('');
  const [orgLegalName, setOrgLegalName] = useState('');
  const [orgTaxId, setOrgTaxId] = useState('');
  const [orgAddress, setOrgAddress] = useState('');
  const [orgPhone, setOrgPhone] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgLogoUrl, setOrgLogoUrl] = useState('');
  const [orgTaxRate, setOrgTaxRate] = useState('10.00');
  const [orgErr, setOrgErr] = useState<string | null>(null);
  const [orgSaving, setOrgSaving] = useState(false);

  const { data: orgs = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const activeOrg = orgs.find((o) => o.id === activeOrganizationId);

  const openEditOrg = (org: Organization) => {
    setEditingOrg(org);
    setOrgName(org.name);
    setOrgLegalName(org.legalName);
    setOrgTaxId(org.taxId);
    setOrgAddress(org.address);
    setOrgPhone(org.phone);
    setOrgEmail(org.email);
    setOrgLogoUrl(org.logoUrl || '');
    setOrgTaxRate(org.defaultTaxRate);
    setOrgErr(null);
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrg) return;
    setOrgErr(null);
    setOrgSaving(true);
    try {
      const updated = await apiClient.updateOrganization({
        organizationId: editingOrg.id,
        name: orgName,
        legalName: orgLegalName,
        taxId: orgTaxId,
        address: orgAddress,
        phone: orgPhone,
        email: orgEmail,
        logoUrl: orgLogoUrl,
        defaultTaxRate: orgTaxRate,
      });
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Entreprise mise à jour', `${updated.name} (TCA ${updated.defaultTaxRate}%)`);
      setEditingOrg(null);
    } catch (error) {
      const msg = (error as ApiError).message;
      setOrgErr(msg);
      notifyError('Modification refusée', msg);
    } finally {
      setOrgSaving(false);
    }
  };

  const handleToggleOrgStatus = async (org: Organization) => {
    try {
      const updated = await apiClient.updateOrganization({
        organizationId: org.id,
        isActive: !org.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      notifySuccess(
        updated.isActive ? 'Entreprise réactivée' : 'Entreprise désactivée',
        updated.name
      );
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setSaved(false);
    if (!isHttpOrHttpsUrl(djangoUrl) || !isHttpOrHttpsUrl(edgeUrl)) {
      setUrlError('Les URLs Django et Edge doivent utiliser un schéma http:// ou https:// valide.');
      return;
    }
    setApiConfig({ apiMode: mode, djangoApiUrl: djangoUrl, edgeApiUrl: edgeUrl });
    setSaved(true);
    notifySuccess('Configuration API enregistrée', `Mode actif : ${mode}`);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <PermissionGuard permission="settings.manage">
      <div className="w-full space-y-6">
        <PageHeader
          title={t('nav.settings')}
          subtitle="Configuration de la société active, gestion multi-entreprises et raccordement vers l’API Django REST Framework."
          actions={
            <button
              type="button"
              onClick={() => setCreateOrgOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Building2 className="w-4 h-4" />
              Nouvelle entreprise
            </button>
          }
        />

        {activeOrg && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                {activeOrg.logoUrl ? (
                  <img
                    src={activeOrg.logoUrl}
                    alt={activeOrg.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-md object-contain bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 p-1 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <span className="text-[11px] font-mono uppercase text-blue-600 dark:text-blue-400">
                    Société active · {activeOrg.code}
                  </span>
                  <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                    {activeOrg.name}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openEditOrg(activeOrg)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Pencil className="w-3.5 h-3.5" />
                Modifier l’entreprise
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="text-slate-500">Raison sociale</div>
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">{activeOrg.legalName}</div>
                <div className="font-mono text-slate-400 mt-0.5">NIF {activeOrg.taxId || '-'}</div>
              </div>
              <div>
                <div className="text-slate-500">Devise & Taxe par défaut</div>
                <div className="font-semibold text-sm mt-0.5">{activeOrg.baseCurrency} · TCA {activeOrg.defaultTaxRate}%</div>
                <div className="text-slate-400 mt-0.5">{activeOrg.timezone}</div>
              </div>
              <div>
                <div className="text-slate-500">Coordonnées</div>
                <div className="font-medium mt-0.5">{activeOrg.phone || '-'}</div>
                <div className="text-slate-400 mt-0.5">{activeOrg.email || '-'}</div>
                <div className="text-slate-400 mt-0.5 truncate">{activeOrg.address}</div>
              </div>
            </div>
          </div>
        )}

        {orgs.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Organisations gérées ({orgs.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Société</th>
                    <th className="px-4 py-2.5">Devise</th>
                    <th className="px-4 py-2.5">TCA</th>
                    <th className="px-4 py-2.5">Statut</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {orgs.map((o) => {
                    const isCurrent = o.id === activeOrganizationId;
                    return (
                      <tr key={o.id} className="h-11">
                        <td className="px-4 py-2 font-mono font-semibold">{o.code}</td>
                        <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-2">
                            {o.logoUrl && (
                              <img
                                src={o.logoUrl}
                                alt={o.name}
                                referrerPolicy="no-referrer"
                                className="w-6 h-6 rounded object-contain border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5 shrink-0"
                              />
                            )}
                            <span>{o.name}</span>
                            {isCurrent && (
                              <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400">(active)</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2 font-mono">{o.baseCurrency}</td>
                        <td className="px-4 py-2 font-mono">{o.defaultTaxRate}%</td>
                        <td className="px-4 py-2">
                          <StatusText
                            tone={o.isActive ? 'success' : 'neutral'}
                            label={o.isActive ? 'Active' : 'Inactive'}
                          />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {!isCurrent && o.isActive && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const brs = await apiClient.getBranches(o.id);
                                  const regs = await apiClient.getRegisters(o.id);
                                  setOrganization(o.id, {
                                    branchId: brs[0]?.id,
                                    registerId: regs[0]?.id,
                                    baseCurrency: o.baseCurrency,
                                  });
                                  await queryClient.invalidateQueries();
                                  notifySuccess('Société active changée', o.name);
                                }}
                                className="px-2.5 py-1 text-[11px] font-medium border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 rounded hover:bg-blue-50 dark:hover:bg-blue-950/30"
                              >
                                Basculer
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditOrg(o)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Modifier
                            </button>
                            <button
                              type="button"
                              disabled={isCurrent}
                              title={isCurrent ? 'Impossible de désactiver la société active' : undefined}
                              onClick={() => handleToggleOrgStatus(o)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                            >
                              {o.isActive ? 'Désactiver' : 'Réactiver'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Server className="w-4 h-4 text-blue-600" />
            Adaptateur Backend Django REST Framework & Edge Local
          </div>

          {urlError && (
            <div className="p-2.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs rounded">
              {urlError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Mode d’exécution API</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ApiMode)}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="demo">Démonstration locale (IndexedDB + données commerciales isolées)</option>
              <option value="django">Production — API Centrale Django REST (/api/v1/)</option>
              <option value="edge">Hybride — Serveur Edge Local (/api/v1/)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">URL API Centrale Django</label>
              <input
                type="url"
                required
                value={djangoUrl}
                onChange={(e) => setDjangoUrl(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">URL Serveur Edge Succursale</label>
              <input
                type="url"
                required
                value={edgeUrl}
                onChange={(e) => setEdgeUrl(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {saved && (
            <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Configuration de l’adaptateur API enregistrée.
            </div>
          )}

          <button
            type="submit"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors"
          >
            {t('common.save')}
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Contrat d’intégration API Django REST (/api/v1/)
            </h2>
            <span className="font-mono text-[11px] text-slate-500">
              En-têtes : X-Organization-ID · X-Branch-ID · Idempotency-Key
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Méthode</th>
                  <th className="px-4 py-2.5">Endpoint</th>
                  <th className="px-4 py-2.5">Responsabilité backend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {DJANGO_ENDPOINTS.map((ep) => (
                  <tr key={ep.path} className="h-10">
                    <td className="px-4 py-2 font-mono font-semibold text-blue-600 dark:text-blue-400">{ep.method}</td>
                    <td className="px-4 py-2 font-mono text-slate-800 dark:text-slate-200">{ep.path}</td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-400">{ep.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <ModalShell
          open={Boolean(editingOrg)}
          onClose={() => setEditingOrg(null)}
          title={editingOrg ? `Modifier l’entreprise — ${editingOrg.code}` : 'Modifier entreprise'}
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleUpdateOrg} className="space-y-4">
            {orgErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{orgErr}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nom commercial *</label>
                <input type="text" required value={orgName} onChange={(e) => setOrgName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Raison sociale</label>
                <input type="text" value={orgLegalName} onChange={(e) => setOrgLegalName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Identifiant fiscal (NIF)</label>
                <input type="text" value={orgTaxId} onChange={(e) => setOrgTaxId(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Taux TCA par défaut (%)</label>
                <input type="number" step="0.01" min="0" max="50" value={orgTaxRate} onChange={(e) => setOrgTaxRate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Téléphone</label>
                <input type="text" value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">E-mail</label>
                <input type="email" value={orgEmail} onChange={(e) => setOrgEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adresse</label>
              <input type="text" value={orgAddress} onChange={(e) => setOrgAddress(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <ImageUploadField
              label="Logo de l’entreprise"
              value={orgLogoUrl}
              onChange={setOrgLogoUrl}
              shape="square"
              fallbackText={editingOrg?.code || orgName}
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setEditingOrg(null)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={orgSaving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{orgSaving ? 'Enregistrement…' : t('common.save')}</button>
            </div>
          </form>
        </ModalShell>

        <CreateOrganizationModal
          open={createOrgOpen}
          onClose={() => setCreateOrgOpen(false)}
        />
      </div>
    </PermissionGuard>
  );
}

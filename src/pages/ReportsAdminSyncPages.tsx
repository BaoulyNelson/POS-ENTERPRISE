import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  UserPlus,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CreateOrganizationModal } from '@/src/components/ui/CreateOrganizationModal';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  AuditTimeline,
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
import type {
  ApiMode,
  Branch,
  Device,
  RoleCode,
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

  return (
    <PermissionGuard permission="reports.view">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.financialReports')}
          subtitle="Compte de résultat synthétique basé sur les soldes validés du grand-livre comptable."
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

export function EmployeesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, activeBranchId, currentUser, language } = useAppStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [invitationMode, setInvitationMode] = useState<'INVITE' | 'PASSWORD'>('INVITE');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleCode, setRoleCode] = useState<RoleCode>('CASHIER');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [defaultBranchId, setDefaultBranchId] = useState('');
  const [password, setPassword] = useState('');
  const [mfaEnabled, setMfaEnabled] = useState(false);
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

  const { data = [], isLoading } = useQuery({
    queryKey: ['users', activeOrganizationId],
    queryFn: () => apiClient.getUsers(activeOrganizationId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;

  const availableRoles = ROLE_OPTION_LABELS.filter(
    (r) => r.code !== 'SUPER_ADMIN' || currentUser.roleCode === 'SUPER_ADMIN'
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
    setErr(null);
    setCreatedInvite(null);
    setCopiedInvite(false);
    setModalOpen(true);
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
        invitationMode,
        password: invitationMode === 'PASSWORD' ? password : undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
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
      setErr((error as ApiError).message || 'Erreur lors de la création de l’utilisateur.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (target: User) => {
    setTogglingUserId(target.id);
    setErr(null);
    try {
      await apiClient.toggleUserStatus({
        organizationId: activeOrganizationId,
        userId: target.id,
        isActive: !target.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setTogglingUserId(null);
    }
  };

  const inviteUrl = createdInvite?.inviteToken
    ? `${window.location.origin}/login?invite=${encodeURIComponent(createdInvite.inviteToken)}`
    : '';

  const mfaCount = data.filter((u) => u.mfaEnabled).length;
  const activeCount = data.filter((u) => u.isActive).length;

  const cols: DataTableColumn<User>[] = [
    { key: 'fullName', header: 'Employé', accessor: (r) => r.fullName, render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</span> },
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
      header: 'Action',
      accessor: (r) => r.id,
      render: (r) => {
        const isSelf = r.id === currentUser.id;
        return (
          <button
            type="button"
            disabled={isSelf || togglingUserId === r.id}
            onClick={() => handleToggleStatus(r)}
            title={isSelf ? 'Compte connecté actuellement' : undefined}
            className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {r.isActive ? 'Désactiver' : 'Réactiver'}
          </button>
        );
      },
    },
  ];
  return (
    <PermissionGuard permission="admin.users">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.employees')}
          subtitle="Gestion des opérateurs, affectations multi-succursales et état d’activation MFA."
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
          <KpiCard label="Collaborateurs actifs" value={formatNumber(activeCount, language)} />
          <KpiCard label="Comptes protégés MFA" value={`${mfaCount} / ${data.length}`} tone={mfaCount === data.length ? 'success' : 'warning'} />
          <KpiCard label="Rôles assignés" value={new Set(data.map((u) => u.roleCode)).size} />
        </div>
        <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="employes" />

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
                  onChange={(e) => setRoleCode(e.target.value as RoleCode)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                >
                  {availableRoles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label} ({ROLE_PERMISSION_MAP[r.code].length} permissions)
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
      </div>
    </PermissionGuard>
  );
}

export function RolesPermissionsPage() {
  const { t } = useTranslation();
  const roles = Object.keys(ROLE_PERMISSION_MAP) as RoleCode[];
  return (
    <PermissionGuard permission="admin.users">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.roles')}
          subtitle="Matrice RBAC granulaire appliquée simultanément côté interface et contrôleurs Django REST."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map((role) => (
            <div key={role} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  {role}
                </div>
                <span className="font-mono text-xs text-slate-400">
                  {ROLE_PERMISSION_MAP[role].length} perm.
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                {ROLE_PERMISSION_MAP[role].join(' · ')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </PermissionGuard>
  );
}

export function BranchesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [managerName, setManagerName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createBranch({
        organizationId: activeOrganizationId,
        code,
        name,
        city,
        phone,
        managerName,
      });
      await queryClient.invalidateQueries({ queryKey: ['branches', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['warehouses', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['registers', activeOrganizationId] });
      setCode('');
      setName('');
      setCity('');
      setPhone('');
      setManagerName('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<Branch>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Succursale', accessor: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'city', header: 'Ville', accessor: (r) => r.city },
    { key: 'managerName', header: 'Responsable', accessor: (r) => r.managerName },
    { key: 'phone', header: 'Téléphone', accessor: (r) => r.phone, render: (r) => <span className="font-mono text-xs">{r.phone}</span> },
    {
      key: 'isMain',
      header: 'Type',
      accessor: (r) => (r.isMain ? 'Siège' : 'Succursale'),
      render: (r) => (
        <StatusText
          tone={r.isMain ? 'info' : 'neutral'}
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          label={r.isMain ? 'Succursale principale' : 'Point de vente'}
        />
      ),
    },
  ];
  return (
    <PermissionGuard permission="admin.branches">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.branches')}
          subtitle="Points de vente et dépôts isolés au sein de la société active."
          actions={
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
          }
        />
        <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="succursales" />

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
              <label className="block text-xs font-medium mb-1">Responsable</label>
              <input type="text" value={managerName} onChange={(e) => setManagerName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">{saving ? 'Création…' : t('common.save')}</button>
            </div>
          </form>
        </ModalShell>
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
  const queryClient = useQueryClient();
  const { activeOrganizationId, language } = useAppStore();
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const { data = [], isLoading } = useQuery({
    queryKey: ['notifications', activeOrganizationId],
    queryFn: () => apiClient.getNotifications(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const unreadCount = data.filter((n) => !n.read).length;
  const visible = filter === 'UNREAD' ? data.filter((n) => !n.read) : data;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title={t('nav.notifications')}
        subtitle="Alertes stock critique, synchronisation Outbox, écarts de caisse et sécurité."
        actions={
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
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
        {visible.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aucune notification dans cette vue.
          </div>
        ) : (
          visible.map((n) => (
            <div key={n.id} className="p-4 flex items-start justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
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
                <div className="font-mono text-[11px] text-slate-400">{formatDateTime(n.createdAt, language)} · {n.category}</div>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiClient.markNotificationRead(n.id);
                    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
                  }}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md font-medium shrink-0 transition-colors"
                >
                  Marquer lu
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function AuditLogsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const [query, setQuery] = useState('');
  const { data = [], isLoading } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.entity.toLowerCase().includes(q) ||
        l.entityId.toLowerCase().includes(q) ||
        l.userName.toLowerCase().includes(q) ||
        l.deviceId.toLowerCase().includes(q)
    );
  }, [data, query]);

  if (isLoading) return <LoadingState />;
  return (
    <PermissionGuard permission="admin.audit">
      <div className="space-y-6">
        <PageHeader
          title={t('nav.auditLogs')}
          subtitle="Journal immuable des actions sensibles, utilisateurs, terminaux et identifiants de corrélation."
        />
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrer par action, entité, utilisateur ou terminal…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-5">
          <AuditTimeline logs={filtered} />
        </div>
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
  const { activeOrganizationId, apiMode, djangoApiUrl, edgeApiUrl, setApiConfig } = useAppStore();
  const [mode, setMode] = useState<ApiMode>(apiMode);
  const [djangoUrl, setDjangoUrl] = useState(djangoApiUrl);
  const [edgeUrl, setEdgeUrl] = useState(edgeApiUrl);
  const [saved, setSaved] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);

  const { data: orgs = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const activeOrg = orgs.find((o) => o.id === activeOrganizationId);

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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Raison sociale</div>
              <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">{activeOrg.legalName}</div>
              <div className="font-mono text-slate-400 mt-0.5">NIF {activeOrg.taxId}</div>
            </div>
            <div>
              <div className="text-slate-500">Devise & Taxe par défaut</div>
              <div className="font-semibold text-sm mt-0.5">{activeOrg.baseCurrency} · TCA {activeOrg.defaultTaxRate}%</div>
              <div className="text-slate-400 mt-0.5">{activeOrg.timezone}</div>
            </div>
            <div>
              <div className="text-slate-500">Coordonnées</div>
              <div className="font-medium mt-0.5">{activeOrg.phone}</div>
              <div className="text-slate-400 mt-0.5">{activeOrg.email}</div>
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
        <CreateOrganizationModal
          open={createOrgOpen}
          onClose={() => setCreateOrgOpen(false)}
        />
      </div>
    </PermissionGuard>
  );
}

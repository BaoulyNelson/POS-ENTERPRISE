import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Award,
  BarChart3,
  Bell,
  Building2,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  FileSpreadsheet,
  FileText,
  FolderTree,
  History,
  Landmark,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Package,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sliders,
  Store,
  Sun,
  TabletSmartphone,
  Tags,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import { CreateOrganizationModal } from '@/src/components/ui/CreateOrganizationModal';
import { ImageUploadField } from '@/src/components/ui/ImageUploadField';
import { ModalShell, OfflineIndicator } from '@/src/components/ui/SharedWidgets';
import { ToastHost } from '@/src/components/ui/ToastHost';
import type { PermissionCode, RoleCode, SupportedLanguage } from '@/src/types/domain';
import { formatDateTime, formatMoney } from '@/src/utils/money';

interface NavItem {
  path: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: PermissionCode;
}

interface NavSection {
  id: string;
  titleKey: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'operations',
    titleKey: 'navSections.operations',
    items: [
      { path: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, permission: 'dashboard.view' },
      { path: '/pos', labelKey: 'nav.pos', icon: ShoppingCart, permission: 'pos.operate' },
      { path: '/sales', labelKey: 'nav.sales', icon: Receipt, permission: 'sales.view' },
      { path: '/refunds', labelKey: 'nav.refunds', icon: RotateCcw, permission: 'sales.refund' },
    ],
  },
  {
    id: 'catalog',
    titleKey: 'navSections.catalog',
    items: [
      { path: '/products', labelKey: 'nav.products', icon: Package, permission: 'catalog.view' },
      { path: '/categories', labelKey: 'nav.categories', icon: FolderTree, permission: 'catalog.view' },
      { path: '/brands', labelKey: 'nav.brands', icon: Award, permission: 'catalog.view' },
      { path: '/variants', labelKey: 'nav.variants', icon: Layers, permission: 'catalog.view' },
      { path: '/pricing', labelKey: 'nav.pricing', icon: Tags, permission: 'catalog.view' },
      { path: '/promotions', labelKey: 'nav.promotions', icon: Percent, permission: 'catalog.view' },
    ],
  },
  {
    id: 'supply',
    titleKey: 'navSections.supply',
    items: [
      { path: '/inventory', labelKey: 'nav.inventory', icon: ClipboardCheck, permission: 'inventory.view' },
      { path: '/warehouses', labelKey: 'nav.warehouses', icon: Warehouse, permission: 'inventory.view' },
      { path: '/transfers', labelKey: 'nav.transfers', icon: ArrowLeftRight, permission: 'inventory.view' },
      { path: '/counts', labelKey: 'nav.counts', icon: Sliders, permission: 'inventory.view' },
      { path: '/purchasing', labelKey: 'nav.purchasing', icon: ShoppingBag, permission: 'purchasing.view' },
      { path: '/receiving', labelKey: 'nav.receiving', icon: Truck, permission: 'purchasing.view' },
      { path: '/suppliers', labelKey: 'nav.suppliers', icon: Building2, permission: 'purchasing.view' },
    ],
  },
  {
    id: 'customers',
    titleKey: 'navSections.customers',
    items: [
      { path: '/customers', labelKey: 'nav.customers', icon: Users, permission: 'customers.view' },
      { path: '/customer-credit', labelKey: 'nav.customerCredit', icon: CreditCard, permission: 'customers.view' },
    ],
  },
  {
    id: 'finance',
    titleKey: 'navSections.finance',
    items: [
      { path: '/cash', labelKey: 'nav.cashManagement', icon: Wallet, permission: 'cash.view' },
      { path: '/registers', labelKey: 'nav.cashRegisters', icon: Store, permission: 'cash.view' },
      { path: '/cash/opening', labelKey: 'nav.cashOpening', icon: Lock, permission: 'cash.open_close' },
      { path: '/cash/closing', labelKey: 'nav.cashClosing', icon: Lock, permission: 'cash.open_close' },
      { path: '/expenses', labelKey: 'nav.expenses', icon: DollarSign, permission: 'cash.view' },
      { path: '/payments', labelKey: 'nav.payments', icon: CreditCard, permission: 'sales.view' },
      { path: '/invoices', labelKey: 'nav.invoices', icon: FileText, permission: 'sales.view' },
      { path: '/accounting', labelKey: 'nav.accounting', icon: Calculator, permission: 'accounting.view' },
      { path: '/bank-accounts', labelKey: 'nav.bankAccounts', icon: Landmark, permission: 'accounting.view' },
      { path: '/multi-currency', labelKey: 'nav.multiCurrency', icon: DollarSign, permission: 'accounting.view' },
      { path: '/exchange-rates', labelKey: 'nav.exchangeRates', icon: ArrowLeftRight, permission: 'accounting.view' },
    ],
  },
  {
    id: 'analytics',
    titleKey: 'navSections.analytics',
    items: [
      { path: '/reports/financial', labelKey: 'nav.financialReports', icon: FileSpreadsheet, permission: 'reports.view' },
      { path: '/reports/sales', labelKey: 'nav.salesReports', icon: BarChart3, permission: 'reports.view' },
      { path: '/reports/inventory', labelKey: 'nav.inventoryReports', icon: Activity, permission: 'reports.view' },
    ],
  },
  {
    id: 'administration',
    titleKey: 'navSections.administration',
    items: [
      { path: '/employees', labelKey: 'nav.employees', icon: UserCheck, permission: 'admin.users' },
      { path: '/roles', labelKey: 'nav.roles', icon: ShieldCheck, permission: 'admin.users' },
      { path: '/branches', labelKey: 'nav.branches', icon: Building2, permission: 'admin.branches' },
      { path: '/devices', labelKey: 'nav.devices', icon: TabletSmartphone, permission: 'admin.branches' },
      { path: '/notifications', labelKey: 'nav.notifications', icon: Bell },
      { path: '/audit-logs', labelKey: 'nav.auditLogs', icon: History, permission: 'admin.audit' },
      { path: '/sync-center', labelKey: 'nav.syncCenter', icon: RefreshCw, permission: 'sync.manage' },
      { path: '/settings', labelKey: 'nav.settings', icon: Settings, permission: 'settings.manage' },
    ],
  },
];

const LANGUAGES: Array<{ code: SupportedLanguage; label: string }> = [
  { code: 'fr', label: 'FR — Français' },
  { code: 'ht', label: 'HT — Kreyòl' },
  { code: 'es', label: 'ES — Español' },
  { code: 'en', label: 'EN — English' },
];

const ROLE_OPTIONS: Array<{ code: RoleCode; label: string }> = [
  { code: 'SUPER_ADMIN', label: 'Super Administrateur' },
  { code: 'COMPANY_ADMIN', label: 'Administrateur Société' },
  { code: 'BRANCH_MANAGER', label: 'Directeur de Succursale' },
  { code: 'SALES_MANAGER', label: 'Responsable Ventes' },
  { code: 'CASHIER', label: 'Caissier' },
  { code: 'INVENTORY_MANAGER', label: 'Responsable Stock' },
  { code: 'PURCHASING_MANAGER', label: 'Responsable Achats' },
  { code: 'ACCOUNTANT', label: 'Comptable' },
  { code: 'AUDITOR', label: 'Auditeur' },
];

interface MobileTabCandidate {
  path: string;
  labelKey: string;
  fallbackLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: PermissionCode;
}

const MOBILE_TAB_CANDIDATES: MobileTabCandidate[] = [
  { path: '/', labelKey: 'nav.dashboard', fallbackLabel: 'Accueil', icon: LayoutDashboard, permission: 'dashboard.view' },
  { path: '/pos', labelKey: 'nav.pos', fallbackLabel: 'Caisse', icon: ShoppingCart, permission: 'pos.operate' },
  { path: '/sales', labelKey: 'nav.sales', fallbackLabel: 'Ventes', icon: Receipt, permission: 'sales.view' },
  { path: '/inventory', labelKey: 'nav.inventory', fallbackLabel: 'Stocks', icon: ClipboardCheck, permission: 'inventory.view' },
  { path: '/accounting', labelKey: 'nav.accounting', fallbackLabel: 'Compta', icon: Calculator, permission: 'accounting.view' },
  { path: '/purchasing', labelKey: 'nav.purchasing', fallbackLabel: 'Achats', icon: ShoppingBag, permission: 'purchasing.view' },
  { path: '/cash', labelKey: 'nav.cashManagement', fallbackLabel: 'Caisses', icon: Wallet, permission: 'cash.view' },
  { path: '/products', labelKey: 'nav.products', fallbackLabel: 'Produits', icon: Package, permission: 'catalog.view' },
  { path: '/customers', labelKey: 'nav.customers', fallbackLabel: 'Clients', icon: Users, permission: 'customers.view' },
  { path: '/audit-logs', labelKey: 'nav.auditLogs', fallbackLabel: 'Audit', icon: History, permission: 'admin.audit' },
  { path: '/notifications', labelKey: 'nav.notifications', fallbackLabel: 'Alertes', icon: Bell },
];

export function AppShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const {
    currentUser,
    activeOrganizationId,
    activeBranchId,
    language,
    theme,
    sidebarCollapsed,
    mobileMenuOpen,
    apiMode,
    pendingOutboxCount,
    setOrganization,
    setBranch,
    setLanguage,
    toggleTheme,
    setSidebarCollapsed,
    setMobileMenuOpen,
    switchRolePreview,
    logout,
    hasPermission,
    setPendingOutboxCount,
  } = useAppStore();

  const queryClient = useQueryClient();
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileFullName, setProfileFullName] = useState(currentUser.fullName);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState(currentUser.avatarUrl || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const { data: organizations = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeOrganizationId],
    queryFn: () => apiClient.getBranches(activeOrganizationId),
  });

  const { data: registers = [] } = useQuery({
    queryKey: ['registers', activeOrganizationId],
    queryFn: () => apiClient.getRegisters(activeOrganizationId),
  });

  const { data: notifications = [], refetch: refetchNotifications } = useQuery({
    queryKey: ['notifications', activeOrganizationId],
    queryFn: () => apiClient.getNotifications(activeOrganizationId),
  });

  const { data: outbox } = useQuery({
    queryKey: ['outbox', activeOrganizationId],
    queryFn: () => apiClient.getOutboxEvents(activeOrganizationId),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });

  const { data: sales = [] } = useQuery({
    queryKey: ['sales', activeOrganizationId],
    queryFn: () => apiClient.getSales(activeOrganizationId),
  });

  const { data: customers = [] } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });

  useEffect(() => {
    if (branches.length > 0 && !branches.some((b) => b.id === activeBranchId)) {
      const firstBranch = branches[0];
      const firstReg = registers.find((r) => r.branchId === firstBranch.id);
      setBranch(firstBranch.id, firstReg?.id || '');
    }
  }, [branches, registers, activeBranchId, setBranch]);

  useEffect(() => {
    if (!outbox) return;
    const pending = outbox.filter(
      (e) => e.status === 'WAITING_SYNC' || e.status === 'LOCALLY_RECORDED' || e.status === 'CONFLICT'
    ).length;
    setPendingOutboxCount(pending);
  }, [outbox, setPendingOutboxCount]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const activeNavItem = useMemo(() => {
    const flat = NAV_SECTIONS.flatMap((s) => s.items);
    return (
      flat.find((i) => i.path === location.pathname) ||
      flat.find((i) => i.path !== '/' && location.pathname.startsWith(i.path)) ||
      flat[0]
    );
  }, [location.pathname]);

  const activeOrg = organizations.find((o) => o.id === activeOrganizationId);
  const activeBranch = branches.find((b) => b.id === activeBranchId);
  const canCreateOrg =
    currentUser.roleCode === 'SUPER_ADMIN' || hasPermission('settings.manage');

  const mobileBottomTabs = useMemo(() => {
    const role = currentUser.roleCode;
    const ordered = [...MOBILE_TAB_CANDIDATES];
    if (role === 'AUDITOR') {
      const auditIdx = ordered.findIndex((i) => i.path === '/audit-logs');
      if (auditIdx > -1) {
        const [auditItem] = ordered.splice(auditIdx, 1);
        ordered.splice(2, 0, auditItem);
      }
    }
    return ordered
      .filter((item) => !item.permission || hasPermission(item.permission))
      .slice(0, 4);
  }, [currentUser.roleCode, hasPermission]);

  const handleSelectOrganization = (orgId: string) => {
    const targetOrg = organizations.find((o) => o.id === orgId);
    setOrganization(orgId, targetOrg ? { baseCurrency: targetOrg.baseCurrency } : undefined);
  };

  const handleSelectBranch = (branchId: string) => {
    const firstReg = registers.find((r) => r.branchId === branchId);
    setBranch(branchId, firstReg?.id || '');
  };

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    const allModules = NAV_SECTIONS.flatMap((s) =>
      s.items.filter((i) => !i.permission || hasPermission(i.permission))
    );

    if (!q) {
      return {
        modules: allModules.slice(0, 6),
        products: [],
        sales: [],
        customers: [],
      };
    }

    return {
      modules: allModules.filter((i) => t(i.labelKey).toLowerCase().includes(q)).slice(0, 5),
      products: products
        .filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q)
        )
        .slice(0, 4),
      sales: sales
        .filter(
          (s) =>
            s.receiptNumber.toLowerCase().includes(q) ||
            s.customerName.toLowerCase().includes(q)
        )
        .slice(0, 4),
      customers: customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q)
        )
        .slice(0, 3),
    };
  }, [globalQuery, hasPermission, t, products, sales, customers]);

  const toggleSection = (id: string) => {
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            navigate('/');
            if (isMobile) setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          {activeOrg?.logoUrl ? (
            <img
              src={activeOrg.logoUrl}
              alt={activeOrg.name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-md object-contain bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-md bg-blue-600 flex items-center justify-center text-white font-display font-bold text-sm shrink-0">
              PE
            </div>
          )}
          {(!sidebarCollapsed || isMobile) && (
            <span className="font-display font-bold text-sm tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
              {t('common.appName')}
            </span>
          )}
        </button>
        {!isMobile && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Réduire ou agrandir la barre latérale"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        )}
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Fermer le menu"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {NAV_SECTIONS.map((section) => {
          const visibleItems = section.items.filter(
            (item) => !item.permission || hasPermission(item.permission)
          );
          if (visibleItems.length === 0) return null;

          const hasActiveRoute = visibleItems.some(
            (i) => i.path === location.pathname || (i.path !== '/' && location.pathname.startsWith(i.path))
          );
          const isCollapsed = Boolean(collapsedSections[section.id]) && !hasActiveRoute;

          return (
            <div key={section.id}>
              {(!sidebarCollapsed || isMobile) && (
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  className="w-full flex items-center justify-between px-2.5 mb-1 text-[11px] font-semibold tracking-wide text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                >
                  <span className="truncate">{t(section.titleKey)}</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${
                      isCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                </button>
              )}
              {(!isCollapsed || (sidebarCollapsed && !isMobile)) && (
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        end={item.path === '/'}
                        onClick={() => {
                          if (isMobile) setMobileMenuOpen(false);
                        }}
                        title={sidebarCollapsed && !isMobile ? t(item.labelKey) : undefined}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        {(!sidebarCollapsed || isMobile) && (
                          <span className="truncate">{t(item.labelKey)}</span>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Bottom Data Source Indicator */}
      {(!sidebarCollapsed || isMobile) && (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-2">
          <div>
            <div className="font-medium text-slate-700 dark:text-slate-300 truncate">
              {apiMode === 'demo' ? t('common.demoDatasetBanner') : t('common.djangoApiLabel')}
            </div>
            <div className="mt-0.5 font-mono text-slate-500 dark:text-slate-400 truncate">
              {activeOrg?.code} · {activeOrg?.baseCurrency}
            </div>
          </div>
          {isMobile && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setLogoutConfirmOpen(true);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              {t('auth.logout')}
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 border-r border-slate-200 dark:border-slate-800 transition-all duration-150 no-print ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Enterprise Header */}
        <header className="sticky top-0 z-30 h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between gap-4 no-print">
          {/* Left: Page Title (mobile) + Breadcrumb + Company/Branch Selectors */}
          <div className="flex items-center gap-3 min-w-0">
            <span className="sm:hidden font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
              {activeNavItem ? t(activeNavItem.labelKey) : t('common.appName')}
            </span>

            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate max-w-[140px]">
                {activeOrg?.name}
              </span>
              <span>/</span>
              <span className="text-slate-900 dark:text-slate-100 font-semibold truncate">
                {activeNavItem ? t(activeNavItem.labelKey) : t('nav.dashboard')}
              </span>
            </div>

            {/* Tenant & Branch Switchers */}
            <div className="hidden lg:flex items-center gap-2 ml-2 pl-3 border-l border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1">
                <select
                  aria-label={t('common.company')}
                  value={activeOrganizationId}
                  onChange={(e) => handleSelectOrganization(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 max-w-[190px]"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.baseCurrency})
                    </option>
                  ))}
                </select>
                {canCreateOrg && (
                  <button
                    type="button"
                    onClick={() => setCreateOrgOpen(true)}
                    title="Ajouter une nouvelle entreprise"
                    aria-label="Ajouter une nouvelle entreprise"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label={t('common.branch')}
                value={activeBranchId}
                onChange={(e) => handleSelectBranch(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 max-w-[180px]"
              >
                {branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Right: Global Search, Offline/Sync, Language Selector, Theme, Notifications, Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:border-slate-300 transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{t('common.search')}</span>
              <kbd className="font-mono text-[10px] px-1 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded">
                Ctrl+K
              </kbd>
            </button>

            <OfflineIndicator onOpenSyncCenter={() => navigate('/sync-center')} />

            {/* Language Selector FR/HT/ES/EN */}
            <select
              aria-label={t('common.language')}
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              className="px-2 py-1.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.code.toUpperCase()}
                </option>
              ))}
            </select>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? t('common.themeDark') : t('common.themeLight')}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                aria-label={t('nav.notifications')}
                className="relative p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t('nav.notifications')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate('/notifications');
                      }}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      {t('dashboard.viewAll')}
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        {t('common.noData')}
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            await apiClient.markNotificationRead(n.id);
                            await refetchNotifications();
                            setNotifOpen(false);
                            if (n.targetRoute) navigate(n.targetRoute);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                            !n.read ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {n.title}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">
                              {n.severity}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                            {n.message}
                          </p>
                          <div className="text-[10px] font-mono text-slate-400 mt-1">
                            {formatDateTime(n.createdAt, language)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile & Role Switcher */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.fullName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center">
                    {currentUser.fullName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="hidden md:block text-left leading-tight">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 max-w-[120px] truncate">
                    {currentUser.fullName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[120px] truncate">
                    {currentUser.roleName}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-40 p-3 space-y-3">
                  <div className="pb-2.5 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {currentUser.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {currentUser.email}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {activeBranch?.name}
                    </div>
                  </div>

                  {apiMode === 'demo' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        {t('auth.switchRole')}
                      </label>
                      <select
                        value={currentUser.roleCode}
                        onChange={(e) => {
                          switchRolePreview(e.target.value as RoleCode);
                          setProfileOpen(false);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setProfileFullName(currentUser.fullName);
                      setProfileAvatarUrl(currentUser.avatarUrl || '');
                      setProfileErr(null);
                      setProfileModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                  >
                    <UserCog className="w-3.5 h-3.5" />
                    {t('auth.profile')}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setLogoutConfirmOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {t('auth.logout')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Tenant Bar */}
        <div className="lg:hidden flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-print">
          <select
            aria-label={t('common.company')}
            value={activeOrganizationId}
            onChange={(e) => handleSelectOrganization(e.target.value)}
            className="px-2 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
          {canCreateOrg && (
            <button
              type="button"
              onClick={() => setCreateOrgOpen(true)}
              aria-label="Nouvelle entreprise"
              className="p-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-blue-600 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
          <select
            aria-label={t('common.branch')}
            value={activeBranchId}
            onChange={(e) => handleSelectBranch(e.target.value)}
            className="px-2 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
          >
            {branches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name}
              </option>
            ))}
          </select>
        </div>

        {/* Page Viewport */}
        <main className="flex-1 p-4 pb-24 md:p-6 md:pb-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (4 role-relevant tabs + Plus button with 3 horizontal bars) */}
      <nav
        aria-label="Navigation mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center px-1 no-print"
      >
        {mobileBottomTabs.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.path === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(item.path);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md transition-colors ${
                isActive
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] leading-tight truncate max-w-full">
                {item.fallbackLabel}
              </span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Ouvrir tout le menu"
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-md transition-colors ${
            mobileMenuOpen
              ? 'text-blue-600 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] leading-tight">Plus</span>
        </button>
      </nav>

      {/* Global Search Modal (Ctrl+K) across modules, products, sales, customers */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-slate-950/60 p-4"
          onClick={() => setSearchOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t('common.search')}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-w-xl w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder={t('common.globalSearchPlaceholder')}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchResults.modules.length > 0 && (
                <div className="p-2">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                    Modules
                  </div>
                  {searchResults.modules.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => {
                          navigate(item.path);
                          setSearchOpen(false);
                          setGlobalQuery('');
                        }}
                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-md text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Icon className="w-4 h-4 text-slate-400" />
                        <span className="font-medium text-slate-800 dark:text-slate-100">
                          {t(item.labelKey)}
                        </span>
                        <span className="ml-auto font-mono text-[11px] text-slate-400">
                          {item.path}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {searchResults.products.length > 0 && (
                <div className="p-2">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                    {t('nav.products')}
                  </div>
                  {searchResults.products.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        navigate(`/products/${p.id}`);
                        setSearchOpen(false);
                        setGlobalQuery('');
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <div className="truncate">
                        <span className="font-medium text-slate-800 dark:text-slate-100">{p.name}</span>
                        <span className="ml-2 font-mono text-slate-400">{p.sku}</span>
                      </div>
                      <span className="font-mono font-semibold text-blue-600 shrink-0">
                        {formatMoney(p.basePrice, p.currency, language)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.sales.length > 0 && (
                <div className="p-2">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                    {t('nav.sales')}
                  </div>
                  {searchResults.sales.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        navigate(`/sales/${s.id}`);
                        setSearchOpen(false);
                        setGlobalQuery('');
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <div>
                        <span className="font-mono font-semibold text-blue-600">{s.receiptNumber}</span>
                        <span className="ml-2 text-slate-600 dark:text-slate-400">{s.customerName}</span>
                      </div>
                      <span className="font-mono font-semibold shrink-0">
                        {formatMoney(s.grandTotal, s.currency, language)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.customers.length > 0 && (
                <div className="p-2">
                  <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                    {t('nav.customers')}
                  </div>
                  {searchResults.customers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        navigate(`/customers/${c.id}`);
                        setSearchOpen(false);
                        setGlobalQuery('');
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-100">{c.name}</span>
                      <span className="font-mono text-slate-400">{c.code}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Logout Confirmation Modal */}
      <ModalShell
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title="Confirmer la déconnexion"
        subtitle={`Session active : ${currentUser.fullName} (${currentUser.roleName})`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Voulez-vous vraiment fermer votre session de travail ? Vous devrez vous authentifier à nouveau pour accéder au terminal POS et aux données de la société.
          </p>
          {pendingOutboxCount > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-xs text-amber-800 dark:text-amber-300">
              Attention : <strong>{pendingOutboxCount}</strong> événement(s) local(aux) sont encore en attente de synchronisation dans l’Outbox.
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(false)}
              className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => {
                setLogoutConfirmOpen(false);
                logout();
                navigate('/login');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Se déconnecter
            </button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title={t('auth.profile')}
        subtitle={`${currentUser.email} · ${currentUser.roleName}`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setProfileErr(null);
            setProfileSaving(true);
            try {
              const updated = await apiClient.updateOwnProfile({
                fullName: profileFullName,
                avatarUrl: profileAvatarUrl,
              });
              await queryClient.invalidateQueries({ queryKey: ['users', activeOrganizationId] });
              notifySuccess('Profil mis à jour', updated.fullName);
              setProfileModalOpen(false);
            } catch (error) {
              const msg = (error as ApiError).message || 'Erreur lors de la mise à jour du profil.';
              setProfileErr(msg);
              notifyError('Mise à jour refusée', msg);
            } finally {
              setProfileSaving(false);
            }
          }}
          className="space-y-4"
        >
          {profileErr && (
            <div className="p-2.5 text-xs bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded">
              {profileErr}
            </div>
          )}

          <ImageUploadField
            label="Photo de profil"
            value={profileAvatarUrl}
            onChange={setProfileAvatarUrl}
            shape="circle"
            fallbackText={profileFullName || currentUser.fullName}
          />

          <div>
            <label className="block text-xs font-medium mb-1">Nom complet *</label>
            <input
              type="text"
              required
              value={profileFullName}
              onChange={(e) => setProfileFullName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-950 p-3 rounded-md border border-slate-200 dark:border-slate-800">
            <div>
              <span className="text-slate-500 block">E-mail</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 truncate block">
                {currentUser.email}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Rôle actif</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
                {currentUser.roleName}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setProfileModalOpen(false)}
              className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={profileSaving}
              className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60"
            >
              {profileSaving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <CreateOrganizationModal
        open={createOrgOpen}
        onClose={() => setCreateOrgOpen(false)}
      />
      <ToastHost />
    </div>
  );
}

import { create } from 'zustand';
import {
  DEMO_BRANCHES,
  DEMO_ORGANIZATIONS,
  DEMO_REGISTERS,
  DEMO_USERS,
  ROLE_PERMISSION_MAP,
} from '@/src/data/demoSeed';
import { setAppLanguage } from '@/src/i18n';
import type {
  ApiMode,
  CurrencyCode,
  PermissionCode,
  RoleCode,
  SupportedLanguage,
  User,
} from '@/src/types/domain';

interface AppState {
  isAuthenticated: boolean;
  currentUser: User;
  activeOrganizationId: string;
  activeBranchId: string;
  activeRegisterId: string;
  reportingCurrency: CurrencyCode;
  language: SupportedLanguage;
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;

  // Connectivity & Backend Configuration
  apiMode: ApiMode;
  djangoApiUrl: string;
  edgeApiUrl: string;
  authToken: string | null;
  isOnline: boolean;
  edgeConnected: boolean;
  simulatedOffline: boolean;
  pendingOutboxCount: number;
  lastSyncAt: string | null;

  // Actions
  login: (user?: User, token?: string | null) => void;
  logout: () => void;
  switchRolePreview: (role: RoleCode) => void;
  setOrganization: (
    orgId: string,
    context?: { branchId?: string; registerId?: string; baseCurrency?: CurrencyCode }
  ) => void;
  setBranch: (branchId: string, registerId?: string) => void;
  setRegister: (registerId: string) => void;
  setReportingCurrency: (currency: CurrencyCode) => void;
  setLanguage: (lang: SupportedLanguage) => void;
  toggleTheme: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setMobileMenuOpen: (open: boolean) => void;
  setSimulatedOffline: (offline: boolean) => void;
  setApiConfig: (config: { apiMode: ApiMode; djangoApiUrl: string; edgeApiUrl: string }) => void;
  setPendingOutboxCount: (count: number) => void;
  setLastSyncAt: (iso: string) => void;
  hasPermission: (perm: PermissionCode) => boolean;
}

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('pos_enterprise_theme') : null;
    if (saved === 'dark') {
      if (typeof document !== 'undefined') {
        document.documentElement.classList.add('dark');
      }
      return 'dark';
    }
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('dark');
  }
  return 'light';
}

function getInitialLang(): SupportedLanguage {
  try {
    const saved = localStorage.getItem('pos_enterprise_lang') as SupportedLanguage | null;
    if (saved && ['fr', 'ht', 'es', 'en'].includes(saved)) return saved;
  } catch {
    // ignore
  }
  return 'fr';
}

function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  isAuthenticated: true, // Opens directly into operational workspace; logout leads to full Login screen
  currentUser: DEMO_USERS[0],
  activeOrganizationId: DEMO_ORGANIZATIONS[0].id,
  activeBranchId: DEMO_BRANCHES[0].id,
  activeRegisterId: DEMO_REGISTERS[0].id,
  reportingCurrency: DEMO_ORGANIZATIONS[0].baseCurrency,
  language: getInitialLang(),
  theme: getInitialTheme(),
  sidebarCollapsed: false,
  mobileMenuOpen: false,

  apiMode: (import.meta.env?.VITE_API_MODE as ApiMode) || 'demo',
  djangoApiUrl: import.meta.env?.VITE_DJANGO_API_URL || 'https://api.pos-enterprise.local/api/v1',
  edgeApiUrl: import.meta.env?.VITE_EDGE_API_URL || 'http://localhost:8080/api/v1',
  authToken: null,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  edgeConnected: true,
  simulatedOffline: false,
  pendingOutboxCount: 1,
  lastSyncAt: '2026-12-14T15:58:00Z',

  login: (user, token = null) =>
    set((state) => ({
      isAuthenticated: true,
      currentUser: user || state.currentUser,
      authToken: token,
    })),

  logout: () => set({ isAuthenticated: false, authToken: null }),

  switchRolePreview: (role) =>
    set((state) => {
      if (state.apiMode !== 'demo') {
        return state;
      }
      const roleLabels: Record<RoleCode, string> = {
        SUPER_ADMIN: 'Super Administrateur',
        COMPANY_ADMIN: 'Administrateur Société',
        BRANCH_MANAGER: 'Directeur de Succursale',
        SALES_MANAGER: 'Responsable Ventes',
        CASHIER: 'Caissier',
        INVENTORY_MANAGER: 'Responsable Stock',
        PURCHASING_MANAGER: 'Responsable Achats',
        ACCOUNTANT: 'Comptable',
        AUDITOR: 'Auditeur Interne',
      };
      return {
        currentUser: {
          ...state.currentUser,
          roleCode: role,
          roleName: roleLabels[role],
          permissions: ROLE_PERMISSION_MAP[role],
        },
      };
    }),

  setOrganization: (orgId, context) =>
    set((state) => {
      const seedOrg = DEMO_ORGANIZATIONS.find((o) => o.id === orgId);
      const seedBranches = DEMO_BRANCHES.filter((b) => b.organizationId === orgId);
      const firstSeedBranch = seedBranches[0];
      const nextBranchId = context?.branchId ?? firstSeedBranch?.id ?? '';
      const firstSeedReg = DEMO_REGISTERS.find((r) => r.branchId === nextBranchId);
      const nextRegisterId = context?.registerId ?? firstSeedReg?.id ?? '';
      const nextCurrency = context?.baseCurrency || seedOrg?.baseCurrency || state.reportingCurrency;
      return {
        activeOrganizationId: orgId,
        activeBranchId: nextBranchId,
        activeRegisterId: nextRegisterId,
        reportingCurrency: nextCurrency,
        currentUser: {
          ...state.currentUser,
          organizationId: orgId,
          branchIds:
            seedBranches.length > 0
              ? seedBranches.map((b) => b.id)
              : nextBranchId
                ? [nextBranchId]
                : [],
          defaultBranchId: nextBranchId || state.currentUser.defaultBranchId,
        },
      };
    }),

  setBranch: (branchId, registerId) =>
    set(() => {
      const firstReg = DEMO_REGISTERS.find((r) => r.branchId === branchId);
      return {
        activeBranchId: branchId,
        activeRegisterId: registerId ?? firstReg?.id ?? '',
      };
    }),

  setRegister: (registerId) => set({ activeRegisterId: registerId }),

  setReportingCurrency: (currency) => set({ reportingCurrency: currency }),

  setLanguage: (lang) => {
    setAppLanguage(lang);
    set({ language: lang });
  },

  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'light' ? 'dark' : 'light';
      if (typeof document !== 'undefined') {
        if (next === 'dark') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      }
      try {
        localStorage.setItem('pos_enterprise_theme', next);
      } catch {
        // ignore
      }
      return { theme: next };
    }),

  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),

  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),

  setSimulatedOffline: (offline) =>
    set({
      simulatedOffline: offline,
      isOnline: !offline,
    }),

  setApiConfig: (config) =>
    set((state) => ({
      apiMode: config.apiMode,
      djangoApiUrl: isValidHttpUrl(config.djangoApiUrl)
        ? config.djangoApiUrl.trim().replace(/\/+$/, '')
        : state.djangoApiUrl,
      edgeApiUrl: isValidHttpUrl(config.edgeApiUrl)
        ? config.edgeApiUrl.trim().replace(/\/+$/, '')
        : state.edgeApiUrl,
    })),

  setPendingOutboxCount: (count) =>
    set((state) => (state.pendingOutboxCount === count ? state : { pendingOutboxCount: count })),

  setLastSyncAt: (iso) => set({ lastSyncAt: iso }),

  hasPermission: (perm) => get().currentUser.permissions.includes(perm),
}));

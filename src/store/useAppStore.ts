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
  updateCurrentUser: (user: User) => void;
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

const SESSION_STORAGE_KEY = 'pos_enterprise_session_v1';

interface PersistedSessionSlice {
  isAuthenticated?: boolean;
  currentUser?: User;
  activeOrganizationId?: string;
  activeBranchId?: string;
  activeRegisterId?: string;
  reportingCurrency?: CurrencyCode;
  apiMode?: ApiMode;
  djangoApiUrl?: string;
  edgeApiUrl?: string;
  authToken?: string | null;
  simulatedOffline?: boolean;
  lastSyncAt?: string | null;
}

function loadPersistedSession(): PersistedSessionSlice {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedSessionSlice;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePersistedSession(state: AppState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload: PersistedSessionSlice = {
      isAuthenticated: state.isAuthenticated,
      currentUser: state.currentUser,
      activeOrganizationId: state.activeOrganizationId,
      activeBranchId: state.activeBranchId,
      activeRegisterId: state.activeRegisterId,
      reportingCurrency: state.reportingCurrency,
      apiMode: state.apiMode,
      djangoApiUrl: state.djangoApiUrl,
      edgeApiUrl: state.edgeApiUrl,
      authToken: state.authToken,
      simulatedOffline: state.simulatedOffline,
      lastSyncAt: state.lastSyncAt,
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

const persisted = loadPersistedSession();
const initialSimOffline = Boolean(persisted.simulatedOffline);
const initialBrowserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

export const useAppStore = create<AppState>((set, get) => ({
  isAuthenticated: persisted.isAuthenticated ?? true, // Opens directly into operational workspace; logout leads to full Login screen
  currentUser: persisted.currentUser ?? DEMO_USERS[0],
  activeOrganizationId: persisted.activeOrganizationId ?? DEMO_ORGANIZATIONS[0].id,
  activeBranchId: persisted.activeBranchId ?? DEMO_BRANCHES[0].id,
  activeRegisterId: persisted.activeRegisterId ?? DEMO_REGISTERS[0].id,
  reportingCurrency: persisted.reportingCurrency ?? DEMO_ORGANIZATIONS[0].baseCurrency,
  language: getInitialLang(),
  theme: getInitialTheme(),
  sidebarCollapsed: false,
  mobileMenuOpen: false,

  apiMode: persisted.apiMode ?? ((import.meta.env?.VITE_API_MODE as ApiMode) || 'demo'),
  djangoApiUrl:
    persisted.djangoApiUrl && isValidHttpUrl(persisted.djangoApiUrl)
      ? persisted.djangoApiUrl
      : import.meta.env?.VITE_DJANGO_API_URL || 'https://api.pos-enterprise.local/api/v1',
  edgeApiUrl:
    persisted.edgeApiUrl && isValidHttpUrl(persisted.edgeApiUrl)
      ? persisted.edgeApiUrl
      : import.meta.env?.VITE_EDGE_API_URL || 'http://localhost:8080/api/v1',
  authToken: persisted.authToken !== undefined ? persisted.authToken : null,
  isOnline: !initialSimOffline && initialBrowserOnline,
  edgeConnected: true,
  simulatedOffline: initialSimOffline,
  pendingOutboxCount: 1,
  lastSyncAt: persisted.lastSyncAt !== undefined ? persisted.lastSyncAt : '2026-12-14T15:58:00Z',

  login: (user, token = null) =>
    set((state) => {
      const next = {
        ...state,
        isAuthenticated: true,
        currentUser: user || state.currentUser,
        authToken: token,
      };
      savePersistedSession(next);
      return {
        isAuthenticated: next.isAuthenticated,
        currentUser: next.currentUser,
        authToken: next.authToken,
      };
    }),

  updateCurrentUser: (user) =>
    set((state) => {
      const next = { ...state, currentUser: user };
      savePersistedSession(next);
      return { currentUser: user };
    }),

  logout: () =>
    set((state) => {
      const next = { ...state, isAuthenticated: false, authToken: null };
      savePersistedSession(next);
      return { isAuthenticated: false, authToken: null };
    }),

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
      const updatedUser: User = {
        ...state.currentUser,
        roleCode: role,
        roleName: roleLabels[role],
        permissions: ROLE_PERMISSION_MAP[role],
      };
      savePersistedSession({ ...state, currentUser: updatedUser });
      return { currentUser: updatedUser };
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
      const nextPatch = {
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
      savePersistedSession({ ...state, ...nextPatch });
      return nextPatch;
    }),

  setBranch: (branchId, registerId) =>
    set((state) => {
      const firstReg = DEMO_REGISTERS.find((r) => r.branchId === branchId);
      const nextPatch = {
        activeBranchId: branchId,
        activeRegisterId: registerId ?? firstReg?.id ?? '',
      };
      savePersistedSession({ ...state, ...nextPatch });
      return nextPatch;
    }),

  setRegister: (registerId) =>
    set((state) => {
      savePersistedSession({ ...state, activeRegisterId: registerId });
      return { activeRegisterId: registerId };
    }),

  setReportingCurrency: (currency) =>
    set((state) => {
      savePersistedSession({ ...state, reportingCurrency: currency });
      return { reportingCurrency: currency };
    }),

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
    set((state) => {
      const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      const nextPatch = {
        simulatedOffline: offline,
        isOnline: !offline && browserOnline,
      };
      savePersistedSession({ ...state, ...nextPatch });
      return nextPatch;
    }),

  setApiConfig: (config) =>
    set((state) => {
      const nextPatch = {
        apiMode: config.apiMode,
        djangoApiUrl: isValidHttpUrl(config.djangoApiUrl)
          ? config.djangoApiUrl.trim().replace(/\/+$/, '')
          : state.djangoApiUrl,
        edgeApiUrl: isValidHttpUrl(config.edgeApiUrl)
          ? config.edgeApiUrl.trim().replace(/\/+$/, '')
          : state.edgeApiUrl,
      };
      savePersistedSession({ ...state, ...nextPatch });
      return nextPatch;
    }),

  setPendingOutboxCount: (count) =>
    set((state) => (state.pendingOutboxCount === count ? state : { pendingOutboxCount: count })),

  setLastSyncAt: (iso) =>
    set((state) => {
      savePersistedSession({ ...state, lastSyncAt: iso });
      return { lastSyncAt: iso };
    }),

  hasPermission: (perm) => get().currentUser.permissions.includes(perm),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    const st = useAppStore.getState();
    useAppStore.setState({ isOnline: !st.simulatedOffline });
  });
  window.addEventListener('offline', () => {
    useAppStore.setState({ isOnline: false });
  });
}

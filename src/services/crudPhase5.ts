import { ROLE_PERMISSION_MAP } from '@/src/data/demoSeed';
import {
  type ApiError,
  createUuid,
  djangoFetch,
  getDemoDb,
  isStrictFiniteNumeric,
  pushAuditLog,
  requireTenantAndPermission,
} from '@/src/services/apiCore';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  Branch,
  Organization,
  PermissionCode,
  RoleCode,
  RoleDefinition,
  User,
} from '@/src/types/domain';
import { sanitizeImageUri } from '@/src/utils/imageUpload';
import { toDecimal } from '@/src/utils/money';

export const crudPhase5 = {
  // ===== M. ORGANIZATIONS & BRANCHES =====
  async updateOrganization(input: {
    organizationId: string;
    name?: string;
    legalName?: string;
    taxId?: string;
    address?: string;
    phone?: string;
    email?: string;
    logoUrl?: string | null;
    defaultTaxRate?: string;
    isActive?: boolean;
  }): Promise<Organization> {
    const state = useAppStore.getState();
    const cleanedLogo =
      input.logoUrl === undefined ? undefined : sanitizeImageUri(input.logoUrl);
    if (state.apiMode !== 'demo') {
      return djangoFetch<Organization>(`/organizations/${encodeURIComponent(input.organizationId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(
          input.logoUrl === undefined ? input : { ...input, logoUrl: cleanedLogo || '' }
        ),
      });
    }
    if (state.currentUser.roleCode !== 'SUPER_ADMIN') {
      requireTenantAndPermission(input.organizationId, 'settings.manage');
    } else if (!state.hasPermission('settings.manage')) {
      throw { code: 'FORBIDDEN', message: 'Permission settings.manage requise.', status: 403 } satisfies ApiError;
    }

    const db = getDemoDb();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    if (!org) {
      throw { code: 'NOT_FOUND', message: 'Entreprise introuvable.', status: 404 } satisfies ApiError;
    }
    if (input.name !== undefined && !input.name.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom commercial requis.', status: 400 } satisfies ApiError;
    }
    if (
      input.defaultTaxRate !== undefined &&
      (!isStrictFiniteNumeric(input.defaultTaxRate) ||
        toDecimal(input.defaultTaxRate).lt(0) ||
        toDecimal(input.defaultTaxRate).gt(50))
    ) {
      throw { code: 'INVALID_TAX', message: 'Taux de taxe invalide (0% à 50%).', status: 400 } satisfies ApiError;
    }
    if (input.isActive === false && input.organizationId === state.activeOrganizationId) {
      throw {
        code: 'ACTIVE_TENANT',
        message: 'Impossible de désactiver la société actuellement sélectionnée.',
        status: 409,
      } satisfies ApiError;
    }

    const prev = `${org.name} (TCA ${org.defaultTaxRate}%)`;
    if (input.name !== undefined) org.name = input.name.trim();
    if (input.legalName !== undefined) org.legalName = input.legalName.trim() || org.name;
    if (input.taxId !== undefined) org.taxId = input.taxId.trim();
    if (input.address !== undefined) org.address = input.address.trim();
    if (input.phone !== undefined) org.phone = input.phone.trim();
    if (input.email !== undefined) org.email = input.email.trim();
    if (input.logoUrl !== undefined) org.logoUrl = cleanedLogo;
    if (input.defaultTaxRate !== undefined) org.defaultTaxRate = toDecimal(input.defaultTaxRate).toFixed(2);
    if (input.isActive !== undefined) org.isActive = input.isActive;

    pushAuditLog({
      organizationId: org.id,
      action: 'ORGANIZATION_UPDATED',
      entity: 'Organization',
      entityId: org.code,
      previousState: prev,
      newState: `${org.name} (TCA ${org.defaultTaxRate}%, active=${org.isActive})`,
    });
    return { ...org };
  },

  async updateBranch(input: {
    organizationId: string;
    branchId: string;
    name?: string;
    city?: string;
    address?: string;
    phone?: string;
    managerName?: string;
    isActive?: boolean;
  }): Promise<Branch> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Branch>(`/branches/${encodeURIComponent(input.branchId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'admin.branches');
    const db = getDemoDb();
    const branch = db.branches.find((b) => b.id === input.branchId && b.organizationId === input.organizationId);
    if (!branch) {
      throw { code: 'NOT_FOUND', message: 'Succursale introuvable.', status: 404 } satisfies ApiError;
    }

    if (input.isActive === false) {
      if (branch.isMain) {
        throw {
          code: 'MAIN_BRANCH_LOCKED',
          message: 'Impossible d’archiver la succursale principale (siège).',
          status: 409,
        } satisfies ApiError;
      }
      const hasOpenSession = db.cashSessions.some(
        (s) => s.organizationId === input.organizationId && s.branchId === branch.id && s.status === 'OPEN'
      );
      if (hasOpenSession) {
        throw {
          code: 'OPEN_SESSION_PRESENT',
          message: 'Clôturez les sessions de caisse ouvertes avant d’archiver cette succursale.',
          status: 409,
        } satisfies ApiError;
      }
      const branchWhIds = new Set(
        db.warehouses
          .filter((w) => w.organizationId === input.organizationId && w.branchId === branch.id)
          .map((w) => w.id)
      );
      const hasStock = db.stockBalances.some(
        (sb) => sb.organizationId === input.organizationId && branchWhIds.has(sb.warehouseId) && sb.quantityOnHand > 0
      );
      if (hasStock) {
        throw {
          code: 'STOCK_PRESENT',
          message: 'Transférez le stock restant de cette succursale avant archivage.',
          status: 409,
        } satisfies ApiError;
      }
    }

    if (input.name !== undefined && !input.name.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom de succursale requis.', status: 400 } satisfies ApiError;
    }
    if (input.city !== undefined && !input.city.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Ville requise.', status: 400 } satisfies ApiError;
    }

    const prev = `${branch.name} (active=${branch.isActive})`;
    if (input.name !== undefined) branch.name = input.name.trim();
    if (input.city !== undefined) branch.city = input.city.trim();
    if (input.address !== undefined) branch.address = input.address.trim();
    if (input.phone !== undefined) branch.phone = input.phone.trim();
    if (input.managerName !== undefined) branch.managerName = input.managerName.trim();
    if (input.isActive !== undefined) branch.isActive = input.isActive;

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: branch.id,
      branchName: branch.name,
      action: 'BRANCH_UPDATED',
      entity: 'Branch',
      entityId: branch.code,
      previousState: prev,
      newState: `${branch.name} (active=${branch.isActive})`,
    });
    return { ...branch };
  },

  // ===== N. USERS & CUSTOM ROLES =====
  async updateUser(input: {
    organizationId: string;
    userId: string;
    fullName?: string;
    email?: string;
    roleCode?: string;
    branchIds?: string[];
    defaultBranchId?: string;
    mfaEnabled?: boolean;
    avatarUrl?: string | null;
    isActive?: boolean;
  }): Promise<User> {
    const state = useAppStore.getState();
    const cleanedAvatar =
      input.avatarUrl === undefined ? undefined : sanitizeImageUri(input.avatarUrl);
    if (state.apiMode !== 'demo') {
      return djangoFetch<User>(`/users/${encodeURIComponent(input.userId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(
          input.avatarUrl === undefined ? input : { ...input, avatarUrl: cleanedAvatar || '' }
        ),
      });
    }
    requireTenantAndPermission(input.organizationId, 'admin.users');
    const db = getDemoDb();
    const target = db.users.find((u) => u.id === input.userId && u.organizationId === input.organizationId);
    if (!target) {
      throw { code: 'NOT_FOUND', message: 'Utilisateur introuvable.', status: 404 } satisfies ApiError;
    }

    if (input.isActive === false && target.id === state.currentUser.id) {
      throw { code: 'SELF_LOCKOUT', message: 'Vous ne pouvez pas désactiver votre propre compte.', status: 400 } satisfies ApiError;
    }

    if (input.fullName !== undefined) {
      if (!input.fullName.trim()) {
        throw { code: 'VALIDATION_ERROR', message: 'Nom complet requis.', status: 400 } satisfies ApiError;
      }
      target.fullName = input.fullName.trim();
    }

    if (input.email !== undefined) {
      const nextEmail = input.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        throw { code: 'VALIDATION_ERROR', message: 'Adresse e-mail invalide.', status: 400 } satisfies ApiError;
      }
      if (db.users.some((u) => u.id !== target.id && u.email.toLowerCase() === nextEmail)) {
        throw { code: 'DUPLICATE_EMAIL', message: `L’adresse "${nextEmail}" est déjà utilisée.`, status: 409 } satisfies ApiError;
      }
      target.email = nextEmail;
    }

    if (input.roleCode !== undefined) {
      const nextRole = input.roleCode.trim().toUpperCase();
      if (nextRole === 'SUPER_ADMIN' && state.currentUser.roleCode !== 'SUPER_ADMIN') {
        throw {
          code: 'FORBIDDEN',
          message: 'Élévation vers Super Administrateur réservée au Super Admin.',
          status: 403,
        } satisfies ApiError;
      }
      const customRole = db.roleDefinitions.find(
        (r) => r.code.toUpperCase() === nextRole && (!r.organizationId || r.organizationId === input.organizationId)
      );
      if (customRole) {
        target.roleCode = customRole.code;
        target.roleName = customRole.name;
        target.permissions = [...customRole.permissions];
      } else if (nextRole in ROLE_PERMISSION_MAP) {
        target.roleCode = nextRole as RoleCode;
        target.permissions = [...ROLE_PERMISSION_MAP[nextRole as RoleCode]];
      } else {
        throw { code: 'INVALID_ROLE', message: 'Rôle RBAC inconnu.', status: 400 } satisfies ApiError;
      }
    }

    if (input.branchIds !== undefined) {
      const orgBranchIds = new Set(db.branches.filter((b) => b.organizationId === input.organizationId).map((b) => b.id));
      const valid = input.branchIds.filter((id) => orgBranchIds.has(id));
      if (valid.length === 0) {
        throw { code: 'VALIDATION_ERROR', message: 'Sélectionnez au moins une succursale.', status: 400 } satisfies ApiError;
      }
      target.branchIds = valid;
      if (input.defaultBranchId && valid.includes(input.defaultBranchId)) {
        target.defaultBranchId = input.defaultBranchId;
      } else if (!valid.includes(target.defaultBranchId)) {
        target.defaultBranchId = valid[0];
      }
    } else if (input.defaultBranchId && target.branchIds.includes(input.defaultBranchId)) {
      target.defaultBranchId = input.defaultBranchId;
    }

    if (input.mfaEnabled !== undefined) target.mfaEnabled = input.mfaEnabled;
    if (input.avatarUrl !== undefined) target.avatarUrl = cleanedAvatar;
    if (input.isActive !== undefined) target.isActive = input.isActive;

    if (target.id === state.currentUser.id) {
      useAppStore.getState().updateCurrentUser({ ...target });
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'USER_UPDATED',
      entity: 'User',
      entityId: target.email,
      newState: `${target.fullName} · ${target.roleCode} · active=${target.isActive}`,
    });
    return { ...target };
  },

  async getRoleDefinitions(organizationId: string): Promise<RoleDefinition[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<RoleDefinition[]>(`/roles/?organization=${encodeURIComponent(organizationId)}`);
    }
    requireTenantAndPermission(organizationId, 'admin.users');
    return getDemoDb().roleDefinitions.filter(
      (r) => !r.organizationId || r.organizationId === organizationId
    );
  },

  async createRoleDefinition(input: {
    organizationId: string;
    code: string;
    name: string;
    description?: string;
    permissions: PermissionCode[];
  }): Promise<RoleDefinition> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<RoleDefinition>('/roles/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'admin.users');
    const code = input.code.trim().toUpperCase().replace(/\s+/g, '_');
    const name = input.name.trim();
    if (!code || !name || !Array.isArray(input.permissions) || input.permissions.length === 0) {
      throw {
        code: 'VALIDATION_ERROR',
        message: 'Code, libellé et au moins une permission requis.',
        status: 400,
      } satisfies ApiError;
    }
    const db = getDemoDb();
    if (
      db.roleDefinitions.some(
        (r) => r.code.toUpperCase() === code && (!r.organizationId || r.organizationId === input.organizationId)
      )
    ) {
      throw { code: 'DUPLICATE_ROLE', message: `Le rôle "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const created: RoleDefinition = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      description: input.description?.trim() || undefined,
      permissions: Array.from(new Set(input.permissions)),
      isSystem: false,
      isActive: true,
    };
    db.roleDefinitions.push(created);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ROLE_CREATED',
      entity: 'RoleDefinition',
      entityId: created.code,
      newState: `${created.name} (${created.permissions.length} perms)`,
    });
    return { ...created };
  },

  async updateRoleDefinition(input: {
    organizationId: string;
    roleId: string;
    name?: string;
    description?: string;
    permissions?: PermissionCode[];
  }): Promise<RoleDefinition> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<RoleDefinition>(`/roles/${encodeURIComponent(input.roleId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'admin.users');
    const db = getDemoDb();
    const role = db.roleDefinitions.find(
      (r) => r.id === input.roleId && (!r.organizationId || r.organizationId === input.organizationId)
    );
    if (!role) {
      throw { code: 'NOT_FOUND', message: 'Rôle introuvable.', status: 404 } satisfies ApiError;
    }
    if (role.code === 'SUPER_ADMIN' && state.currentUser.roleCode !== 'SUPER_ADMIN') {
      throw { code: 'FORBIDDEN', message: 'Seul un Super Admin peut modifier ce rôle.', status: 403 } satisfies ApiError;
    }
    if (input.permissions && input.permissions.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Au moins une permission est requise.', status: 400 } satisfies ApiError;
    }

    if (input.name !== undefined && input.name.trim()) role.name = input.name.trim();
    if (input.description !== undefined) role.description = input.description.trim() || undefined;
    if (input.permissions !== undefined) {
      role.permissions = Array.from(new Set(input.permissions));
      // Propagate updated permissions to users assigned to this role in the active org
      db.users.forEach((u) => {
        if (u.organizationId === input.organizationId && u.roleCode === role.code) {
          u.permissions = [...role.permissions];
          u.roleName = role.name;
          if (u.id === state.currentUser.id) {
            useAppStore.setState({ currentUser: { ...u } });
          }
        }
      });
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ROLE_UPDATED',
      entity: 'RoleDefinition',
      entityId: role.code,
      newState: `${role.name} (${role.permissions.length} perms)`,
    });
    return { ...role };
  },

  async deleteRoleDefinition(input: { organizationId: string; roleId: string }): Promise<void> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch<void>(`/roles/${encodeURIComponent(input.roleId)}/?organization=${encodeURIComponent(input.organizationId)}`, {
        method: 'DELETE',
      });
      return;
    }
    requireTenantAndPermission(input.organizationId, 'admin.users');
    const db = getDemoDb();
    const idx = db.roleDefinitions.findIndex(
      (r) => r.id === input.roleId && r.organizationId === input.organizationId
    );
    if (idx === -1) {
      throw { code: 'NOT_FOUND', message: 'Rôle personnalisé introuvable.', status: 404 } satisfies ApiError;
    }
    const role = db.roleDefinitions[idx];
    if (role.isSystem) {
      throw { code: 'SYSTEM_ROLE_LOCKED', message: 'Un rôle système ne peut pas être supprimé.', status: 409 } satisfies ApiError;
    }
    const inUse = db.users.some((u) => u.organizationId === input.organizationId && u.roleCode === role.code);
    if (inUse) {
      throw {
        code: 'ROLE_IN_USE',
        message: 'Réaffectez les utilisateurs utilisant ce rôle avant de le supprimer.',
        status: 409,
      } satisfies ApiError;
    }
    db.roleDefinitions.splice(idx, 1);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ROLE_DELETED',
      entity: 'RoleDefinition',
      entityId: role.code,
      previousState: role.name,
    });
  },
};

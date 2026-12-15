import {
  type ApiError,
  djangoFetch,
  getDemoDb,
  pushAuditLog,
} from '@/src/services/apiCore';
import { useAppStore } from '@/src/store/useAppStore';
import type { NotificationPreference } from '@/src/types/domain';

function defaultNotificationPreferences(organizationId: string): NotificationPreference {
  return {
    organizationId,
    stockAlerts: true,
    syncAlerts: true,
    cashDiscrepancyAlerts: true,
    purchasingAlerts: true,
    securityAlerts: true,
    emailDigest: false,
  };
}

export const crudPhase6 = {
  async markAllNotificationsRead(organizationId: string): Promise<{ updatedCount: number }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<{ updatedCount: number }>('/notifications/read-all/', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      });
    }
    if (organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const db = getDemoDb();
    let updatedCount = 0;
    for (const n of db.notifications) {
      if (n.organizationId === organizationId && !n.read) {
        n.read = true;
        updatedCount += 1;
      }
    }
    if (updatedCount > 0) {
      pushAuditLog({
        organizationId,
        action: 'NOTIFICATIONS_MARKED_READ',
        entity: 'AppNotification',
        entityId: organizationId,
        newState: `${updatedCount} notification(s) marquée(s) lue(s)`,
      });
    }
    return { updatedCount };
  },

  async getNotificationPreferences(organizationId: string): Promise<NotificationPreference> {
    const state = useAppStore.getState();
    if (organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const db = getDemoDb();
    const existing = db.notificationPreferences.find((p) => p.organizationId === organizationId);
    if (existing) {
      return { ...existing };
    }
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`pos_notif_prefs_${organizationId}`);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<NotificationPreference>;
          const hydrated: NotificationPreference = {
            ...defaultNotificationPreferences(organizationId),
            ...parsed,
            organizationId,
          };
          db.notificationPreferences.push(hydrated);
          return { ...hydrated };
        }
      } catch {
        // Ignore malformed localStorage cache
      }
    }
    return defaultNotificationPreferences(organizationId);
  },

  async saveNotificationPreferences(input: NotificationPreference): Promise<NotificationPreference> {
    const state = useAppStore.getState();
    if (input.organizationId !== state.activeOrganizationId) {
      throw { code: 'TENANT_ERROR', message: 'Isolation multi-société violée.', status: 403 } satisfies ApiError;
    }
    const normalized: NotificationPreference = {
      organizationId: input.organizationId,
      stockAlerts: Boolean(input.stockAlerts),
      syncAlerts: Boolean(input.syncAlerts),
      cashDiscrepancyAlerts: Boolean(input.cashDiscrepancyAlerts),
      purchasingAlerts: Boolean(input.purchasingAlerts),
      securityAlerts: Boolean(input.securityAlerts),
      emailDigest: Boolean(input.emailDigest),
    };
    const db = getDemoDb();
    const idx = db.notificationPreferences.findIndex((p) => p.organizationId === input.organizationId);
    if (idx >= 0) {
      db.notificationPreferences[idx] = normalized;
    } else {
      db.notificationPreferences.push(normalized);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(`pos_notif_prefs_${input.organizationId}`, JSON.stringify(normalized));
      } catch {
        // Ignore storage quota errors
      }
    }
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'NOTIFICATION_PREFS_UPDATED',
      entity: 'NotificationPreference',
      entityId: input.organizationId,
      newState: `stock=${normalized.stockAlerts}, sync=${normalized.syncAlerts}, cash=${normalized.cashDiscrepancyAlerts}, email=${normalized.emailDigest}`,
    });
    return { ...normalized };
  },
};

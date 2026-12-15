import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { HeldSale, Product, Sale, SyncOutboxEvent } from '@/src/types/domain';
import { DEMO_OUTBOX_INITIAL } from '@/src/data/demoSeed';

interface OperationalCacheEntry {
  cacheKey: string;
  organizationId: string;
  entity: string;
  data: unknown[];
  updatedAt: string;
}

interface PosEnterpriseDB extends DBSchema {
  outbox: {
    key: string;
    value: SyncOutboxEvent;
    indexes: { 'by-org': string; 'by-status': string };
  };
  heldSales: {
    key: string;
    value: HeldSale;
    indexes: { 'by-org': string };
  };
  localSales: {
    key: string;
    value: Sale;
    indexes: { 'by-org': string };
  };
  cachedProducts: {
    key: string;
    value: Product;
    indexes: { 'by-org': string };
  };
  operationalCache: {
    key: string;
    value: OperationalCacheEntry;
    indexes: { 'by-org': string };
  };
}

const DB_NAME = 'pos_enterprise_offline_v1';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<PosEnterpriseDB>> | null = null;

async function getDb(): Promise<IDBPDatabase<PosEnterpriseDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PosEnterpriseDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('outbox')) {
          const outboxStore = db.createObjectStore('outbox', { keyPath: 'id' });
          outboxStore.createIndex('by-org', 'organizationId');
          outboxStore.createIndex('by-status', 'status');
        }
        if (!db.objectStoreNames.contains('heldSales')) {
          const heldStore = db.createObjectStore('heldSales', { keyPath: 'id' });
          heldStore.createIndex('by-org', 'organizationId');
        }
        if (!db.objectStoreNames.contains('localSales')) {
          const salesStore = db.createObjectStore('localSales', { keyPath: 'id' });
          salesStore.createIndex('by-org', 'organizationId');
        }
        if (!db.objectStoreNames.contains('cachedProducts')) {
          const prodStore = db.createObjectStore('cachedProducts', { keyPath: 'id' });
          prodStore.createIndex('by-org', 'organizationId');
        }
        if (!db.objectStoreNames.contains('operationalCache')) {
          const cacheStore = db.createObjectStore('operationalCache', { keyPath: 'cacheKey' });
          cacheStore.createIndex('by-org', 'organizationId');
        }
      },
    });
  }
  return dbPromise;
}

export const offlineDb = {
  async ensureSeeded(): Promise<void> {
    try {
      const db = await getDb();
      const existingOutbox = await db.getAll('outbox');
      if (existingOutbox.length === 0) {
        const tx = db.transaction('outbox', 'readwrite');
        for (const item of DEMO_OUTBOX_INITIAL) {
          await tx.store.put(item);
        }
        await tx.done;
      }
    } catch {
      // IndexedDB unavailable in restricted mode; gracefully degrade
    }
  },

  async getOutboxEvents(organizationId: string): Promise<SyncOutboxEvent[]> {
    try {
      const db = await getDb();
      const all = await db.getAllFromIndex('outbox', 'by-org', organizationId);
      return all.sort((a, b) => b.sequenceNumber - a.sequenceNumber);
    } catch {
      return [];
    }
  },

  async enqueueOutboxEvent(event: SyncOutboxEvent): Promise<void> {
    try {
      const db = await getDb();
      await db.put('outbox', event);
    } catch {
      // ignore
    }
  },

  async updateOutboxEvent(event: SyncOutboxEvent): Promise<void> {
    try {
      const db = await getDb();
      await db.put('outbox', event);
    } catch {
      // ignore
    }
  },

  async getHeldSales(organizationId: string): Promise<HeldSale[]> {
    try {
      const db = await getDb();
      return await db.getAllFromIndex('heldSales', 'by-org', organizationId);
    } catch {
      return [];
    }
  },

  async saveHeldSale(sale: HeldSale): Promise<void> {
    try {
      const db = await getDb();
      await db.put('heldSales', sale);
    } catch {
      // ignore
    }
  },

  async removeHeldSale(id: string): Promise<void> {
    try {
      const db = await getDb();
      await db.delete('heldSales', id);
    } catch {
      // ignore
    }
  },

  async saveLocalSale(sale: Sale): Promise<void> {
    try {
      const db = await getDb();
      await db.put('localSales', sale);
    } catch {
      // ignore
    }
  },

  async removeLocalSale(id: string): Promise<void> {
    try {
      const db = await getDb();
      await db.delete('localSales', id);
    } catch {
      // ignore
    }
  },

  async getLocalSales(organizationId: string): Promise<Sale[]> {
    try {
      const db = await getDb();
      return await db.getAllFromIndex('localSales', 'by-org', organizationId);
    } catch {
      return [];
    }
  },

  async cacheProducts(products: Product[]): Promise<void> {
    try {
      const db = await getDb();
      const tx = db.transaction('cachedProducts', 'readwrite');
      for (const p of products) {
        await tx.store.put(p);
      }
      await tx.done;
    } catch {
      // ignore
    }
  },

  async getCachedProducts(organizationId: string): Promise<Product[]> {
    try {
      const db = await getDb();
      return await db.getAllFromIndex('cachedProducts', 'by-org', organizationId);
    } catch {
      return [];
    }
  },

  async saveCache<T>(organizationId: string, entity: string, data: T[]): Promise<void> {
    try {
      const db = await getDb();
      await db.put('operationalCache', {
        cacheKey: `${organizationId}:${entity}`,
        organizationId,
        entity,
        data: data as unknown[],
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore
    }
  },

  async getCache<T>(organizationId: string, entity: string): Promise<T[] | null> {
    try {
      const db = await getDb();
      const entry = await db.get('operationalCache', `${organizationId}:${entity}`);
      return entry ? (entry.data as T[]) : null;
    } catch {
      return null;
    }
  },
};

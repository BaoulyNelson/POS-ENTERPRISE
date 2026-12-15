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
  CurrencyCode,
  InventoryCount,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseReturn,
  StockBalance,
  StockTransfer,
  StockTransferLine,
  Warehouse,
} from '@/src/types/domain';
import { addMoney, compareMoney, subMoney, toDecimal } from '@/src/utils/money';

function ensureStockBalance(
  organizationId: string,
  warehouse: Warehouse,
  productId: string
): StockBalance {
  const db = getDemoDb();
  let bal = db.stockBalances.find(
    (b) => b.organizationId === organizationId && b.warehouseId === warehouse.id && b.productId === productId
  );
  if (!bal) {
    bal = {
      id: createUuid(),
      organizationId,
      branchId: warehouse.branchId,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      productId,
      quantityOnHand: 0,
      quantityReserved: 0,
      quantityAvailable: 0,
      updatedAt: new Date().toISOString(),
    };
    db.stockBalances.unshift(bal);
  }
  return bal;
}

export const crudPhase2 = {
  // === MODULE E: WAREHOUSES CRUD ===
  async createWarehouse(input: {
    organizationId: string;
    branchId: string;
    code: string;
    name: string;
    type: Warehouse['type'];
  }): Promise<Warehouse> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Warehouse>('/warehouses/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'admin.branches');
    const db = getDemoDb();
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Code et nom d’entrepôt requis.', status: 400 } satisfies ApiError;
    }
    const branch = db.branches.find(
      (b) => b.id === input.branchId && b.organizationId === input.organizationId
    );
    if (!branch) {
      throw { code: 'NOT_FOUND', message: 'Succursale introuvable.', status: 404 } satisfies ApiError;
    }
    if (
      db.warehouses.some(
        (w) => w.organizationId === input.organizationId && w.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_CODE', message: `Le code entrepôt "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    const wh: Warehouse = {
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: branch.id,
      code,
      name,
      type: input.type,
      isActive: true,
    };
    db.warehouses.push(wh);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'WAREHOUSE_CREATED',
      entity: 'Warehouse',
      entityId: wh.code,
      newState: `${wh.name} (${wh.type})`,
    });
    return wh;
  },

  async updateWarehouse(input: {
    organizationId: string;
    warehouseId: string;
    name?: string;
    type?: Warehouse['type'];
    isActive?: boolean;
  }): Promise<Warehouse> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Warehouse>(`/warehouses/${encodeURIComponent(input.warehouseId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'admin.branches');
    const db = getDemoDb();
    const wh = db.warehouses.find(
      (w) => w.id === input.warehouseId && w.organizationId === input.organizationId
    );
    if (!wh) {
      throw { code: 'NOT_FOUND', message: 'Entrepôt introuvable.', status: 404 } satisfies ApiError;
    }

    if (input.isActive === false) {
      const hasStock = db.stockBalances.some(
        (b) => b.warehouseId === wh.id && b.organizationId === input.organizationId && b.quantityOnHand > 0
      );
      if (hasStock) {
        throw {
          code: 'STOCK_PRESENT',
          message: 'Impossible d’archiver un entrepôt contenant encore du stock physique. Transférez le stock d’abord.',
          status: 409,
        } satisfies ApiError;
      }
    }

    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (!trimmed) {
        throw { code: 'VALIDATION_ERROR', message: 'Nom d’entrepôt requis.', status: 400 } satisfies ApiError;
      }
      wh.name = trimmed;
      for (const b of db.stockBalances.filter((x) => x.warehouseId === wh.id)) {
        b.warehouseName = trimmed;
      }
    }
    if (input.type !== undefined) wh.type = input.type;
    if (input.isActive !== undefined) wh.isActive = Boolean(input.isActive);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'WAREHOUSE_UPDATED',
      entity: 'Warehouse',
      entityId: wh.code,
      newState: `${wh.name} · ${wh.type} · active=${wh.isActive}`,
    });
    return { ...wh };
  },

  // === MODULE E: STOCK RESERVATIONS & RELEASES ===
  async reserveStock(input: {
    organizationId: string;
    balanceId: string;
    quantity: number;
    reason: string;
  }): Promise<StockBalance> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<StockBalance>(`/stock-balances/${encodeURIComponent(input.balanceId)}/reserve/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'inventory.adjust');
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
      throw { code: 'INVALID_QTY', message: 'La quantité à réserver doit être un entier positif.', status: 400 } satisfies ApiError;
    }
    if (input.reason.trim().length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Motif de réservation requis (min 3 car.).', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const row = db.stockBalances.find(
      (b) => b.id === input.balanceId && b.organizationId === input.organizationId
    );
    if (!row) {
      throw { code: 'NOT_FOUND', message: 'Ligne de stock introuvable.', status: 404 } satisfies ApiError;
    }
    if (row.quantityAvailable < input.quantity) {
      throw {
        code: 'INSUFFICIENT_AVAILABLE',
        message: `Stock disponible insuffisant (${row.quantityAvailable} disponible(s)).`,
        status: 409,
      } satisfies ApiError;
    }

    const product = db.products.find((p) => p.id === row.productId)!;
    const nowIso = new Date().toISOString();
    row.quantityReserved += input.quantity;
    row.quantityAvailable = row.quantityOnHand - row.quantityReserved;
    row.updatedAt = nowIso;

    db.stockMovements.unshift({
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: row.branchId,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      productId: row.productId,
      productName: product.name,
      sku: product.sku,
      movementType: 'RESERVE',
      quantityDelta: 0,
      balanceAfter: row.quantityOnHand,
      unitCost: product.costPrice,
      currency: product.currency,
      referenceType: 'ADJUSTMENT',
      referenceCode: `RSV-${Date.now().toString().slice(-6)}`,
      reason: `Réservation (${input.quantity} u.) : ${input.reason.trim()}`,
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    });

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'STOCK_RESERVED',
      entity: 'StockBalance',
      entityId: product.sku,
      newState: `${input.quantity} réservé(s) à ${row.warehouseName} (dispo: ${row.quantityAvailable})`,
      reason: input.reason.trim(),
    });
    return { ...row };
  },

  async releaseStock(input: {
    organizationId: string;
    balanceId: string;
    quantity: number;
    reason: string;
  }): Promise<StockBalance> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<StockBalance>(`/stock-balances/${encodeURIComponent(input.balanceId)}/release/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'inventory.adjust');
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
      throw { code: 'INVALID_QTY', message: 'La quantité à libérer doit être un entier positif.', status: 400 } satisfies ApiError;
    }
    if (input.reason.trim().length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Motif de libération requis (min 3 car.).', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const row = db.stockBalances.find(
      (b) => b.id === input.balanceId && b.organizationId === input.organizationId
    );
    if (!row) {
      throw { code: 'NOT_FOUND', message: 'Ligne de stock introuvable.', status: 404 } satisfies ApiError;
    }
    if (row.quantityReserved < input.quantity) {
      throw {
        code: 'INVALID_RELEASE',
        message: `Impossible de libérer ${input.quantity} unité(s) : seulement ${row.quantityReserved} réservée(s).`,
        status: 409,
      } satisfies ApiError;
    }

    const product = db.products.find((p) => p.id === row.productId)!;
    const nowIso = new Date().toISOString();
    row.quantityReserved -= input.quantity;
    row.quantityAvailable = row.quantityOnHand - row.quantityReserved;
    row.updatedAt = nowIso;

    db.stockMovements.unshift({
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: row.branchId,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      productId: row.productId,
      productName: product.name,
      sku: product.sku,
      movementType: 'RELEASE',
      quantityDelta: 0,
      balanceAfter: row.quantityOnHand,
      unitCost: product.costPrice,
      currency: product.currency,
      referenceType: 'ADJUSTMENT',
      referenceCode: `REL-${Date.now().toString().slice(-6)}`,
      reason: `Libération (${input.quantity} u.) : ${input.reason.trim()}`,
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    });

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'STOCK_RELEASED',
      entity: 'StockBalance',
      entityId: product.sku,
      newState: `${input.quantity} libéré(s) à ${row.warehouseName} (dispo: ${row.quantityAvailable})`,
      reason: input.reason.trim(),
    });
    return { ...row };
  },

  // === MODULE E: STOCK TRANSFERS LIFECYCLE ===
  async createDetailedStockTransfer(input: {
    organizationId: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    lines: Array<{ productId: string; quantity: number }>;
    notes?: string;
    dispatchNow?: boolean;
  }): Promise<StockTransfer> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<StockTransfer>('/stock-transfers/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'inventory.transfer');
    const db = getDemoDb();
    const fromWh = db.warehouses.find(
      (w) => w.id === input.fromWarehouseId && w.organizationId === input.organizationId
    );
    const toWh = db.warehouses.find(
      (w) => w.id === input.toWarehouseId && w.organizationId === input.organizationId
    );
    if (!fromWh || !toWh) {
      throw { code: 'NOT_FOUND', message: 'Entrepôt source ou destination introuvable.', status: 404 } satisfies ApiError;
    }
    if (fromWh.id === toWh.id) {
      throw { code: 'SAME_WAREHOUSE', message: 'Les entrepôts source et destination doivent être distincts.', status: 400 } satisfies ApiError;
    }
    if (!input.lines || input.lines.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Ajoutez au moins un article à transférer.', status: 400 } satisfies ApiError;
    }

    const resolvedLines: StockTransferLine[] = [];
    for (const l of input.lines) {
      const qty = Number(l.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw { code: 'INVALID_QTY', message: 'Quantité invalide sur une ligne de transfert.', status: 400 } satisfies ApiError;
      }
      const prod = db.products.find((p) => p.id === l.productId && p.organizationId === input.organizationId);
      if (!prod) {
        throw { code: 'NOT_FOUND', message: 'Produit introuvable.', status: 404 } satisfies ApiError;
      }
      const srcBal = db.stockBalances.find(
        (b) => b.organizationId === input.organizationId && b.warehouseId === fromWh.id && b.productId === prod.id
      );
      if (!srcBal || srcBal.quantityAvailable < qty) {
        throw {
          code: 'INSUFFICIENT_STOCK',
          message: `Stock disponible insuffisant pour ${prod.name} dans ${fromWh.name} (dispo: ${srcBal?.quantityAvailable ?? 0}).`,
          status: 409,
        } satisfies ApiError;
      }
      resolvedLines.push({ productId: prod.id, sku: prod.sku, productName: prod.name, quantity: qty });
    }

    const totalUnits = resolvedLines.reduce((s, l) => s + l.quantity, 0);
    const nowIso = new Date().toISOString();
    const transferNumber = `TRF-${new Date().getFullYear()}-${String(db.transfers.length + 101).padStart(4, '0')}`;
    const dispatch = input.dispatchNow ?? true;

    const tr: StockTransfer = {
      id: createUuid(),
      transferNumber,
      organizationId: input.organizationId,
      fromWarehouseId: fromWh.id,
      fromWarehouseName: fromWh.name,
      toWarehouseId: toWh.id,
      toWarehouseName: toWh.name,
      itemsCount: resolvedLines.length,
      totalUnits,
      status: dispatch ? 'IN_TRANSIT' : 'DRAFT',
      lines: resolvedLines,
      notes: input.notes?.trim() || undefined,
      initiatedBy: state.currentUser.fullName,
      createdAt: nowIso,
    };

    if (dispatch) {
      for (const l of resolvedLines) {
        const srcBal = ensureStockBalance(input.organizationId, fromWh, l.productId);
        const prod = db.products.find((p) => p.id === l.productId)!;
        srcBal.quantityOnHand -= l.quantity;
        srcBal.quantityAvailable -= l.quantity;
        srcBal.updatedAt = nowIso;
        db.stockMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: fromWh.branchId,
          warehouseId: fromWh.id,
          warehouseName: fromWh.name,
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          movementType: 'TRANSFER_OUT',
          quantityDelta: -l.quantity,
          balanceAfter: srcBal.quantityOnHand,
          unitCost: prod.costPrice,
          currency: prod.currency,
          referenceType: 'TRANSFER',
          referenceCode: transferNumber,
          reason: `Expédition vers ${toWh.name}`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
    }

    db.transfers.unshift(tr);
    pushAuditLog({
      organizationId: input.organizationId,
      action: dispatch ? 'TRANSFER_DISPATCHED' : 'TRANSFER_DRAFTED',
      entity: 'StockTransfer',
      entityId: tr.transferNumber,
      newState: `${fromWh.name} → ${toWh.name} (${totalUnits} u.)`,
    });
    return tr;
  },

  async transitionStockTransfer(input: {
    organizationId: string;
    transferId: string;
    action: 'DISPATCH' | 'RECEIVE' | 'CANCEL';
  }): Promise<StockTransfer> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      const endpointMap = {
        DISPATCH: `/stock-transfers/${encodeURIComponent(input.transferId)}/dispatch/`,
        RECEIVE: `/stock-transfers/${encodeURIComponent(input.transferId)}/receive/`,
        CANCEL: `/stock-transfers/${encodeURIComponent(input.transferId)}/cancel/`,
      };
      return djangoFetch<StockTransfer>(endpointMap[input.action], {
        method: 'POST',
        body: JSON.stringify({ organizationId: input.organizationId }),
      });
    }

    requireTenantAndPermission(input.organizationId, 'inventory.transfer');
    const db = getDemoDb();
    const tr = db.transfers.find(
      (x) => x.id === input.transferId && x.organizationId === input.organizationId
    );
    if (!tr) {
      throw { code: 'NOT_FOUND', message: 'Transfert introuvable.', status: 404 } satisfies ApiError;
    }

    const fromWh =
      db.warehouses.find((w) => w.id === tr.fromWarehouseId && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.name === tr.fromWarehouseName && w.organizationId === input.organizationId);
    const toWh =
      db.warehouses.find((w) => w.id === tr.toWarehouseId && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.name === tr.toWarehouseName && w.organizationId === input.organizationId);

    const nowIso = new Date().toISOString();
    const lines = tr.lines || [];

    if (input.action === 'DISPATCH') {
      if (tr.status !== 'DRAFT') {
        throw { code: 'INVALID_STATE', message: 'Seul un transfert DRAFT peut être expédié.', status: 409 } satisfies ApiError;
      }
      if (fromWh) {
        for (const l of lines) {
          const srcBal = ensureStockBalance(input.organizationId, fromWh, l.productId);
          if (srcBal.quantityAvailable < l.quantity) {
            throw { code: 'INSUFFICIENT_STOCK', message: `Stock insuffisant pour ${l.productName}.`, status: 409 } satisfies ApiError;
          }
        }
        for (const l of lines) {
          const srcBal = ensureStockBalance(input.organizationId, fromWh, l.productId);
          const prod = db.products.find((p) => p.id === l.productId)!;
          srcBal.quantityOnHand -= l.quantity;
          srcBal.quantityAvailable -= l.quantity;
          srcBal.updatedAt = nowIso;
          db.stockMovements.unshift({
            id: createUuid(),
            organizationId: input.organizationId,
            branchId: fromWh.branchId,
            warehouseId: fromWh.id,
            warehouseName: fromWh.name,
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            movementType: 'TRANSFER_OUT',
            quantityDelta: -l.quantity,
            balanceAfter: srcBal.quantityOnHand,
            unitCost: prod.costPrice,
            currency: prod.currency,
            referenceType: 'TRANSFER',
            referenceCode: tr.transferNumber,
            reason: `Expédition vers ${tr.toWarehouseName}`,
            performedBy: state.currentUser.fullName,
            createdAt: nowIso,
          });
        }
      }
      tr.status = 'IN_TRANSIT';
    } else if (input.action === 'RECEIVE') {
      if (tr.status !== 'IN_TRANSIT') {
        throw { code: 'INVALID_STATE', message: 'Seul un transfert IN_TRANSIT peut être réceptionné.', status: 409 } satisfies ApiError;
      }
      if (toWh) {
        for (const l of lines) {
          const dstBal = ensureStockBalance(input.organizationId, toWh, l.productId);
          const prod = db.products.find((p) => p.id === l.productId);
          if (!prod) continue;
          dstBal.quantityOnHand += l.quantity;
          dstBal.quantityAvailable += l.quantity;
          dstBal.updatedAt = nowIso;
          db.stockMovements.unshift({
            id: createUuid(),
            organizationId: input.organizationId,
            branchId: toWh.branchId,
            warehouseId: toWh.id,
            warehouseName: toWh.name,
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            movementType: 'TRANSFER_IN',
            quantityDelta: l.quantity,
            balanceAfter: dstBal.quantityOnHand,
            unitCost: prod.costPrice,
            currency: prod.currency,
            referenceType: 'TRANSFER',
            referenceCode: tr.transferNumber,
            reason: `Réception depuis ${tr.fromWarehouseName}`,
            performedBy: state.currentUser.fullName,
            createdAt: nowIso,
          });
        }
      }
      tr.status = 'RECEIVED';
    } else if (input.action === 'CANCEL') {
      if (tr.status !== 'DRAFT' && tr.status !== 'IN_TRANSIT') {
        throw { code: 'INVALID_STATE', message: 'Impossible d’annuler un transfert déjà réceptionné.', status: 409 } satisfies ApiError;
      }
      if (tr.status === 'IN_TRANSIT' && fromWh) {
        for (const l of lines) {
          const srcBal = ensureStockBalance(input.organizationId, fromWh, l.productId);
          const prod = db.products.find((p) => p.id === l.productId);
          if (!prod) continue;
          srcBal.quantityOnHand += l.quantity;
          srcBal.quantityAvailable += l.quantity;
          srcBal.updatedAt = nowIso;
          db.stockMovements.unshift({
            id: createUuid(),
            organizationId: input.organizationId,
            branchId: fromWh.branchId,
            warehouseId: fromWh.id,
            warehouseName: fromWh.name,
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            movementType: 'TRANSFER_IN',
            quantityDelta: l.quantity,
            balanceAfter: srcBal.quantityOnHand,
            unitCost: prod.costPrice,
            currency: prod.currency,
            referenceType: 'TRANSFER',
            referenceCode: tr.transferNumber,
            reason: `Annulation transfert ${tr.transferNumber}`,
            performedBy: state.currentUser.fullName,
            createdAt: nowIso,
          });
        }
      }
      tr.status = 'CANCELLED';
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: `TRANSFER_${input.action}`,
      entity: 'StockTransfer',
      entityId: tr.transferNumber,
      newState: tr.status,
    });
    return { ...tr };
  },

  // === MODULE E: INVENTORY COUNT RECONCILIATION ===
  async reconcileInventoryCount(input: {
    organizationId: string;
    countId: string;
    productId?: string;
    notes?: string;
  }): Promise<InventoryCount> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<InventoryCount>(`/inventory-counts/${encodeURIComponent(input.countId)}/reconcile/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'inventory.adjust');
    const db = getDemoDb();
    const count = db.counts.find(
      (c) => c.id === input.countId && c.organizationId === input.organizationId
    );
    if (!count) {
      throw { code: 'NOT_FOUND', message: 'Inventaire introuvable.', status: 404 } satisfies ApiError;
    }
    if (count.status === 'RECONCILED') {
      throw { code: 'ALREADY_RECONCILED', message: 'Cet inventaire est déjà réconcilié.', status: 409 } satisfies ApiError;
    }

    const wh =
      db.warehouses.find((w) => w.id === count.warehouseId && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.name === count.warehouseName && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.organizationId === input.organizationId);

    const nowIso = new Date().toISOString();
    if (wh && count.varianceUnits !== 0) {
      const targetProd =
        (input.productId && db.products.find((p) => p.id === input.productId && p.organizationId === input.organizationId)) ||
        db.products.find((p) => p.organizationId === input.organizationId);
      if (targetProd) {
        const bal = ensureStockBalance(input.organizationId, wh, targetProd.id);
        if (bal.quantityAvailable + count.varianceUnits < 0 || bal.quantityOnHand + count.varianceUnits < 0) {
          throw {
            code: 'NEGATIVE_STOCK',
            message: `Écart (${count.varianceUnits}) incompatible avec le stock disponible de ${targetProd.name} (${bal.quantityAvailable}).`,
            status: 409,
          } satisfies ApiError;
        }
        bal.quantityOnHand += count.varianceUnits;
        bal.quantityAvailable += count.varianceUnits;
        bal.updatedAt = nowIso;
        db.stockMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: wh.branchId,
          warehouseId: wh.id,
          warehouseName: wh.name,
          productId: targetProd.id,
          productName: targetProd.name,
          sku: targetProd.sku,
          movementType: 'COUNT_RECONCILIATION',
          quantityDelta: count.varianceUnits,
          balanceAfter: bal.quantityOnHand,
          unitCost: targetProd.costPrice,
          currency: targetProd.currency,
          referenceType: 'COUNT',
          referenceCode: count.countNumber,
          reason: input.notes?.trim() || `Réconciliation ${count.scope}`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
    }

    count.status = 'RECONCILED';
    if (input.notes) count.notes = input.notes.trim();

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'INVENTORY_COUNT_RECONCILED',
      entity: 'InventoryCount',
      entityId: count.countNumber,
      newState: `RECONCILED (écart ${count.varianceUnits} u.)`,
    });
    return { ...count };
  },

  // === MODULE F: PURCHASING LIFECYCLE, RECEIVING & RETURNS ===
  async createDetailedPurchaseOrder(input: {
    organizationId: string;
    branchId: string;
    warehouseId: string;
    supplierId: string;
    currency: CurrencyCode;
    expectedDate: string;
    notes?: string;
    saveAsDraft?: boolean;
    lines: Array<{ productId: string; orderedQty: number; unitCost: string }>;
  }): Promise<PurchaseOrder> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder>('/purchase-orders/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const supplier = db.suppliers.find(
      (s) => s.id === input.supplierId && s.organizationId === input.organizationId
    );
    const warehouse = db.warehouses.find(
      (w) => w.id === input.warehouseId && w.organizationId === input.organizationId
    );
    if (!supplier || !warehouse) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur ou entrepôt introuvable.', status: 404 } satisfies ApiError;
    }
    if (!input.lines || input.lines.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Ajoutez au moins une ligne article au bon de commande.', status: 400 } satisfies ApiError;
    }

    const lines: PurchaseOrderLine[] = [];
    let totalAmount = '0.00';
    for (const rawLine of input.lines) {
      const qty = Number(rawLine.orderedQty);
      if (!Number.isInteger(qty) || qty <= 0 || !isStrictFiniteNumeric(rawLine.unitCost) || toDecimal(rawLine.unitCost).lte(0)) {
        throw { code: 'VALIDATION_ERROR', message: 'Quantité et coût unitaire positifs requis sur chaque ligne.', status: 400 } satisfies ApiError;
      }
      const prod = db.products.find((p) => p.id === rawLine.productId && p.organizationId === input.organizationId);
      if (!prod) {
        throw { code: 'NOT_FOUND', message: 'Produit introuvable.', status: 404 } satisfies ApiError;
      }
      const costFixed = toDecimal(rawLine.unitCost).toFixed(2);
      const lineTotal = toDecimal(costFixed).times(qty).toFixed(2);
      totalAmount = addMoney(totalAmount, lineTotal);
      lines.push({
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        orderedQty: qty,
        receivedQty: 0,
        unitCost: costFixed,
      });
    }

    const po: PurchaseOrder = {
      id: createUuid(),
      poNumber: `BC-${new Date().getFullYear()}-${String(db.purchaseOrders.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      branchId: input.branchId || warehouse.branchId,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      supplierId: supplier.id,
      supplierName: supplier.name,
      currency: input.currency,
      totalAmount,
      status: input.saveAsDraft ? 'DRAFT' : 'PENDING_APPROVAL',
      expectedDate: input.expectedDate,
      itemsCount: lines.length,
      receivedUnits: 0,
      notes: input.notes?.trim() || undefined,
      lines,
      createdBy: state.currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    db.purchaseOrders.unshift(po);

    pushAuditLog({
      organizationId: input.organizationId,
      action: input.saveAsDraft ? 'PO_DRAFT_CREATED' : 'PO_SUBMITTED',
      entity: 'PurchaseOrder',
      entityId: po.poNumber,
      newState: `${supplier.name} · ${po.totalAmount} ${po.currency} (${po.status})`,
    });
    return po;
  },

  async updateDraftPurchaseOrder(input: {
    organizationId: string;
    poId: string;
    supplierId: string;
    warehouseId: string;
    expectedDate: string;
    notes?: string;
    lines: Array<{ productId: string; orderedQty: number; unitCost: string }>;
  }): Promise<PurchaseOrder> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder>(`/purchase-orders/${encodeURIComponent(input.poId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const po = db.purchaseOrders.find(
      (p) => p.id === input.poId && p.organizationId === input.organizationId
    );
    if (!po) {
      throw { code: 'NOT_FOUND', message: 'Bon de commande introuvable.', status: 404 } satisfies ApiError;
    }
    if (po.status !== 'DRAFT') {
      throw { code: 'IMMUTABLE_PO', message: 'Seul un bon de commande au statut DRAFT peut être modifié.', status: 409 } satisfies ApiError;
    }

    const supplier = db.suppliers.find((s) => s.id === input.supplierId && s.organizationId === input.organizationId);
    const warehouse = db.warehouses.find((w) => w.id === input.warehouseId && w.organizationId === input.organizationId);
    if (!supplier || !warehouse) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur ou entrepôt introuvable.', status: 404 } satisfies ApiError;
    }

    const lines: PurchaseOrderLine[] = [];
    let totalAmount = '0.00';
    for (const rawLine of input.lines) {
      const qty = Number(rawLine.orderedQty);
      if (!Number.isInteger(qty) || qty <= 0 || !isStrictFiniteNumeric(rawLine.unitCost) || toDecimal(rawLine.unitCost).lte(0)) {
        throw { code: 'VALIDATION_ERROR', message: 'Quantité et coût unitaire valides requis.', status: 400 } satisfies ApiError;
      }
      const prod = db.products.find((p) => p.id === rawLine.productId && p.organizationId === input.organizationId);
      if (!prod) continue;
      const costFixed = toDecimal(rawLine.unitCost).toFixed(2);
      totalAmount = addMoney(totalAmount, toDecimal(costFixed).times(qty).toFixed(2));
      lines.push({
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        orderedQty: qty,
        receivedQty: 0,
        unitCost: costFixed,
      });
    }

    if (lines.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Au moins une ligne article requise.', status: 400 } satisfies ApiError;
    }

    po.supplierId = supplier.id;
    po.supplierName = supplier.name;
    po.warehouseId = warehouse.id;
    po.warehouseName = warehouse.name;
    po.expectedDate = input.expectedDate;
    po.notes = input.notes?.trim() || undefined;
    po.lines = lines;
    po.itemsCount = lines.length;
    po.totalAmount = totalAmount;

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PO_DRAFT_UPDATED',
      entity: 'PurchaseOrder',
      entityId: po.poNumber,
      newState: `${po.totalAmount} ${po.currency}`,
    });
    return { ...po };
  },

  async transitionPurchaseOrder(input: {
    organizationId: string;
    poId: string;
    action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'CANCEL';
    reason?: string;
  }): Promise<PurchaseOrder> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder>(`/purchase-orders/${encodeURIComponent(input.poId)}/transition/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const po = db.purchaseOrders.find(
      (p) => p.id === input.poId && p.organizationId === input.organizationId
    );
    if (!po) {
      throw { code: 'NOT_FOUND', message: 'Bon de commande introuvable.', status: 404 } satisfies ApiError;
    }

    const prevStatus = po.status;
    if (input.action === 'SUBMIT') {
      if (po.status !== 'DRAFT') {
        throw { code: 'INVALID_TRANSITION', message: 'Seul un brouillon peut être soumis pour approbation.', status: 409 } satisfies ApiError;
      }
      po.status = 'PENDING_APPROVAL';
    } else if (input.action === 'APPROVE') {
      if (po.status !== 'PENDING_APPROVAL') {
        throw { code: 'INVALID_TRANSITION', message: 'Seul un bon en attente d’approbation peut être approuvé.', status: 409 } satisfies ApiError;
      }
      po.status = 'APPROVED';
    } else if (input.action === 'REJECT') {
      if (po.status !== 'PENDING_APPROVAL') {
        throw { code: 'INVALID_TRANSITION', message: 'Seul un bon en attente peut être rejeté.', status: 409 } satisfies ApiError;
      }
      po.status = 'REJECTED';
    } else if (input.action === 'CANCEL') {
      if (!['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(po.status)) {
        throw { code: 'INVALID_TRANSITION', message: 'Impossible d’annuler un bon déjà réceptionné ou annulé.', status: 409 } satisfies ApiError;
      }
      po.status = 'CANCELLED';
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: `PO_${input.action}`,
      entity: 'PurchaseOrder',
      entityId: po.poNumber,
      previousState: prevStatus,
      newState: po.status,
      reason: input.reason?.trim() || undefined,
    });
    return { ...po };
  },

  async receivePurchaseOrder(input: {
    organizationId: string;
    poId: string;
    receivedLines?: Array<{ productId: string; quantity: number }>;
    fallbackProductId?: string;
    fallbackQty?: number;
    notes?: string;
  }): Promise<PurchaseOrder> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseOrder>(`/purchase-orders/${encodeURIComponent(input.poId)}/receive/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const po = db.purchaseOrders.find(
      (p) => p.id === input.poId && p.organizationId === input.organizationId
    );
    if (!po) {
      throw { code: 'NOT_FOUND', message: 'Bon de commande introuvable.', status: 404 } satisfies ApiError;
    }
    if (po.status !== 'APPROVED' && po.status !== 'PARTIAL_RECEIVED') {
      throw { code: 'INVALID_STATUS', message: 'Seul un bon approuvé ou partiellement reçu peut être réceptionné.', status: 409 } satisfies ApiError;
    }

    const wh =
      db.warehouses.find((w) => w.id === po.warehouseId && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.organizationId === input.organizationId);
    if (!wh) {
      throw { code: 'NOT_FOUND', message: 'Entrepôt de réception introuvable.', status: 404 } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    let totalReceivedNow = 0;

    if (po.lines && po.lines.length > 0 && input.receivedLines && input.receivedLines.length > 0) {
      for (const rec of input.receivedLines) {
        const qty = Number(rec.quantity);
        if (!Number.isInteger(qty) || qty < 0) {
          throw { code: 'INVALID_QTY', message: 'Quantité reçue invalide.', status: 400 } satisfies ApiError;
        }
        if (qty === 0) continue;
        const line = po.lines.find((l) => l.productId === rec.productId);
        if (!line) continue;
        if (line.receivedQty + qty > line.orderedQty) {
          throw {
            code: 'OVER_RECEIPT',
            message: `Sur-réception refusée sur ${line.productName} (commandé: ${line.orderedQty}, déjà reçu: ${line.receivedQty}).`,
            status: 400,
          } satisfies ApiError;
        }
        line.receivedQty += qty;
        totalReceivedNow += qty;
        const bal = ensureStockBalance(input.organizationId, wh, line.productId);
        const prod = db.products.find((p) => p.id === line.productId)!;
        bal.quantityOnHand += qty;
        bal.quantityAvailable += qty;
        bal.updatedAt = nowIso;

        db.stockMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: wh.branchId,
          warehouseId: wh.id,
          warehouseName: wh.name,
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          movementType: 'PURCHASE_IN',
          quantityDelta: qty,
          balanceAfter: bal.quantityOnHand,
          unitCost: line.unitCost,
          currency: po.currency,
          referenceType: 'PURCHASE_RECEIPT',
          referenceCode: po.poNumber,
          reason: input.notes?.trim() || `Réception ${po.supplierName}`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
      if (totalReceivedNow === 0) {
        throw { code: 'VALIDATION_ERROR', message: 'Saisissez au moins une quantité reçue > 0.', status: 400 } satisfies ApiError;
      }
      const allComplete = po.lines.every((l) => l.receivedQty >= l.orderedQty);
      po.status = allComplete ? 'RECEIVED' : 'PARTIAL_RECEIVED';
      po.receivedUnits = (po.receivedUnits || 0) + totalReceivedNow;
    } else {
      const qty = Number(input.fallbackQty || po.itemsCount || 1);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw { code: 'INVALID_QTY', message: 'Quantité reçue invalide.', status: 400 } satisfies ApiError;
      }
      const targetProd =
        (input.fallbackProductId && db.products.find((p) => p.id === input.fallbackProductId && p.organizationId === input.organizationId)) ||
        db.products.find((p) => p.organizationId === input.organizationId);
      if (targetProd) {
        const bal = ensureStockBalance(input.organizationId, wh, targetProd.id);
        bal.quantityOnHand += qty;
        bal.quantityAvailable += qty;
        bal.updatedAt = nowIso;
        db.stockMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: wh.branchId,
          warehouseId: wh.id,
          warehouseName: wh.name,
          productId: targetProd.id,
          productName: targetProd.name,
          sku: targetProd.sku,
          movementType: 'PURCHASE_IN',
          quantityDelta: qty,
          balanceAfter: bal.quantityOnHand,
          unitCost: targetProd.costPrice,
          currency: po.currency,
          referenceType: 'PURCHASE_RECEIPT',
          referenceCode: po.poNumber,
          reason: input.notes?.trim() || `Réception complète ${po.poNumber}`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
      totalReceivedNow = qty;
      po.status = 'RECEIVED';
      po.receivedUnits = (po.receivedUnits || 0) + qty;
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: po.status === 'RECEIVED' ? 'PO_RECEIVED_COMPLETE' : 'PO_RECEIVED_PARTIAL',
      entity: 'PurchaseOrder',
      entityId: po.poNumber,
      newState: `+${totalReceivedNow} u. reçues dans ${wh.name} → ${po.status}`,
    });
    return { ...po };
  },

  async getPurchaseReturns(organizationId: string): Promise<PurchaseReturn[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseReturn[]>(`/purchase-returns/?organization=${encodeURIComponent(organizationId)}`);
    }
    return getDemoDb()
      .purchaseReturns.filter((r) => r.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async createPurchaseReturn(input: {
    organizationId: string;
    poId: string;
    productId: string;
    quantity: number;
    reason: string;
  }): Promise<PurchaseReturn> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PurchaseReturn>('/purchase-returns/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
      throw { code: 'INVALID_QTY', message: 'Quantité de retour invalide.', status: 400 } satisfies ApiError;
    }
    if (input.reason.trim().length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Motif de retour fournisseur requis.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const po = db.purchaseOrders.find(
      (p) => p.id === input.poId && p.organizationId === input.organizationId
    );
    if (!po || (po.status !== 'RECEIVED' && po.status !== 'PARTIAL_RECEIVED')) {
      throw { code: 'INVALID_PO', message: 'Retour autorisé uniquement sur un bon reçu ou partiellement reçu.', status: 409 } satisfies ApiError;
    }
    const prod = db.products.find((p) => p.id === input.productId && p.organizationId === input.organizationId);
    const wh =
      db.warehouses.find((w) => w.id === po.warehouseId && w.organizationId === input.organizationId) ||
      db.warehouses.find((w) => w.organizationId === input.organizationId);
    if (!prod || !wh) {
      throw { code: 'NOT_FOUND', message: 'Produit ou entrepôt introuvable.', status: 404 } satisfies ApiError;
    }

    const bal = db.stockBalances.find(
      (b) => b.organizationId === input.organizationId && b.warehouseId === wh.id && b.productId === prod.id
    );
    if (!bal || bal.quantityAvailable < input.quantity) {
      throw {
        code: 'INSUFFICIENT_STOCK',
        message: `Stock disponible insuffisant dans ${wh.name} pour retourner ${input.quantity} unité(s).`,
        status: 409,
      } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    bal.quantityOnHand -= input.quantity;
    bal.quantityAvailable -= input.quantity;
    bal.updatedAt = nowIso;

    const poLine = po.lines?.find((l) => l.productId === prod.id);
    const unitCost = poLine?.unitCost || prod.costPrice;
    const returnAmount = toDecimal(unitCost).times(input.quantity).toFixed(2);
    const returnNumber = `RET-ACH-${String(db.purchaseReturns.length + 101).padStart(4, '0')}`;

    db.stockMovements.unshift({
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: wh.branchId,
      warehouseId: wh.id,
      warehouseName: wh.name,
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      movementType: 'PURCHASE_RETURN',
      quantityDelta: -input.quantity,
      balanceAfter: bal.quantityOnHand,
      unitCost,
      currency: po.currency,
      referenceType: 'PURCHASE_RETURN',
      referenceCode: returnNumber,
      reason: input.reason.trim(),
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    });

    const sup = db.suppliers.find((s) => s.id === po.supplierId);
    if (sup && compareMoney(sup.currentBalance, '0') > 0) {
      sup.currentBalance =
        compareMoney(sup.currentBalance, returnAmount) >= 0
          ? subMoney(sup.currentBalance, returnAmount)
          : '0.00';
    }

    const ret: PurchaseReturn = {
      id: createUuid(),
      returnNumber,
      organizationId: input.organizationId,
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      warehouseId: wh.id,
      productId: prod.id,
      productName: prod.name,
      quantity: input.quantity,
      amount: returnAmount,
      currency: po.currency,
      reason: input.reason.trim(),
      createdBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    db.purchaseReturns.unshift(ret);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PURCHASE_RETURN_CREATED',
      entity: 'PurchaseReturn',
      entityId: ret.returnNumber,
      newState: `${prod.name} -${input.quantity} u. (${returnAmount} ${po.currency})`,
      reason: input.reason.trim(),
    });
    return ret;
  },
};

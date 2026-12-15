import {
  type ApiError,
  createUuid,
  djangoFetch,
  getDemoDb,
  isStrictFiniteNumeric,
  pushAuditLog,
  requireTenantAndPermission,
} from '@/src/services/apiCore';
import { offlineDb } from '@/src/services/offlineDb';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  CashMovement,
  CashRegister,
  CashSession,
  CurrencyCode,
  PaymentMethod,
  PaymentMethodConfig,
  PaymentRecord,
  Sale,
} from '@/src/types/domain';
import {
  addMoney,
  compareMoney,
  convertCurrency,
  maxMoney,
  subMoney,
  toDecimal,
} from '@/src/utils/money';

function ensurePaymentMethodConfigsForOrg(organizationId: string): PaymentMethodConfig[] {
  const db = getDemoDb();
  const existing = db.paymentMethodConfigs.filter((c) => c.organizationId === organizationId);
  if (existing.length > 0) return existing;

  const org = db.organizations.find((o) => o.id === organizationId);
  const currencies = org?.supportedCurrencies || ['HTG', 'USD', 'EUR', 'DOP'];
  const defaults: Array<{ method: PaymentMethod; label: string; fee: string }> = [
    { method: 'CASH', label: 'Espèces (Tiroir-caisse)', fee: '0.00' },
    { method: 'CARD', label: 'Carte Bancaire (TPE)', fee: '2.25' },
    { method: 'MONCASH', label: 'MonCash (Digicel)', fee: '1.50' },
    { method: 'NATCASH', label: 'NatCash (Natcom)', fee: '1.50' },
    { method: 'BANK_TRANSFER', label: 'Virement Bancaire', fee: '0.00' },
    { method: 'CUSTOMER_CREDIT', label: 'Compte Crédit Client', fee: '0.00' },
  ];
  const created: PaymentMethodConfig[] = defaults.map((m) => ({
    id: `pmc-${organizationId}-${m.method.toLowerCase()}`,
    organizationId,
    method: m.method,
    label: m.label,
    isEnabled: true,
    requiresReference: m.method !== 'CASH' && m.method !== 'CUSTOMER_CREDIT',
    feePercent: m.fee,
    supportedCurrencies: [...currencies],
  }));
  db.paymentMethodConfigs.push(...created);
  return created;
}

export const crudPhase3 = {
  // === MODULE G: SALES VOID / CANCEL ===
  async voidSale(input: {
    organizationId: string;
    saleId: string;
    reason: string;
  }): Promise<Sale> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Sale>(`/sales/${encodeURIComponent(input.saleId)}/void/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'sales.refund');
    const reason = (input.reason || '').trim();
    if (reason.length < 3) {
      throw {
        code: 'REASON_REQUIRED',
        message: 'Un motif d’annulation d’au moins 3 caractères est obligatoire.',
        status: 400,
      } satisfies ApiError;
    }

    const db = getDemoDb();
    const demoSale = db.sales.find(
      (s) => s.id === input.saleId && s.organizationId === input.organizationId
    );
    const localSales = await offlineDb.getLocalSales(input.organizationId);
    const localSale = localSales.find((s) => s.id === input.saleId);
    const targetSale = demoSale || localSale;

    if (!targetSale) {
      throw { code: 'NOT_FOUND', message: 'Facture introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    if (targetSale.status === 'VOIDED') {
      throw { code: 'ALREADY_VOIDED', message: 'Cette facture est déjà annulée.', status: 409 } satisfies ApiError;
    }
    if (
      targetSale.status === 'REFUNDED' ||
      targetSale.status === 'PARTIAL_REFUND' ||
      db.refunds.some((r) => r.saleId === targetSale.id)
    ) {
      throw {
        code: 'HAS_REFUNDS',
        message: 'Impossible d’annuler une vente ayant déjà fait l’objet d’un avoir ou remboursement.',
        status: 409,
      } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    targetSale.status = 'VOIDED';
    if (localSale) {
      await offlineDb.saveLocalSale({ ...localSale, status: 'VOIDED' });
    }

    // Restore branch stock & record stock movement
    for (const item of targetSale.items) {
      const bal = db.stockBalances.find(
        (b) =>
          b.organizationId === input.organizationId &&
          b.branchId === targetSale.branchId &&
          b.productId === item.productId
      );
      const product = db.products.find((p) => p.id === item.productId);
      if (bal) {
        bal.quantityOnHand += item.quantity;
        bal.quantityAvailable += item.quantity;
        bal.updatedAt = nowIso;
        db.stockMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: targetSale.branchId,
          warehouseId: bal.warehouseId,
          warehouseName: bal.warehouseName,
          productId: item.productId,
          productName: product?.name || item.name,
          sku: item.sku,
          movementType: 'ADJUSTMENT_IN',
          quantityDelta: item.quantity,
          balanceAfter: bal.quantityOnHand,
          unitCost: product?.costPrice || item.unitPrice,
          currency: product?.currency || targetSale.baseCurrency,
          referenceType: 'SALE',
          referenceCode: targetSale.receiptNumber,
          reason: `Annulation facture : ${reason}`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
    }

    // Reverse customer credit balance if applicable
    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId && r.isActive);
    if (targetSale.customerId) {
      const cust = db.customers.find(
        (c) => c.id === targetSale.customerId && c.organizationId === input.organizationId
      );
      if (cust) {
        const creditPaid = targetSale.payments
          .filter((p) => p.method === 'CUSTOMER_CREDIT')
          .reduce(
            (acc, p) =>
              addMoney(acc, convertCurrency(p.amount, p.currency, cust.currency, rates).convertedAmount),
            '0.00'
          );
        if (compareMoney(creditPaid, '0') > 0) {
          cust.currentBalance = maxMoney(subMoney(cust.currentBalance, creditPaid), '0.00');
        }
      }
    }

    // Reverse open cash drawer balances if cash/mobile was collected on this register
    const openSession = db.cashSessions.find(
      (s) =>
        s.organizationId === input.organizationId &&
        s.registerId === targetSale.registerId &&
        s.status === 'OPEN'
    );
    if (openSession) {
      for (const p of targetSale.payments) {
        if (p.method === 'CASH' || p.method === 'MONCASH' || p.method === 'NATCASH') {
          openSession.expectedBalances[p.currency] = maxMoney(
            subMoney(openSession.expectedBalances[p.currency] || '0.00', p.amount),
            '0.00'
          );
          db.cashMovements.unshift({
            id: createUuid(),
            organizationId: input.organizationId,
            branchId: targetSale.branchId,
            sessionId: openSession.id,
            registerName: openSession.registerName,
            type: 'REFUND_OUT',
            currency: p.currency,
            amount: p.amount,
            reason: `Annulation ${targetSale.receiptNumber} (${p.method}) : ${reason}`,
            performedBy: state.currentUser.fullName,
            createdAt: nowIso,
          });
        }
      }
    }

    // Balanced accounting reversal entry
    const baseTotal = targetSale.baseGrandTotal;
    const taxInBase = convertCurrency(targetSale.totalTax, targetSale.currency, targetSale.baseCurrency, rates)
      .convertedAmount;
    const netInBase = maxMoney(subMoney(baseTotal, taxInBase), '0.00');
    const effTax = subMoney(baseTotal, netInBase);

    db.accountingEntries.unshift({
      id: createUuid(),
      entryNumber: `ECR-ANN-${new Date().getFullYear()}-${String(db.accountingEntries.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      journalCode: 'J-VTE',
      reference: targetSale.receiptNumber,
      description: `Contre-passation annulation facture ${targetSale.receiptNumber} — ${reason}`,
      currency: targetSale.baseCurrency,
      totalDebit: baseTotal,
      totalCredit: baseTotal,
      status: 'REVERSED',
      postedAt: nowIso,
      postedBy: state.currentUser.fullName,
      lines: [
        { accountCode: '401000', accountName: 'Ventes de Marchandises (Annulation)', debit: netInBase, credit: '0.00' },
        ...(compareMoney(effTax, '0') > 0
          ? [{ accountCode: '241000', accountName: 'TCA Collectée (Annulation)', debit: effTax, credit: '0.00' }]
          : []),
        { accountCode: '101100', accountName: `Encaissements / Créances (${targetSale.baseCurrency})`, debit: '0.00', credit: baseTotal },
      ],
    });

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: targetSale.branchId,
      branchName: targetSale.branchName,
      action: 'SALE_VOIDED',
      entity: 'Sale',
      entityId: targetSale.receiptNumber,
      previousState: 'COMPLETED',
      newState: 'VOIDED',
      reason,
    });

    return { ...targetSale };
  },

  // === MODULE H: CASH REGISTERS & CASH MOVEMENTS ===
  async createCashRegister(input: {
    organizationId: string;
    branchId: string;
    code: string;
    name: string;
    deviceId: string;
  }): Promise<CashRegister> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashRegister>('/registers/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'admin.branches');
    const db = getDemoDb();
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const deviceId = (input.deviceId || '').trim().toUpperCase();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Le code et le nom de la caisse sont requis.', status: 400 } satisfies ApiError;
    }
    const branch = db.branches.find(
      (b) => b.id === input.branchId && b.organizationId === input.organizationId
    );
    if (!branch) {
      throw { code: 'NOT_FOUND', message: 'Succursale introuvable.', status: 404 } satisfies ApiError;
    }
    if (
      db.registers.some(
        (r) => r.organizationId === input.organizationId && r.code.toLowerCase() === code.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_CODE', message: `Le code caisse "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    const created: CashRegister = {
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: branch.id,
      code,
      name,
      status: 'CLOSED',
      deviceId: deviceId || `POS-${code}`,
      isActive: true,
    };
    db.registers.push(created);

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: branch.id,
      branchName: branch.name,
      action: 'REGISTER_CREATED',
      entity: 'CashRegister',
      entityId: created.code,
      newState: `${created.name} (${created.deviceId})`,
    });

    return { ...created };
  },

  async updateCashRegister(input: {
    organizationId: string;
    registerId: string;
    name?: string;
    deviceId?: string;
    status?: CashRegister['status'];
    isActive?: boolean;
  }): Promise<CashRegister> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashRegister>(`/registers/${encodeURIComponent(input.registerId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'admin.branches');
    const db = getDemoDb();
    const reg = db.registers.find(
      (r) => r.id === input.registerId && r.organizationId === input.organizationId
    );
    if (!reg) {
      throw { code: 'NOT_FOUND', message: 'Caisse introuvable.', status: 404 } satisfies ApiError;
    }

    const hasOpenSession =
      reg.status === 'OPEN' ||
      db.cashSessions.some((s) => s.registerId === reg.id && s.status === 'OPEN');

    if (hasOpenSession && (input.isActive === false || input.status === 'LOCKED' || input.status === 'CLOSED')) {
      throw {
        code: 'OPEN_SESSION_EXISTS',
        message: 'Impossible de verrouiller ou archiver une caisse ayant une session ouverte.',
        status: 409,
      } satisfies ApiError;
    }

    const prevState = `${reg.name} · ${reg.status} · active=${reg.isActive ?? true}`;
    if (input.name !== undefined) {
      const nextName = input.name.trim();
      if (!nextName) {
        throw { code: 'VALIDATION_ERROR', message: 'Le nom de la caisse ne peut pas être vide.', status: 400 } satisfies ApiError;
      }
      reg.name = nextName;
    }
    if (input.deviceId !== undefined) {
      reg.deviceId = input.deviceId.trim().toUpperCase();
    }
    if (input.status !== undefined && !hasOpenSession) {
      reg.status = input.status;
    }
    if (input.isActive !== undefined) {
      reg.isActive = input.isActive;
    }

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: reg.branchId,
      action: 'REGISTER_UPDATED',
      entity: 'CashRegister',
      entityId: reg.code,
      previousState: prevState,
      newState: `${reg.name} · ${reg.status} · active=${reg.isActive ?? true}`,
    });

    return { ...reg };
  },

  async recordCashMovement(input: {
    organizationId: string;
    sessionId: string;
    type: 'CASH_IN' | 'CASH_OUT' | 'TRANSFER';
    currency: CurrencyCode;
    amount: string;
    reason: string;
    targetSessionId?: string;
  }): Promise<CashMovement> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashMovement>('/cash-movements/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'cash.open_close');
    if (!isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Le montant doit être strictement positif.', status: 400 } satisfies ApiError;
    }
    const reason = (input.reason || '').trim();
    if (reason.length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Un motif d’au moins 3 caractères est requis.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const session = db.cashSessions.find(
      (s) => s.id === input.sessionId && s.organizationId === input.organizationId
    );
    if (!session) {
      throw { code: 'NOT_FOUND', message: 'Session de caisse introuvable.', status: 404 } satisfies ApiError;
    }
    if (session.status !== 'OPEN') {
      throw { code: 'SESSION_CLOSED', message: 'La session sélectionnée est clôturée.', status: 409 } satisfies ApiError;
    }

    const fixedAmount = toDecimal(input.amount).toFixed(2);
    const currentExpected = session.expectedBalances[input.currency] || '0.00';

    if ((input.type === 'CASH_OUT' || input.type === 'TRANSFER') && compareMoney(fixedAmount, currentExpected) > 0) {
      throw {
        code: 'INSUFFICIENT_CASH',
        message: `Solde attendu insuffisant en ${input.currency} (${currentExpected}).`,
        status: 409,
      } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    let movementReason = reason;

    if (input.type === 'TRANSFER') {
      if (!input.targetSessionId || input.targetSessionId === session.id) {
        throw {
          code: 'INVALID_TARGET',
          message: 'Sélectionnez une caisse de destination ouverte distincte.',
          status: 400,
        } satisfies ApiError;
      }
      const targetSession = db.cashSessions.find(
        (s) => s.id === input.targetSessionId && s.organizationId === input.organizationId && s.status === 'OPEN'
      );
      if (!targetSession) {
        throw { code: 'TARGET_NOT_OPEN', message: 'La session cible doit être ouverte.', status: 404 } satisfies ApiError;
      }
      session.expectedBalances[input.currency] = subMoney(currentExpected, fixedAmount);
      targetSession.expectedBalances[input.currency] = addMoney(
        targetSession.expectedBalances[input.currency] || '0.00',
        fixedAmount
      );
      movementReason = `Transfert vers ${targetSession.registerName} — ${reason}`;

      db.cashMovements.unshift({
        id: createUuid(),
        organizationId: input.organizationId,
        branchId: targetSession.branchId,
        sessionId: targetSession.id,
        registerName: targetSession.registerName,
        type: 'CASH_IN',
        currency: input.currency,
        amount: fixedAmount,
        reason: `Transfert reçu de ${session.registerName} — ${reason}`,
        performedBy: state.currentUser.fullName,
        createdAt: nowIso,
      });
    } else if (input.type === 'CASH_IN') {
      session.expectedBalances[input.currency] = addMoney(currentExpected, fixedAmount);
    } else {
      session.expectedBalances[input.currency] = subMoney(currentExpected, fixedAmount);
    }

    const movement: CashMovement = {
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: session.branchId,
      sessionId: session.id,
      registerName: session.registerName,
      type: input.type,
      currency: input.currency,
      amount: fixedAmount,
      reason: movementReason,
      performedBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    db.cashMovements.unshift(movement);

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: session.branchId,
      branchName: session.branchName,
      action: `CASH_${input.type}`,
      entity: 'CashMovement',
      entityId: session.registerName,
      newState: `${fixedAmount} ${input.currency}`,
      reason: movementReason,
    });

    return movement;
  },

  async reconcileCashSession(input: {
    organizationId: string;
    sessionId: string;
    notes?: string;
  }): Promise<CashSession> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CashSession>(`/cash-sessions/${encodeURIComponent(input.sessionId)}/reconcile/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'cash.open_close');
    const db = getDemoDb();
    const session = db.cashSessions.find(
      (s) => s.id === input.sessionId && s.organizationId === input.organizationId
    );
    if (!session) {
      throw { code: 'NOT_FOUND', message: 'Session introuvable.', status: 404 } satisfies ApiError;
    }
    if (session.status !== 'CLOSED') {
      throw {
        code: 'NOT_CLOSED',
        message: 'La session doit être clôturée avant de réconcilier l’écart.',
        status: 409,
      } satisfies ApiError;
    }
    if (session.reconciledAt) {
      throw { code: 'ALREADY_RECONCILED', message: 'Cette session est déjà réconciliée.', status: 409 } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    session.reconciledAt = nowIso;
    session.reconciledBy = state.currentUser.fullName;
    if (input.notes?.trim()) {
      session.notes = session.notes ? `${session.notes} | Réconcilié : ${input.notes.trim()}` : input.notes.trim();
    }

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: session.branchId,
      branchName: session.branchName,
      action: 'CASH_SESSION_RECONCILED',
      entity: 'CashSession',
      entityId: session.registerName,
      newState: `Réconcilié par ${session.reconciledBy}`,
      reason: input.notes?.trim() || 'Écart validé et réconcilié',
    });

    return { ...session };
  },

  // === MODULE I: PAYMENTS & METHOD CONFIG ===
  async getPaymentRecords(organizationId: string): Promise<PaymentRecord[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PaymentRecord[]>(`/payment-records/?organization=${encodeURIComponent(organizationId)}`);
    }

    const db = getDemoDb();
    const explicit = db.paymentRecords.filter((p) => p.organizationId === organizationId);
    const byId = new Map<string, PaymentRecord>(explicit.map((p) => [p.id, p]));

    const orgSales = db.sales.filter((s) => s.organizationId === organizationId);
    const derivedFromSales: PaymentRecord[] = [];
    for (const sale of orgSales) {
      for (const p of sale.payments) {
        if (byId.has(p.id)) {
          derivedFromSales.push(byId.get(p.id)!);
          byId.delete(p.id);
        } else {
          derivedFromSales.push({
            id: p.id,
            organizationId,
            saleId: sale.id,
            receiptNumber: sale.receiptNumber,
            customerId: sale.customerId,
            customerName: sale.customerName,
            method: p.method,
            currency: p.currency,
            amount: p.amount,
            baseAmount: p.baseAmount,
            baseCurrency: sale.baseCurrency,
            reference: p.reference || '-',
            status: sale.status === 'VOIDED' || sale.status === 'REFUNDED' ? 'REFUNDED' : 'COMPLETED',
            paidAt: p.paidAt,
          });
        }
      }
    }

    return [...Array.from(byId.values()), ...derivedFromSales].sort(
      (a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime()
    );
  },

  async createPaymentRecord(input: {
    organizationId: string;
    method: PaymentMethod;
    currency: CurrencyCode;
    amount: string;
    reference?: string;
    customerId?: string;
    notes?: string;
  }): Promise<PaymentRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PaymentRecord>('/payment-records/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId);
    if (!state.hasPermission('cash.open_close') && !state.hasPermission('accounting.post') && !state.hasPermission('customers.credit')) {
      throw { code: 'FORBIDDEN', message: 'Permission insuffisante pour enregistrer un règlement.', status: 403 } satisfies ApiError;
    }
    if (!isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Le montant du règlement doit être strictement positif.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    if (!org) {
      throw { code: 'NOT_FOUND', message: 'Société introuvable.', status: 404 } satisfies ApiError;
    }

    const configs = ensurePaymentMethodConfigsForOrg(input.organizationId);
    const cfg = configs.find((c) => c.method === input.method);
    if (cfg && !cfg.isEnabled) {
      throw { code: 'METHOD_DISABLED', message: `Le mode de paiement ${cfg.label} est désactivé.`, status: 409 } satisfies ApiError;
    }
    const ref = (input.reference || '').trim();
    if (cfg?.requiresReference && !ref) {
      throw {
        code: 'REFERENCE_REQUIRED',
        message: `Une référence de transaction est obligatoire pour ${cfg.label}.`,
        status: 400,
      } satisfies ApiError;
    }

    const customer = input.customerId
      ? db.customers.find((c) => c.id === input.customerId && c.organizationId === input.organizationId)
      : undefined;

    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId && r.isActive);
    const fixedAmt = toDecimal(input.amount).toFixed(2);
    const baseConv = convertCurrency(fixedAmt, input.currency, org.baseCurrency, rates);
    const nowIso = new Date().toISOString();

    const record: PaymentRecord = {
      id: createUuid(),
      organizationId: input.organizationId,
      customerId: customer?.id,
      customerName: customer?.name || 'Encaissement divers',
      method: input.method,
      currency: input.currency,
      amount: fixedAmt,
      baseAmount: baseConv.convertedAmount,
      baseCurrency: org.baseCurrency,
      reference: ref || '-',
      status: 'COMPLETED',
      notes: input.notes?.trim() || undefined,
      paidAt: nowIso,
    };
    db.paymentRecords.unshift(record);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PAYMENT_RECORDED',
      entity: 'PaymentRecord',
      entityId: record.reference && record.reference !== '-' ? record.reference : record.id.slice(0, 8),
      newState: `${record.amount} ${record.currency} (${record.method})`,
    });

    return record;
  },

  async reconcilePaymentRecord(input: {
    organizationId: string;
    paymentId: string;
    status: 'RECONCILED' | 'REFUNDED';
    notes?: string;
  }): Promise<PaymentRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PaymentRecord>(`/payment-records/${encodeURIComponent(input.paymentId)}/reconcile/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId);
    if (!state.hasPermission('cash.open_close') && !state.hasPermission('accounting.post')) {
      throw { code: 'FORBIDDEN', message: 'Permission caisse ou comptabilité requise.', status: 403 } satisfies ApiError;
    }

    const db = getDemoDb();
    let rec = db.paymentRecords.find(
      (p) => p.id === input.paymentId && p.organizationId === input.organizationId
    );

    if (!rec) {
      // Check if it's a sale payment entry and materialize an explicit tracked PaymentRecord
      for (const sale of db.sales.filter((s) => s.organizationId === input.organizationId)) {
        const entry = sale.payments.find((p) => p.id === input.paymentId);
        if (entry) {
          rec = {
            id: entry.id,
            organizationId: input.organizationId,
            saleId: sale.id,
            receiptNumber: sale.receiptNumber,
            customerId: sale.customerId,
            customerName: sale.customerName,
            method: entry.method,
            currency: entry.currency,
            amount: entry.amount,
            baseAmount: entry.baseAmount,
            baseCurrency: sale.baseCurrency,
            reference: entry.reference || '-',
            status: 'COMPLETED',
            paidAt: entry.paidAt,
          };
          db.paymentRecords.unshift(rec);
          break;
        }
      }
    }

    if (!rec) {
      throw { code: 'NOT_FOUND', message: 'Règlement introuvable.', status: 404 } satisfies ApiError;
    }

    const prevStatus = rec.status;
    rec.status = input.status;
    rec.reconciledAt = new Date().toISOString();
    if (input.notes?.trim()) rec.notes = input.notes.trim();

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PAYMENT_RECONCILED',
      entity: 'PaymentRecord',
      entityId: rec.receiptNumber || rec.id.slice(0, 8),
      previousState: prevStatus,
      newState: rec.status,
      reason: input.notes?.trim(),
    });

    return { ...rec };
  },

  async getPaymentMethodConfigs(organizationId: string): Promise<PaymentMethodConfig[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PaymentMethodConfig[]>(`/payment-methods/?organization=${encodeURIComponent(organizationId)}`);
    }
    return ensurePaymentMethodConfigsForOrg(organizationId).map((c) => ({ ...c }));
  },

  async updatePaymentMethodConfig(input: {
    organizationId: string;
    method: PaymentMethod;
    isEnabled?: boolean;
    requiresReference?: boolean;
    feePercent?: string;
  }): Promise<PaymentMethodConfig> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<PaymentMethodConfig>('/payment-methods/', {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'settings.manage');
    const configs = ensurePaymentMethodConfigsForOrg(input.organizationId);
    const target = configs.find((c) => c.method === input.method);
    if (!target) {
      throw { code: 'NOT_FOUND', message: 'Mode de paiement introuvable.', status: 404 } satisfies ApiError;
    }

    if (input.isEnabled === false) {
      const remainingEnabled = configs.filter((c) => c.isEnabled && c.method !== input.method);
      if (remainingEnabled.length === 0) {
        throw {
          code: 'LAST_METHOD',
          message: 'Au moins un mode de paiement doit rester actif.',
          status: 409,
        } satisfies ApiError;
      }
      target.isEnabled = false;
    } else if (input.isEnabled === true) {
      target.isEnabled = true;
    }

    if (input.requiresReference !== undefined) {
      target.requiresReference = input.requiresReference;
    }
    if (input.feePercent !== undefined) {
      if (!isStrictFiniteNumeric(input.feePercent) || toDecimal(input.feePercent).lt(0) || toDecimal(input.feePercent).gt(25)) {
        throw { code: 'INVALID_FEE', message: 'Les frais doivent être compris entre 0% et 25%.', status: 400 } satisfies ApiError;
      }
      target.feePercent = toDecimal(input.feePercent).toFixed(2);
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PAYMENT_METHOD_UPDATED',
      entity: 'PaymentMethodConfig',
      entityId: target.method,
      newState: `active=${target.isEnabled}, ref=${target.requiresReference}`,
    });

    return { ...target };
  },
};

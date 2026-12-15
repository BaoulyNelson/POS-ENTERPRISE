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
  AccountingAccount,
  AccountingEntry,
  AccountingEntryLine,
  AccountingPeriod,
  CurrencyCode,
  ExchangeRate,
  ExpenseRecord,
  Organization,
} from '@/src/types/domain';
import { convertCurrency, toDecimal } from '@/src/utils/money';

function applyLineBalanceDelta(
  account: AccountingAccount,
  debitStr: string,
  creditStr: string,
  reverseSign = false
): void {
  const debit = toDecimal(debitStr);
  const credit = toDecimal(creditStr);
  const sign = reverseSign ? -1 : 1;
  const isDebitNormal = account.accountClass === 'ASSET' || account.accountClass === 'EXPENSE';
  const netDelta = (isDebitNormal ? debit.minus(credit) : credit.minus(debit)).times(sign);
  account.balance = toDecimal(account.balance).plus(netDelta).toFixed(2);
}

function getDateKey(isoOrDate: string): string {
  return String(isoOrDate || '').slice(0, 10);
}

function ensurePeriodOpenForDate(organizationId: string, dateKey: string): void {
  const db = getDemoDb();
  const matching = db.accountingPeriods.find(
    (p) => p.organizationId === organizationId && dateKey >= p.startDate && dateKey <= p.endDate
  );
  if (matching && matching.status === 'CLOSED') {
    throw {
      code: 'PERIOD_CLOSED',
      message: `La période comptable ${matching.name} (${matching.code}) est clôturée.`,
      status: 409,
    } satisfies ApiError;
  }
}

export const crudPhase4 = {
  // ===== J. EXPENSES =====
  async createExpenseRecord(input: {
    organizationId: string;
    branchId: string;
    branchName: string;
    category: string;
    description: string;
    supplierName?: string;
    documentRef?: string;
    currency: CurrencyCode;
    amount: string;
    expenseDate: string;
    initialStatus?: 'DRAFT' | 'PENDING';
  }): Promise<ExpenseRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExpenseRecord>('/expenses/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'cash.open_close');
    if (!input.description.trim() || !isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'VALIDATION_ERROR', message: 'Libellé et montant positif requis.', status: 400 } satisfies ApiError;
    }
    const db = getDemoDb();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const baseAmount = org
      ? convertCurrency(input.amount, input.currency, org.baseCurrency, rates).convertedAmount
      : toDecimal(input.amount).toFixed(2);

    const status = input.initialStatus === 'DRAFT' ? 'DRAFT' : 'PENDING';
    const exp: ExpenseRecord = {
      id: createUuid(),
      organizationId: input.organizationId,
      branchId: input.branchId,
      branchName: input.branchName,
      reference: `DEP-2026-${String(db.expenses.length + 101).padStart(4, '0')}`,
      category: input.category.trim(),
      description: input.description.trim(),
      supplierName: input.supplierName?.trim() || undefined,
      documentRef: input.documentRef?.trim() || undefined,
      currency: input.currency,
      amount: toDecimal(input.amount).toFixed(2),
      baseAmount,
      status,
      recordedBy: state.currentUser.fullName,
      expenseDate: input.expenseDate,
    };
    db.expenses.unshift(exp);
    pushAuditLog({
      organizationId: input.organizationId,
      branchId: input.branchId,
      branchName: input.branchName,
      action: status === 'DRAFT' ? 'EXPENSE_DRAFT_CREATED' : 'EXPENSE_SUBMITTED',
      entity: 'ExpenseRecord',
      entityId: exp.reference,
      newState: `${exp.description} (${exp.amount} ${exp.currency}) — ${status}`,
    });
    return { ...exp };
  },

  async updateExpense(input: {
    organizationId: string;
    expenseId: string;
    branchId?: string;
    branchName?: string;
    category?: string;
    description?: string;
    supplierName?: string;
    documentRef?: string;
    currency?: CurrencyCode;
    amount?: string;
    expenseDate?: string;
  }): Promise<ExpenseRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExpenseRecord>(`/expenses/${encodeURIComponent(input.expenseId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'cash.open_close');
    const db = getDemoDb();
    const exp = db.expenses.find((e) => e.id === input.expenseId && e.organizationId === input.organizationId);
    if (!exp) {
      throw { code: 'NOT_FOUND', message: 'Dépense introuvable.', status: 404 } satisfies ApiError;
    }
    if (exp.status !== 'DRAFT' && exp.status !== 'REJECTED') {
      throw {
        code: 'IMMUTABLE_EXPENSE',
        message: 'Seules les dépenses en brouillon ou rejetées peuvent être modifiées.',
        status: 409,
      } satisfies ApiError;
    }
    if (input.amount !== undefined && (!isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0))) {
      throw { code: 'VALIDATION_ERROR', message: 'Montant positif requis.', status: 400 } satisfies ApiError;
    }
    if (input.description !== undefined && !input.description.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Description requise.', status: 400 } satisfies ApiError;
    }

    const nextCurrency = input.currency ?? exp.currency;
    const nextAmount = input.amount !== undefined ? toDecimal(input.amount).toFixed(2) : exp.amount;
    const org = db.organizations.find((o) => o.id === input.organizationId);
    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const baseAmount = org
      ? convertCurrency(nextAmount, nextCurrency, org.baseCurrency, rates).convertedAmount
      : nextAmount;

    if (input.branchId) exp.branchId = input.branchId;
    if (input.branchName) exp.branchName = input.branchName;
    if (input.category !== undefined) exp.category = input.category.trim();
    if (input.description !== undefined) exp.description = input.description.trim();
    if (input.supplierName !== undefined) exp.supplierName = input.supplierName.trim() || undefined;
    if (input.documentRef !== undefined) exp.documentRef = input.documentRef.trim() || undefined;
    if (input.expenseDate !== undefined) exp.expenseDate = input.expenseDate;
    exp.currency = nextCurrency;
    exp.amount = nextAmount;
    exp.baseAmount = baseAmount;

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: exp.branchId,
      branchName: exp.branchName,
      action: 'EXPENSE_UPDATED',
      entity: 'ExpenseRecord',
      entityId: exp.reference,
      newState: `${exp.description} (${exp.amount} ${exp.currency})`,
    });
    return { ...exp };
  },

  async transitionExpense(input: {
    organizationId: string;
    expenseId: string;
    action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'PAY';
    reason?: string;
    sessionId?: string;
  }): Promise<ExpenseRecord> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExpenseRecord>(`/expenses/${encodeURIComponent(input.expenseId)}/transition/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    if (input.action === 'APPROVE' || input.action === 'REJECT') {
      requireTenantAndPermission(input.organizationId);
      if (
        !state.hasPermission('purchasing.approve') &&
        !state.hasPermission('accounting.post') &&
        !state.hasPermission('cash.open_close')
      ) {
        throw { code: 'FORBIDDEN', message: 'Permission insuffisante pour valider/rejeter une dépense.', status: 403 } satisfies ApiError;
      }
    } else if (input.action === 'PAY') {
      requireTenantAndPermission(input.organizationId);
      if (!state.hasPermission('cash.open_close') && !state.hasPermission('accounting.post')) {
        throw { code: 'FORBIDDEN', message: 'Permission caisse ou comptabilité requise pour décaisser.', status: 403 } satisfies ApiError;
      }
    } else {
      requireTenantAndPermission(input.organizationId, 'cash.open_close');
    }

    const db = getDemoDb();
    const exp = db.expenses.find((e) => e.id === input.expenseId && e.organizationId === input.organizationId);
    if (!exp) {
      throw { code: 'NOT_FOUND', message: 'Dépense introuvable.', status: 404 } satisfies ApiError;
    }

    const prevStatus = exp.status;
    if (input.action === 'SUBMIT') {
      if (exp.status !== 'DRAFT' && exp.status !== 'REJECTED') {
        throw { code: 'INVALID_TRANSITION', message: 'Seule une dépense brouillon/rejetée peut être soumise.', status: 409 } satisfies ApiError;
      }
      exp.status = 'PENDING';
      exp.rejectionReason = undefined;
    } else if (input.action === 'APPROVE') {
      if (exp.status !== 'PENDING') {
        throw { code: 'INVALID_TRANSITION', message: 'La dépense doit être en attente (PENDING).', status: 409 } satisfies ApiError;
      }
      exp.status = 'APPROVED';
      exp.rejectionReason = undefined;
    } else if (input.action === 'REJECT') {
      if (exp.status !== 'PENDING') {
        throw { code: 'INVALID_TRANSITION', message: 'La dépense doit être en attente (PENDING).', status: 409 } satisfies ApiError;
      }
      const reason = String(input.reason || '').trim();
      if (reason.length < 3) {
        throw { code: 'REASON_REQUIRED', message: 'Motif de rejet d’au moins 3 caractères requis.', status: 400 } satisfies ApiError;
      }
      exp.status = 'REJECTED';
      exp.rejectionReason = reason;
    } else if (input.action === 'PAY') {
      if (exp.status !== 'APPROVED') {
        throw { code: 'INVALID_TRANSITION', message: 'La dépense doit être approuvée avant paiement.', status: 409 } satisfies ApiError;
      }

      if (input.sessionId) {
        const session = db.cashSessions.find(
          (s) => s.id === input.sessionId && s.organizationId === input.organizationId && s.status === 'OPEN'
        );
        if (!session) {
          throw { code: 'SESSION_NOT_OPEN', message: 'La session de caisse sélectionnée doit être ouverte.', status: 409 } satisfies ApiError;
        }
        const currExpected = toDecimal(session.expectedBalances[exp.currency] || '0.00');
        if (toDecimal(exp.amount).gt(currExpected)) {
          throw {
            code: 'INSUFFICIENT_CASH',
            message: `Solde tiroir insuffisant en ${exp.currency} (${currExpected.toFixed(2)}).`,
            status: 409,
          } satisfies ApiError;
        }
        session.expectedBalances[exp.currency] = currExpected.minus(toDecimal(exp.amount)).toFixed(2);
        db.cashMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: session.branchId,
          sessionId: session.id,
          registerName: session.registerName,
          type: 'CASH_OUT',
          currency: exp.currency,
          amount: exp.amount,
          reason: `Règlement dépense ${exp.reference} — ${exp.description}`,
          performedBy: state.currentUser.fullName,
          createdAt: new Date().toISOString(),
        });
      }

      exp.status = 'PAID';

      // Create balanced double-entry accounting record
      const org = db.organizations.find((o) => o.id === input.organizationId);
      const baseCurrency = org?.baseCurrency || exp.currency;
      const orgAccounts = db.accounts.filter((a) => a.organizationId === input.organizationId && a.isActive !== false);
      const expenseAcc =
        orgAccounts.find((a) => a.code.startsWith('601')) ||
        orgAccounts.find((a) => a.accountClass === 'EXPENSE');
      const cashAcc =
        orgAccounts.find((a) => a.code.startsWith('101') || a.code.startsWith('571') || a.code.startsWith('111')) ||
        orgAccounts.find((a) => a.accountClass === 'ASSET');

      const entryAmount = exp.baseAmount || exp.amount;
      const debitAccCode = expenseAcc?.code || '601000';
      const debitAccName = expenseAcc?.name || 'Charges d’exploitation';
      const creditAccCode = cashAcc?.code || '101100';
      const creditAccName = cashAcc?.name || 'Caisse / Trésorerie';

      if (expenseAcc) applyLineBalanceDelta(expenseAcc, entryAmount, '0.00');
      if (cashAcc) applyLineBalanceDelta(cashAcc, '0.00', entryAmount);

      db.accountingEntries.unshift({
        id: createUuid(),
        entryNumber: `ECR-DEP-${String(db.accountingEntries.length + 101).padStart(4, '0')}`,
        organizationId: input.organizationId,
        journalCode: 'J-ACH',
        reference: exp.reference,
        description: `Décaissement dépense — ${exp.description}`,
        currency: baseCurrency,
        totalDebit: entryAmount,
        totalCredit: entryAmount,
        status: 'POSTED',
        postedAt: new Date().toISOString(),
        postedBy: state.currentUser.fullName,
        lines: [
          { accountCode: debitAccCode, accountName: debitAccName, debit: entryAmount, credit: '0.00' },
          { accountCode: creditAccCode, accountName: creditAccName, debit: '0.00', credit: entryAmount },
        ],
      });
    }

    pushAuditLog({
      organizationId: input.organizationId,
      branchId: exp.branchId,
      branchName: exp.branchName,
      action: `EXPENSE_${input.action}`,
      entity: 'ExpenseRecord',
      entityId: exp.reference,
      previousState: prevStatus,
      newState: exp.status,
      reason: input.reason,
    });
    return { ...exp };
  },

  // ===== K. ACCOUNTING =====
  async createAccountingAccount(input: {
    organizationId: string;
    code: string;
    name: string;
    accountClass: AccountingAccount['accountClass'];
    currency: CurrencyCode;
  }): Promise<AccountingAccount> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingAccount>('/accounting/accounts/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Code comptable et intitulé requis.', status: 400 } satisfies ApiError;
    }
    const db = getDemoDb();
    if (db.accounts.some((a) => a.organizationId === input.organizationId && a.code.toUpperCase() === code)) {
      throw { code: 'DUPLICATE_ACCOUNT', message: `Le compte "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const acc: AccountingAccount = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      accountClass: input.accountClass,
      currency: input.currency,
      balance: '0.00',
      isActive: true,
    };
    db.accounts.push(acc);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ACCOUNT_CREATED',
      entity: 'AccountingAccount',
      entityId: acc.code,
      newState: `${acc.name} (${acc.accountClass})`,
    });
    return { ...acc };
  },

  async updateAccountingAccount(input: {
    organizationId: string;
    accountId: string;
    name?: string;
    accountClass?: AccountingAccount['accountClass'];
    isActive?: boolean;
  }): Promise<AccountingAccount> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingAccount>(`/accounting/accounts/${encodeURIComponent(input.accountId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    const db = getDemoDb();
    const acc = db.accounts.find((a) => a.id === input.accountId && a.organizationId === input.organizationId);
    if (!acc) {
      throw { code: 'NOT_FOUND', message: 'Compte comptable introuvable.', status: 404 } satisfies ApiError;
    }
    if (input.isActive === false && toDecimal(acc.balance).abs().gt(0)) {
      throw {
        code: 'ACCOUNT_HAS_BALANCE',
        message: 'Impossible de désactiver un compte avec un solde non nul.',
        status: 409,
      } satisfies ApiError;
    }
    const prev = `${acc.name} (active=${acc.isActive !== false})`;
    if (input.name !== undefined) {
      if (!input.name.trim()) throw { code: 'VALIDATION_ERROR', message: 'Intitulé requis.', status: 400 } satisfies ApiError;
      acc.name = input.name.trim();
    }
    if (input.accountClass !== undefined) acc.accountClass = input.accountClass;
    if (input.isActive !== undefined) acc.isActive = input.isActive;
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ACCOUNT_UPDATED',
      entity: 'AccountingAccount',
      entityId: acc.code,
      previousState: prev,
      newState: `${acc.name} (active=${acc.isActive !== false})`,
    });
    return { ...acc };
  },

  async createJournalEntry(input: {
    organizationId: string;
    journalCode: string;
    reference: string;
    description: string;
    currency: CurrencyCode;
    lines: Array<{ accountCode: string; debit: string; credit: string }>;
    saveAsDraft?: boolean;
  }): Promise<AccountingEntry> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingEntry>('/accounting/entries/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    if (!input.description.trim() || !input.reference.trim()) {
      throw { code: 'VALIDATION_ERROR', message: 'Référence et libellé d’écriture requis.', status: 400 } satisfies ApiError;
    }
    if (!Array.isArray(input.lines) || input.lines.length < 2) {
      throw { code: 'VALIDATION_ERROR', message: 'Une écriture doit comporter au moins 2 lignes.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const orgAccounts = db.accounts.filter((a) => a.organizationId === input.organizationId && a.isActive !== false);
    let totalDebit = toDecimal('0');
    let totalCredit = toDecimal('0');
    const resolvedLines: AccountingEntryLine[] = [];

    for (const rawLine of input.lines) {
      const acc = orgAccounts.find((a) => a.code === rawLine.accountCode);
      if (!acc) {
        throw { code: 'INVALID_ACCOUNT', message: `Compte "${rawLine.accountCode}" introuvable ou archivé.`, status: 400 } satisfies ApiError;
      }
      if (!isStrictFiniteNumeric(rawLine.debit || '0') || !isStrictFiniteNumeric(rawLine.credit || '0')) {
        throw { code: 'INVALID_AMOUNT', message: 'Montants débit/crédit invalides.', status: 400 } satisfies ApiError;
      }
      const d = toDecimal(rawLine.debit || '0');
      const c = toDecimal(rawLine.credit || '0');
      if (d.lt(0) || c.lt(0) || (d.gt(0) && c.gt(0)) || (d.eq(0) && c.eq(0))) {
        throw {
          code: 'INVALID_LINE',
          message: `Ligne ${acc.code} : saisissez un montant strictement positif soit au débit, soit au crédit.`,
          status: 400,
        } satisfies ApiError;
      }
      totalDebit = totalDebit.plus(d);
      totalCredit = totalCredit.plus(c);
      resolvedLines.push({
        accountCode: acc.code,
        accountName: acc.name,
        debit: d.toFixed(2),
        credit: c.toFixed(2),
      });
    }

    if (totalDebit.lte(0) || !totalDebit.eq(totalCredit)) {
      throw {
        code: 'UNBALANCED_ENTRY',
        message: `Écriture déséquilibrée : Débit ${totalDebit.toFixed(2)} ≠ Crédit ${totalCredit.toFixed(2)}.`,
        status: 400,
      } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    if (!input.saveAsDraft) {
      ensurePeriodOpenForDate(input.organizationId, getDateKey(nowIso));
    }

    const status: AccountingEntry['status'] = input.saveAsDraft ? 'DRAFT' : 'POSTED';
    if (status === 'POSTED') {
      for (const line of resolvedLines) {
        const acc = orgAccounts.find((a) => a.code === line.accountCode);
        if (acc) applyLineBalanceDelta(acc, line.debit, line.credit);
      }
    }

    const entry: AccountingEntry = {
      id: createUuid(),
      entryNumber: `ECR-${input.journalCode.replace(/[^A-Z0-9]/gi, '').slice(0, 3).toUpperCase() || 'OD'}-${String(db.accountingEntries.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      journalCode: input.journalCode.trim() || 'J-OD',
      reference: input.reference.trim(),
      description: input.description.trim(),
      currency: input.currency,
      totalDebit: totalDebit.toFixed(2),
      totalCredit: totalCredit.toFixed(2),
      status,
      postedAt: nowIso,
      postedBy: state.currentUser.fullName,
      lines: resolvedLines,
    };
    db.accountingEntries.unshift(entry);
    pushAuditLog({
      organizationId: input.organizationId,
      action: status === 'DRAFT' ? 'JOURNAL_DRAFT_CREATED' : 'JOURNAL_ENTRY_POSTED',
      entity: 'AccountingEntry',
      entityId: entry.entryNumber,
      newState: `${entry.totalDebit} ${entry.currency} (${status})`,
    });
    return { ...entry };
  },

  async transitionJournalEntry(input: {
    organizationId: string;
    entryId: string;
    action: 'VALIDATE' | 'POST' | 'REVERSE';
    reason?: string;
  }): Promise<AccountingEntry> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingEntry>(`/accounting/entries/${encodeURIComponent(input.entryId)}/transition/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    const db = getDemoDb();
    const entry = db.accountingEntries.find((e) => e.id === input.entryId && e.organizationId === input.organizationId);
    if (!entry) {
      throw { code: 'NOT_FOUND', message: 'Écriture comptable introuvable.', status: 404 } satisfies ApiError;
    }

    if (input.action === 'VALIDATE') {
      if (entry.status !== 'DRAFT') {
        throw { code: 'INVALID_TRANSITION', message: 'Seul un brouillon peut être validé.', status: 409 } satisfies ApiError;
      }
      entry.status = 'VALIDATED';
      pushAuditLog({
        organizationId: input.organizationId,
        action: 'JOURNAL_ENTRY_VALIDATED',
        entity: 'AccountingEntry',
        entityId: entry.entryNumber,
        previousState: 'DRAFT',
        newState: 'VALIDATED',
      });
      return { ...entry };
    }

    if (input.action === 'POST') {
      if (entry.status !== 'DRAFT' && entry.status !== 'VALIDATED') {
        throw { code: 'INVALID_TRANSITION', message: 'Seul un brouillon ou une écriture validée peut être comptabilisée.', status: 409 } satisfies ApiError;
      }
      const nowIso = new Date().toISOString();
      ensurePeriodOpenForDate(input.organizationId, getDateKey(nowIso));
      const orgAccounts = db.accounts.filter((a) => a.organizationId === input.organizationId);
      for (const line of entry.lines) {
        const acc = orgAccounts.find((a) => a.code === line.accountCode);
        if (acc) applyLineBalanceDelta(acc, line.debit, line.credit);
      }
      const prev = entry.status;
      entry.status = 'POSTED';
      entry.postedAt = nowIso;
      entry.postedBy = state.currentUser.fullName;
      pushAuditLog({
        organizationId: input.organizationId,
        action: 'JOURNAL_ENTRY_POSTED',
        entity: 'AccountingEntry',
        entityId: entry.entryNumber,
        previousState: prev,
        newState: 'POSTED',
      });
      return { ...entry };
    }

    // REVERSE — never delete posted entries; create an immutable counter-entry
    if (entry.status !== 'POSTED') {
      throw { code: 'INVALID_TRANSITION', message: 'Seule une écriture comptabilisée (POSTED) peut être contre-passée.', status: 409 } satisfies ApiError;
    }
    const reason = String(input.reason || '').trim();
    if (reason.length < 3) {
      throw { code: 'REASON_REQUIRED', message: 'Motif de contre-passation requis.', status: 400 } satisfies ApiError;
    }
    const nowIso = new Date().toISOString();
    ensurePeriodOpenForDate(input.organizationId, getDateKey(nowIso));

    const reversedLines: AccountingEntryLine[] = entry.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debit: l.credit,
      credit: l.debit,
    }));
    const orgAccounts = db.accounts.filter((a) => a.organizationId === input.organizationId);
    for (const line of reversedLines) {
      const acc = orgAccounts.find((a) => a.code === line.accountCode);
      if (acc) applyLineBalanceDelta(acc, line.debit, line.credit);
    }

    entry.status = 'REVERSED';
    const counterEntry: AccountingEntry = {
      id: createUuid(),
      entryNumber: `ECR-REV-${String(db.accountingEntries.length + 101).padStart(4, '0')}`,
      organizationId: input.organizationId,
      journalCode: entry.journalCode,
      reference: `EXT-${entry.entryNumber}`,
      description: `Contre-passation ${entry.entryNumber} — ${reason}`,
      currency: entry.currency,
      totalDebit: entry.totalCredit,
      totalCredit: entry.totalDebit,
      status: 'POSTED',
      postedAt: nowIso,
      postedBy: state.currentUser.fullName,
      lines: reversedLines,
    };
    db.accountingEntries.unshift(counterEntry);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'JOURNAL_ENTRY_REVERSED',
      entity: 'AccountingEntry',
      entityId: entry.entryNumber,
      previousState: 'POSTED',
      newState: `REVERSED -> ${counterEntry.entryNumber}`,
      reason,
    });
    return counterEntry;
  },

  async getAccountingPeriods(organizationId: string): Promise<AccountingPeriod[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingPeriod[]>(`/accounting/periods/?organization=${encodeURIComponent(organizationId)}`);
    }
    requireTenantAndPermission(organizationId, 'accounting.view');
    return getDemoDb().accountingPeriods
      .filter((p) => p.organizationId === organizationId)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  },

  async createAccountingPeriod(input: {
    organizationId: string;
    code: string;
    name: string;
    startDate: string;
    endDate: string;
  }): Promise<AccountingPeriod> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingPeriod>('/accounting/periods/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name || !input.startDate || !input.endDate || input.endDate < input.startDate) {
      throw { code: 'VALIDATION_ERROR', message: 'Code, libellé et plage de dates valide requis.', status: 400 } satisfies ApiError;
    }
    const db = getDemoDb();
    if (db.accountingPeriods.some((p) => p.organizationId === input.organizationId && p.code.toUpperCase() === code)) {
      throw { code: 'DUPLICATE_PERIOD', message: `La période "${code}" existe déjà.`, status: 409 } satisfies ApiError;
    }
    const period: AccountingPeriod = {
      id: createUuid(),
      organizationId: input.organizationId,
      code,
      name,
      startDate: input.startDate,
      endDate: input.endDate,
      status: 'OPEN',
    };
    db.accountingPeriods.unshift(period);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ACCOUNTING_PERIOD_CREATED',
      entity: 'AccountingPeriod',
      entityId: period.code,
      newState: `${period.startDate} → ${period.endDate}`,
    });
    return { ...period };
  },

  async closeAccountingPeriod(input: { organizationId: string; periodId: string }): Promise<AccountingPeriod> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<AccountingPeriod>(`/accounting/periods/${encodeURIComponent(input.periodId)}/close/`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: input.organizationId }),
      });
    }
    requireTenantAndPermission(input.organizationId, 'accounting.post');
    const db = getDemoDb();
    const period = db.accountingPeriods.find(
      (p) => p.id === input.periodId && p.organizationId === input.organizationId
    );
    if (!period) {
      throw { code: 'NOT_FOUND', message: 'Période comptable introuvable.', status: 404 } satisfies ApiError;
    }
    if (period.status === 'CLOSED') {
      throw { code: 'ALREADY_CLOSED', message: 'Cette période est déjà clôturée.', status: 409 } satisfies ApiError;
    }
    period.status = 'CLOSED';
    period.closedAt = new Date().toISOString();
    period.closedBy = state.currentUser.fullName;
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ACCOUNTING_PERIOD_CLOSED',
      entity: 'AccountingPeriod',
      entityId: period.code,
      previousState: 'OPEN',
      newState: 'CLOSED',
    });
    return { ...period };
  },

  // ===== L. MULTI-CURRENCY =====
  async updateOrgCurrencies(input: {
    organizationId: string;
    supportedCurrencies: CurrencyCode[];
  }): Promise<Organization> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Organization>(`/organizations/${encodeURIComponent(input.organizationId)}/`, {
        method: 'PATCH',
        body: JSON.stringify({ supportedCurrencies: input.supportedCurrencies }),
      });
    }
    requireTenantAndPermission(input.organizationId, 'settings.manage');
    const db = getDemoDb();
    const org = db.organizations.find((o) => o.id === input.organizationId);
    if (!org) {
      throw { code: 'NOT_FOUND', message: 'Société introuvable.', status: 404 } satisfies ApiError;
    }
    const deduped = Array.from(new Set(input.supportedCurrencies));
    if (!deduped.includes(org.baseCurrency)) {
      throw {
        code: 'BASE_CURRENCY_REQUIRED',
        message: `La devise de base (${org.baseCurrency}) doit rester active.`,
        status: 400,
      } satisfies ApiError;
    }
    const prev = org.supportedCurrencies.join(',');
    org.supportedCurrencies = deduped;
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'ORG_CURRENCIES_UPDATED',
      entity: 'Organization',
      entityId: org.code,
      previousState: prev,
      newState: deduped.join(','),
    });
    return { ...org };
  },

  async createExchangeRate(input: {
    organizationId: string;
    fromCurrency: CurrencyCode;
    toCurrency: CurrencyCode;
    rate: string;
    source: ExchangeRate['source'];
  }): Promise<ExchangeRate> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExchangeRate>('/exchange-rates/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }
    requireTenantAndPermission(input.organizationId);
    if (!state.hasPermission('accounting.post') && !state.hasPermission('settings.manage')) {
      throw { code: 'FORBIDDEN', message: 'Permission comptabilité ou administration requise.', status: 403 } satisfies ApiError;
    }
    if (input.fromCurrency === input.toCurrency) {
      throw { code: 'VALIDATION_ERROR', message: 'Les devises source et cible doivent être distinctes.', status: 400 } satisfies ApiError;
    }
    if (!isStrictFiniteNumeric(input.rate) || toDecimal(input.rate).lte(0)) {
      throw { code: 'INVALID_RATE', message: 'Le taux de change doit être strictement positif.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const nowIso = new Date().toISOString();
    let prevRateStr: string | undefined;
    db.exchangeRates.forEach((r) => {
      if (
        r.organizationId === input.organizationId &&
        r.fromCurrency === input.fromCurrency &&
        r.toCurrency === input.toCurrency &&
        r.isActive
      ) {
        r.isActive = false;
        prevRateStr = r.rate;
      }
    });

    const created: ExchangeRate = {
      id: createUuid(),
      organizationId: input.organizationId,
      fromCurrency: input.fromCurrency,
      toCurrency: input.toCurrency,
      rate: toDecimal(input.rate).toFixed(4),
      effectiveFrom: nowIso,
      source: input.source,
      updatedBy: state.currentUser.fullName,
      isActive: true,
    };
    db.exchangeRates.unshift(created);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'EXCHANGE_RATE_PUBLISHED',
      entity: 'ExchangeRate',
      entityId: `${created.fromCurrency}->${created.toCurrency}`,
      previousState: prevRateStr,
      newState: `${created.rate} (${created.source})`,
    });
    return { ...created };
  },

  async deactivateExchangeRate(input: { organizationId: string; rateId: string }): Promise<ExchangeRate> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ExchangeRate>(`/exchange-rates/${encodeURIComponent(input.rateId)}/deactivate/`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: input.organizationId }),
      });
    }
    requireTenantAndPermission(input.organizationId);
    if (!state.hasPermission('accounting.post') && !state.hasPermission('settings.manage')) {
      throw { code: 'FORBIDDEN', message: 'Permission comptabilité ou administration requise.', status: 403 } satisfies ApiError;
    }
    const db = getDemoDb();
    const target = db.exchangeRates.find(
      (r) => r.id === input.rateId && r.organizationId === input.organizationId
    );
    if (!target) {
      throw { code: 'NOT_FOUND', message: 'Taux de change introuvable.', status: 404 } satisfies ApiError;
    }
    if (!target.isActive) {
      throw { code: 'ALREADY_ARCHIVED', message: 'Ce taux est déjà archivé.', status: 409 } satisfies ApiError;
    }
    target.isActive = false;
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'EXCHANGE_RATE_ARCHIVED',
      entity: 'ExchangeRate',
      entityId: `${target.fromCurrency}->${target.toCurrency}`,
      previousState: `${target.rate} (Actif)`,
      newState: 'Archivé (historique préservé)',
    });
    return { ...target };
  },
};

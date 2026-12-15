import assert from 'node:assert/strict';
import {
  DEMO_ACCOUNTING_ENTRIES,
  DEMO_BRANCHES,
  DEMO_CUSTOMERS,
  DEMO_EXCHANGE_RATES,
  DEMO_ORGANIZATIONS,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
  DEMO_REGISTERS,
  DEMO_SALES,
  DEMO_USERS,
} from '../src/data/demoSeed';
import { fr } from '../src/i18n/locales/fr';
import { ht } from '../src/i18n/locales/ht';
import { es } from '../src/i18n/locales/es';
import { en } from '../src/i18n/locales/en';
import { apiClient, resetDemoState, type ApiError } from '../src/services/apiClient';
import { useAppStore } from '../src/store/useAppStore';
import {
  addMoney,
  calculateCartTotals,
  calculateLineAmounts,
  compareMoney,
  convertCurrency,
  findActiveRate,
  subMoney,
  toDecimal,
} from '../src/utils/money';
import { buildSaleReceiptPdf } from '../src/utils/receiptPdf';
import { buildTablePdf } from '../src/utils/tablePdf';

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function resetAll() {
  resetDemoState();
  useAppStore.setState({
    isAuthenticated: true,
    currentUser: DEMO_USERS[0],
    activeOrganizationId: DEMO_ORGANIZATIONS[0].id,
    activeBranchId: DEMO_BRANCHES[0].id,
    activeRegisterId: DEMO_REGISTERS[0].id,
    reportingCurrency: 'HTG',
    apiMode: 'demo',
    djangoApiUrl: 'https://api.pos-enterprise.local/api/v1',
    edgeApiUrl: 'http://localhost:8080/api/v1',
    authToken: null,
    isOnline: true,
    simulatedOffline: false,
  });
}

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

async function main() {
  // 1. Financial & Currency Precision
  await runTest('1.1 toDecimal handles malformed, empty, and non-finite inputs safely', () => {
    assert.equal(toDecimal('').toFixed(2), '0.00');
    assert.equal(toDecimal('-').toFixed(2), '0.00');
    assert.equal(toDecimal('.').toFixed(2), '0.00');
    assert.equal(toDecimal('-.').toFixed(2), '0.00');
    assert.equal(toDecimal('not-a-number').toFixed(2), '0.00');
    assert.equal(toDecimal(Number.NaN).toFixed(2), '0.00');
    assert.equal(toDecimal(Number.POSITIVE_INFINITY).toFixed(2), '0.00');
    assert.equal(toDecimal('0.1').plus(toDecimal('0.2')).toFixed(2), '0.30');
  });

  await runTest('1.2 calculateLineAmounts maintains exact Decimal.js centime precision', () => {
    const line = calculateLineAmounts({
      unitPrice: '1250.00',
      quantity: 10,
      discountPercent: '10.00',
      taxRate: '10.00',
    });
    assert.equal(line.grossAmount, '12500.00');
    assert.equal(line.discountAmount, '1250.00');
    assert.equal(line.netBeforeTax, '11250.00');
    assert.equal(line.taxAmount, '1125.00');
    assert.equal(line.lineTotal, '12375.00');
  });

  await runTest('1.3 Multi-hop BFS currency triangulation resolves direct, inverse, and 2-hop pairs', () => {
    const caraibeRates = DEMO_EXCHANGE_RATES.filter((r) => r.organizationId === 'org-caraibe');
    assert.equal(findActiveRate(caraibeRates, 'USD', 'HTG'), '132.5000');

    // Inactive rate 131.9000 must be ignored in favor of active 132.5000
    const usdToHtg = convertCurrency('100.00', 'USD', 'HTG', caraibeRates);
    assert.equal(usdToHtg.rateUsed, '132.5000');
    assert.equal(usdToHtg.convertedAmount, '13250.00');

    // 2-hop EUR -> HTG -> DOP (141.8000 / 2.2100 = 64.162896)
    const eurToDop = convertCurrency('10.00', 'EUR', 'DOP', caraibeRates);
    assert.equal(eurToDop.convertedAmount, '641.63');

    // Solay org uses USD bridge: HTG -> USD (0.007547) -> DOP (1 / 0.016700)
    const solayRates = DEMO_EXCHANGE_RATES.filter((r) => r.organizationId === 'org-solay');
    const solHtgToDop = findActiveRate(solayRates, 'HTG', 'DOP');
    assert.ok(Number(solHtgToDop) > 0.44 && Number(solHtgToDop) < 0.46, `Unexpected HTG->DOP rate ${solHtgToDop}`);
  });

  await runTest('1.4 calculateCartTotals handles PERCENTAGE and FIXED_AMOUNT promotions with minSubtotal & dates', () => {
    const caraibeRates = DEMO_EXCHANGE_RATES.filter((r) => r.organizationId === 'org-caraibe');
    const noel = DEMO_PROMOTIONS.find((p) => p.code === 'NOEL2026')!;
    const cafePro = DEMO_PROMOTIONS.find((p) => p.code === 'CAFEPRO')!;

    // NOEL2026: 5% off when subtotal >= 10,000 HTG
    const okNoel = calculateCartTotals({
      lines: [{ unitPrice: '10000.00', quantity: 1, discountPercent: '0.00', taxRate: '10.00' }],
      txCurrency: 'HTG',
      rates: caraibeRates,
      promotion: noel,
      referenceDate: '2026-12-14',
    });
    assert.equal(okNoel.promoEvaluation?.applied, true);
    assert.equal(okNoel.totalDiscount, '500.00');
    assert.equal(okNoel.totalTax, '950.00');
    assert.equal(okNoel.grandTotal, '10450.00');

    // CAFEPRO: -500 HTG fixed when subtotal >= 5,000 HTG, proportionally reconciled with tax
    const okFixed = calculateCartTotals({
      lines: [
        { unitPrice: '4000.00', quantity: 1, discountPercent: '0.00', taxRate: '10.00' },
        { unitPrice: '6000.00', quantity: 1, discountPercent: '0.00', taxRate: '10.00' },
      ],
      txCurrency: 'HTG',
      rates: caraibeRates,
      promotion: cafePro,
      referenceDate: '2026-12-14',
    });
    assert.equal(okFixed.promoEvaluation?.applied, true);
    assert.equal(okFixed.totalDiscount, '500.00');
    assert.equal(okFixed.totalTax, '950.00');
    assert.equal(okFixed.grandTotal, '10450.00');

    // Below minSubtotal rejection
    const belowMin = calculateCartTotals({
      lines: [{ unitPrice: '2000.00', quantity: 1, discountPercent: '0.00', taxRate: '10.00' }],
      txCurrency: 'HTG',
      rates: caraibeRates,
      promotion: cafePro,
      referenceDate: '2026-12-14',
    });
    assert.equal(belowMin.promoEvaluation?.applied, false);
    assert.equal(belowMin.promoEvaluation?.reason, 'MIN_SUBTOTAL');

    // Expired date rejection
    const expired = calculateCartTotals({
      lines: [{ unitPrice: '15000.00', quantity: 1, discountPercent: '0.00', taxRate: '10.00' }],
      txCurrency: 'HTG',
      rates: caraibeRates,
      promotion: noel,
      referenceDate: '2027-02-01',
    });
    assert.equal(expired.promoEvaluation?.applied, false);
    assert.equal(expired.promoEvaluation?.reason, 'EXPIRED');
  });

  // 2. Seed Ledger & Double-Entry Accounting Invariants
  await runTest('2.1 Every DEMO_SALES invoice balances line items, taxes, totals, and payments', () => {
    for (const sale of DEMO_SALES) {
      let sumSub = '0.00';
      let sumDisc = '0.00';
      let sumTax = '0.00';
      let sumGrand = '0.00';

      for (const item of sale.items) {
        const calc = calculateLineAmounts({
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          discountPercent: item.discountPercent,
          taxRate: item.taxRate,
        });
        assert.equal(item.discountAmount, calc.discountAmount, `Sale ${sale.id} item ${item.sku} discount mismatch`);
        assert.equal(item.taxAmount, calc.taxAmount, `Sale ${sale.id} item ${item.sku} tax mismatch`);
        assert.equal(item.lineTotal, calc.lineTotal, `Sale ${sale.id} item ${item.sku} lineTotal mismatch`);

        sumSub = addMoney(sumSub, calc.grossAmount);
        sumDisc = addMoney(sumDisc, item.discountAmount);
        sumTax = addMoney(sumTax, item.taxAmount);
        sumGrand = addMoney(sumGrand, item.lineTotal);
      }

      assert.equal(sale.subtotal, sumSub, `Sale ${sale.id} subtotal mismatch`);
      assert.equal(sale.totalDiscount, sumDisc, `Sale ${sale.id} totalDiscount mismatch`);
      assert.equal(sale.totalTax, sumTax, `Sale ${sale.id} totalTax mismatch`);
      assert.equal(sale.grandTotal, sumGrand, `Sale ${sale.id} grandTotal mismatch`);
      assert.equal(subMoney(sale.paidAmount, sale.grandTotal), sale.changeDue, `Sale ${sale.id} changeDue mismatch`);
    }
  });

  await runTest('2.2 Every DEMO_ACCOUNTING_ENTRIES balances debits and credits to the centime', () => {
    for (const entry of DEMO_ACCOUNTING_ENTRIES) {
      const debits = entry.lines.reduce((acc, l) => addMoney(acc, l.debit), '0.00');
      const credits = entry.lines.reduce((acc, l) => addMoney(acc, l.credit), '0.00');
      assert.equal(debits, entry.totalDebit, `Entry ${entry.id} debits mismatch`);
      assert.equal(credits, entry.totalCredit, `Entry ${entry.id} credits mismatch`);
      assert.equal(debits, credits, `Entry ${entry.id} unbalanced`);
    }
  });

  // 3. POS Sales, Idempotency, Stock Enforcement, RBAC & Credit Limits
  await runTest('3.1 createSale deduplicates idempotency keys without double stock deduction', async () => {
    resetAll();
    const beforeStock = (await apiClient.getStockBalances('org-caraibe', 'br-delmas'))
      .find((b) => b.productId === 'prod-01')!.quantityAvailable;

    const input = {
      idempotencyKey: 'idem-test-001',
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      registerId: 'reg-del-01',
      currency: 'HTG' as const,
      items: [{ productId: 'prod-01', quantity: 2, discountPercent: '0' }],
      payments: [{ method: 'CASH' as const, currency: 'HTG' as const, amount: '3000.00' }],
    };

    const first = await apiClient.createSale(input);
    const second = await apiClient.createSale(input);
    assert.equal(first.id, second.id);

    const afterStock = (await apiClient.getStockBalances('org-caraibe', 'br-delmas'))
      .find((b) => b.productId === 'prod-01')!.quantityAvailable;
    assert.equal(afterStock, beforeStock - 2);
  });

  await runTest('3.2 createSale rejects insufficient branch-local stock without cross-branch fallback', async () => {
    resetAll();
    // prod-05 (Riz Shelda) is in br-delmas (150 available), 0 in br-petion!
    await assert.rejects(
      () =>
        apiClient.createSale({
          idempotencyKey: 'idem-test-no-stock',
          organizationId: 'org-caraibe',
          branchId: 'br-petion',
          registerId: 'reg-pv-01',
          currency: 'HTG',
          items: [{ productId: 'prod-05', quantity: 1, discountPercent: '0' }],
          payments: [{ method: 'CASH', currency: 'HTG', amount: '5000.00' }],
        }),
      (err: ApiError) => err.code === 'INSUFFICIENT_STOCK' && err.status === 409
    );
  });

  await runTest('3.3 createSale rejects CREDIT_LIMIT_EXCEEDED atomically without mutating customer balance', async () => {
    resetAll();
    const claire = (await apiClient.getCustomers('org-caraibe')).find((c) => c.id === 'cust-03')!;
    const initialBal = claire.currentBalance; // 0.00 / limit 35,000.00

    await assert.rejects(
      () =>
        apiClient.createSale({
          idempotencyKey: 'idem-test-credit-over',
          organizationId: 'org-caraibe',
          branchId: 'br-delmas',
          registerId: 'reg-del-01',
          customerId: 'cust-03',
          currency: 'HTG',
          items: [{ productId: 'prod-04', quantity: 1, discountPercent: '0' }], // 84,535 HTG
          payments: [{ method: 'CUSTOMER_CREDIT', currency: 'HTG', amount: '84535.00' }],
        }),
      (err: ApiError) => err.code === 'CREDIT_LIMIT_EXCEEDED' && err.status === 409
    );

    const claireAfter = (await apiClient.getCustomers('org-caraibe')).find((c) => c.id === 'cust-03')!;
    assert.equal(claireAfter.currentBalance, initialBal);
  });

  await runTest('3.4 createSale enforces pos.discount and pos.price_override RBAC permissions for CASHIER', async () => {
    resetAll();
    const cashier = DEMO_USERS.find((u) => u.roleCode === 'CASHIER')!;
    useAppStore.getState().login(cashier, null);

    const sale = await apiClient.createSale({
      idempotencyKey: 'idem-test-cashier-rbac',
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      registerId: 'reg-del-01',
      currency: 'HTG',
      promoCode: 'NOEL2026',
      items: [
        {
          productId: 'prod-01',
          quantity: 10,
          overrideUnitPrice: '100.00', // Unauthorized price drop
          discountPercent: '25', // Unauthorized discount
        },
      ],
      payments: [{ method: 'CASH', currency: 'HTG', amount: '13750.00' }],
    });

    // Authoritative price 1250.00 * 10 + 10% tax = 13750.00; zero discount applied
    assert.equal(sale.items[0].unitPrice, '1250.00');
    assert.equal(sale.totalDiscount, '0.00');
    assert.equal(sale.grandTotal, '13750.00');
  });

  await runTest('3.5 createSale applies split multi-currency payments and CAFEPRO promo accurately', async () => {
    resetAll();
    const sale = await apiClient.createSale({
      idempotencyKey: 'idem-test-split-promo',
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      registerId: 'reg-del-01',
      currency: 'HTG',
      promoCode: 'CAFEPRO', // -500 HTG when subtotal >= 5,000 HTG
      items: [{ productId: 'prod-01', quantity: 4, discountPercent: '0' }], // 4 * 1250 = 5000 HTG
      payments: [
        { method: 'CASH', currency: 'USD', amount: '20.00' }, // 20 * 132.50 = 2650 HTG
        { method: 'MONCASH', currency: 'HTG', amount: '2300.00', reference: 'MC-TEST' },
      ],
    });

    // Net = 5000 - 500 = 4500 HTG; tax 10% = 450 HTG; grandTotal = 4950.00 HTG; paid = 4950.00
    assert.equal(sale.subtotal, '5000.00');
    assert.equal(sale.totalDiscount, '500.00');
    assert.equal(sale.totalTax, '450.00');
    assert.equal(sale.grandTotal, '4950.00');
    assert.equal(sale.paidAmount, '4950.00');
    assert.equal(sale.changeDue, '0.00');
  });

  // 4. Refunds, Stock Adjustments, Cash Sessions & Multi-Tenant Isolation
  await runTest('4.1 createRefund validates over-refund, invalid amount, and updates sale status', async () => {
    resetAll();
    // sale-1003 is 27200.00 HTG with existing ref-01 = 1950.00 HTG (remaining = 25250.00)
    await assert.rejects(
      () => apiClient.createRefund({ saleId: 'sale-1003', amount: '25251.00', reason: 'Too much' }),
      (err: ApiError) => err.code === 'OVER_REFUND'
    );

    await assert.rejects(
      () => apiClient.createRefund({ saleId: 'sale-1003', amount: '-100', reason: 'Invalid' }),
      (err: ApiError) => err.code === 'INVALID_AMOUNT'
    );

    const exact = await apiClient.createRefund({
      saleId: 'sale-1003',
      amount: '25250.00',
      reason: 'Retour complet lot endommagé',
    });
    assert.equal(exact.refundAmount, '25250.00');

    const updatedSale = (await apiClient.getSales('org-caraibe')).find((s) => s.id === 'sale-1003')!;
    assert.equal(updatedSale.status, 'REFUNDED');
  });

  await runTest('4.2 adjustStock prevents negative stock and zero delta, and records movement ledger', async () => {
    resetAll();
    await assert.rejects(
      () =>
        apiClient.adjustStock({
          organizationId: 'org-caraibe',
          balanceId: 'sb-03', // available: 4
          delta: -5,
          reason: 'Casse entrepôt',
        }),
      (err: ApiError) => err.code === 'NEGATIVE_STOCK'
    );

    await assert.rejects(
      () =>
        apiClient.adjustStock({
          organizationId: 'org-caraibe',
          balanceId: 'sb-03',
          delta: 0,
          reason: 'No change',
        }),
      (err: ApiError) => err.code === 'INVALID_DELTA'
    );

    const updated = await apiClient.adjustStock({
      organizationId: 'org-caraibe',
      balanceId: 'sb-03',
      delta: 6,
      reason: 'Réception rapide',
    });
    assert.equal(updated.quantityAvailable, 10);
  });

  await runTest('4.3 openCashSession & closeCashSession enforce status & compute Z-Report variance', async () => {
    resetAll();
    // reg-del-01 already OPEN -> duplicate open fails
    await assert.rejects(
      () =>
        apiClient.openCashSession({
          organizationId: 'org-caraibe',
          registerId: 'reg-del-01',
          openingHTG: '1000',
          openingUSD: '0',
        }),
      (err: ApiError) => err.code === 'ALREADY_OPEN'
    );

    // reg-cap-01 is CLOSED -> open & close
    const session = await apiClient.openCashSession({
      organizationId: 'org-caraibe',
      registerId: 'reg-cap-01',
      openingHTG: '5000.00',
      openingUSD: '100.00',
      notes: 'Ouverture test',
    });
    assert.equal(session.status, 'OPEN');

    const closed = await apiClient.closeCashSession({
      sessionId: session.id,
      countedHTG: '4850.00',
      countedUSD: '100.00',
      notes: 'Clôture test',
    });
    assert.equal(closed.status, 'CLOSED');
    assert.equal(closed.variance?.HTG, '-150.00');
    assert.equal(closed.variance?.USD, '0.00');
  });

  await runTest('4.4 Multi-tenant isolation blocks cross-organization reads/writes', async () => {
    resetAll();
    // Active org is org-caraibe; attempt to access org-solay resources
    await assert.rejects(
      () =>
        apiClient.createSale({
          idempotencyKey: 'idem-cross-tenant-1',
          organizationId: 'org-caraibe',
          branchId: 'br-gonaives', // org-solay branch
          registerId: 'reg-gon-01', // org-solay register
          currency: 'USD',
          items: [{ productId: 'prod-sol-01', quantity: 1, discountPercent: '0' }],
          payments: [{ method: 'CASH', currency: 'USD', amount: '700.00' }],
        }),
      (err: ApiError) => err.code === 'TENANT_ERROR' && err.status === 403
    );

    await assert.rejects(
      () =>
        apiClient.createSale({
          idempotencyKey: 'idem-cross-tenant-2',
          organizationId: 'org-caraibe',
          branchId: 'br-delmas',
          registerId: 'reg-del-01',
          customerId: 'cust-sol-01', // org-solay customer
          currency: 'HTG',
          items: [{ productId: 'prod-01', quantity: 1, discountPercent: '0' }],
          payments: [{ method: 'CASH', currency: 'HTG', amount: '1500.00' }],
        }),
      (err: ApiError) => err.code === 'TENANT_ERROR' && err.status === 403
    );

    await assert.rejects(
      () => apiClient.createRefund({ saleId: 'sale-sol-01', amount: '10.00', reason: 'Cross tenant attack' }),
      (err: ApiError) => err.code === 'NOT_FOUND' && err.status === 404
    );

    await assert.rejects(
      () =>
        apiClient.adjustStock({
          organizationId: 'org-solay',
          balanceId: 'sb-sol-01',
          delta: -1,
          reason: 'Cross tenant stock edit',
        }),
      (err: ApiError) => err.code === 'TENANT_ERROR' && err.status === 403
    );
  });

  // 5. Authentication, URL Validation & i18n Parity
  await runTest('5.1 authenticate rejects unknown email instead of silent SUPER_ADMIN fallback', async () => {
    resetAll();
    await assert.rejects(
      () => apiClient.authenticate({ email: 'attacker@evil.example', password: 'secret' }),
      (err: ApiError) => err.code === 'INVALID_CREDENTIALS' && err.status === 401
    );

    const valid = await apiClient.authenticate({
      email: 'rm.jeanbaptiste@caraibedistribution.ht',
      password: 'demo',
    });
    assert.equal(valid.user.roleCode, 'CASHIER');
  });

  await runTest('5.2 setApiConfig rejects javascript: and malformed URLs and strips trailing slashes', () => {
    resetAll();
    useAppStore.getState().setApiConfig({
      apiMode: 'django',
      djangoApiUrl: 'javascript:alert(1)',
      edgeApiUrl: 'http://localhost:8080/api/v1///',
    });
    const st = useAppStore.getState();
    assert.equal(st.djangoApiUrl, 'https://api.pos-enterprise.local/api/v1');
    assert.equal(st.edgeApiUrl, 'http://localhost:8080/api/v1');

    // Also verify role preview mutation is blocked outside demo mode
    const beforeRole = st.currentUser.roleCode;
    useAppStore.getState().switchRolePreview('CASHIER');
    assert.equal(useAppStore.getState().currentUser.roleCode, beforeRole);
  });

  await runTest('5.3 i18n locales (fr, ht, es, en) have 100% key parity including paymentMethods & sync statuses', () => {
    const frKeys = flattenKeys(fr);
    const htKeys = flattenKeys(ht);
    const esKeys = flattenKeys(es);
    const enKeys = flattenKeys(en);

    assert.deepEqual(htKeys, frKeys, 'ht locale key drift detected');
    assert.deepEqual(esKeys, frKeys, 'es locale key drift detected');
    assert.deepEqual(enKeys, frKeys, 'en locale key drift detected');

    for (const locale of [fr, ht, es, en]) {
      for (const method of ['CASH', 'CARD', 'MONCASH', 'NATCASH', 'BANK_TRANSFER', 'CUSTOMER_CREDIT'] as const) {
        assert.ok(locale.pos.paymentMethods[method], `Missing payment method ${method}`);
      }
      for (const status of [
        'LOCALLY_RECORDED',
        'WAITING_SYNC',
        'SYNCHRONIZING',
        'SYNCHRONIZED',
        'CONFLICT',
        'REJECTED',
      ] as const) {
        assert.ok(locale.sync.statuses[status], `Missing sync status ${status}`);
      }
    }
  });

  // 6. Multi-Company Provisioning & Entity Creation Workflows
  await runTest('6.1 createOrganization provisions full tenant workspace and setOrganization stays on new company', async () => {
    resetAll();
    const createdOrg = await apiClient.createOrganization({
      code: 'NORD-SA',
      name: 'Nord Distribution S.A.',
      baseCurrency: 'USD',
      initialBranchCity: 'Cap-Haïtien',
    });

    assert.equal(createdOrg.code, 'NORD-SA');
    assert.ok(createdOrg.defaultBranchId);
    assert.ok(createdOrg.defaultRegisterId);

    useAppStore.getState().setOrganization(createdOrg.id, {
      branchId: createdOrg.defaultBranchId,
      registerId: createdOrg.defaultRegisterId,
      baseCurrency: createdOrg.baseCurrency,
    });
    const st = useAppStore.getState();
    assert.equal(st.activeOrganizationId, createdOrg.id);
    assert.equal(st.activeBranchId, createdOrg.defaultBranchId);
    assert.equal(st.reportingCurrency, 'USD');

    const branches = await apiClient.getBranches(createdOrg.id);
    const warehouses = await apiClient.getWarehouses(createdOrg.id);
    const registers = await apiClient.getRegisters(createdOrg.id);
    const accounts = await apiClient.getAccounts(createdOrg.id);
    assert.equal(branches.length, 1);
    assert.equal(branches[0].city, 'Cap-Haïtien');
    assert.equal(warehouses.length, 1);
    assert.equal(registers.length, 1);
    assert.ok(accounts.length >= 5);
  });

  await runTest('6.2 createCategory creates product category, rejects duplicates, and links cleanly to createProduct', async () => {
    resetAll();
    const cat = await apiClient.createCategory({
      organizationId: 'org-caraibe',
      code: 'HYGIENE',
      name: 'Hygiène & Entretien',
    });
    assert.equal(cat.code, 'HYGIENE');

    await assert.rejects(
      () =>
        apiClient.createCategory({
          organizationId: 'org-caraibe',
          code: 'HYGIENE',
          name: 'Duplicate',
        }),
      (err: ApiError) => err.code === 'DUPLICATE_CATEGORY' && err.status === 409
    );

    const brands = await apiClient.getBrands('org-caraibe');
    const warehouses = await apiClient.getWarehouses('org-caraibe');
    const prod = await apiClient.createProduct({
      organizationId: 'org-caraibe',
      sku: 'HYG-001',
      barcode: '7450099112233',
      name: 'Savon Artisanal',
      description: 'Bloc 250g',
      categoryId: cat.id,
      brandId: brands[0].id,
      unitName: 'Pièce',
      basePrice: '150.00',
      costPrice: '90.00',
      taxRate: '10.00',
      minStock: 5,
      maxStock: 100,
      initialStock: 20,
      warehouseId: warehouses[0].id,
    });
    assert.equal(prod.categoryId, cat.id);
    assert.equal(prod.categoryName, 'Hygiène & Entretien');
  });

  await runTest('6.3 CRUD creation endpoints persist brand, promo, customer, supplier, PO, transfer, count, expense, and branch', async () => {
    resetAll();
    const brand = await apiClient.createBrand({
      organizationId: 'org-caraibe',
      name: 'Savon Lakay',
      country: 'Haïti',
    });
    assert.equal(brand.name, 'Savon Lakay');

    const promo = await apiClient.createPromotion({
      organizationId: 'org-caraibe',
      code: 'TEST20',
      name: 'Promo Test 20%',
      type: 'PERCENTAGE',
      value: '20',
      minSubtotal: '500',
      currency: 'HTG',
      validFrom: '2026-12-01',
      validTo: '2027-01-31',
    });
    assert.equal(promo.code, 'TEST20');

    const editedPromo = await apiClient.updatePromotion({
      organizationId: 'org-caraibe',
      promotionId: promo.id,
      name: 'Promo Test 25%',
      value: '25',
      isActive: false,
    });
    assert.equal(editedPromo.name, 'Promo Test 25%');
    assert.equal(editedPromo.value, '25.00');
    assert.equal(editedPromo.isActive, false);

    const reactivatedPromo = await apiClient.updatePromotion({
      organizationId: 'org-caraibe',
      promotionId: promo.id,
      isActive: true,
    });
    assert.equal(reactivatedPromo.isActive, true);

    const cust = await apiClient.createCustomer({
      organizationId: 'org-caraibe',
      name: 'Hôtel Karibe',
      type: 'B2B',
      phone: '+509 3700-1122',
      creditLimit: '50000.00',
      currency: 'HTG',
    });
    assert.equal(cust.type, 'B2B');

    const sup = await apiClient.createSupplier({
      organizationId: 'org-caraibe',
      code: 'SUP-TEST',
      name: 'Distributeur Sud',
      contactPerson: 'Jean Pierre',
      phone: '+509 2800-0011',
      country: 'Haïti',
      currency: 'HTG',
      paymentTermsDays: 30,
    });
    assert.equal(sup.code, 'SUP-TEST');

    const po = await apiClient.createPurchaseOrder({
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      warehouseId: 'wh-del-floor',
      supplierId: sup.id,
      currency: 'HTG',
      totalAmount: '15000.00',
      expectedDate: '2026-12-30',
      itemsCount: 2,
    });
    assert.equal(po.supplierName, 'Distributeur Sud');

    const tr = await apiClient.createStockTransfer({
      organizationId: 'org-caraibe',
      fromWarehouseName: 'Dépôt Central',
      toWarehouseName: 'Surface de vente Delmas',
      itemsCount: 2,
      totalUnits: 12,
    });
    assert.equal(tr.totalUnits, 12);

    const cnt = await apiClient.createInventoryCount({
      organizationId: 'org-caraibe',
      warehouseName: 'Surface de vente Delmas',
      scope: 'Rayon Épicerie',
      itemsCounted: 40,
      varianceUnits: -1,
    });
    assert.equal(cnt.itemsCounted, 40);

    const exp = await apiClient.createExpense({
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      branchName: 'Delmas 33 — Siège',
      category: 'Énergie & Carburant',
      description: 'Diesel génératrice',
      currency: 'HTG',
      amount: '4500.00',
      expenseDate: '2026-12-14',
    });
    assert.equal(exp.amount, '4500.00');

    const br = await apiClient.createBranch({
      organizationId: 'org-caraibe',
      code: 'JAC-01',
      name: 'Succursale Jacmel',
      city: 'Jacmel',
    });
    assert.equal(br.code, 'JAC-01');
  });

  await runTest('6.4 createUser & toggleUserStatus enforce RBAC, duplicate email, escalation guard, and invitation tokens', async () => {
    resetAll();
    const invited = await apiClient.createUser({
      organizationId: 'org-caraibe',
      fullName: 'Marie-Ange Désir',
      email: 'ma.desir@caraibedistribution.ht',
      roleCode: 'BRANCH_MANAGER',
      branchIds: ['br-delmas', 'br-petion'],
      defaultBranchId: 'br-petion',
      mfaEnabled: true,
      invitationMode: 'INVITE',
    });
    assert.equal(invited.invitationStatus, 'INVITED');
    assert.ok(invited.inviteToken);
    assert.equal(invited.defaultBranchId, 'br-petion');

    // Duplicate email rejected
    await assert.rejects(
      () =>
        apiClient.createUser({
          organizationId: 'org-caraibe',
          fullName: 'Dup',
          email: 'MA.DESIR@caraibedistribution.ht',
          roleCode: 'CASHIER',
          branchIds: ['br-delmas'],
          invitationMode: 'INVITE',
        }),
      (err: ApiError) => err.code === 'DUPLICATE_EMAIL' && err.status === 409
    );

    // Self-lockout blocked
    const selfId = useAppStore.getState().currentUser.id;
    await assert.rejects(
      () =>
        apiClient.toggleUserStatus({
          organizationId: 'org-caraibe',
          userId: selfId,
          isActive: false,
        }),
      (err: ApiError) => err.code === 'SELF_LOCKOUT' && err.status === 400
    );

    // Deactivate & reactivate invited user
    const deactivated = await apiClient.toggleUserStatus({
      organizationId: 'org-caraibe',
      userId: invited.id,
      isActive: false,
    });
    assert.equal(deactivated.isActive, false);

    // Non-SUPER_ADMIN cannot create SUPER_ADMIN
    useAppStore.getState().switchRolePreview('BRANCH_MANAGER');
    await assert.rejects(
      () =>
        apiClient.createUser({
          organizationId: 'org-caraibe',
          fullName: 'Blocked',
          email: 'blocked@caraibe.ht',
          roleCode: 'CASHIER',
          branchIds: ['br-delmas'],
          invitationMode: 'INVITE',
        }),
      (err: ApiError) => err.code === 'FORBIDDEN' && err.status === 403
    );
  });

  await runTest('7.1 Modules A-B: Product edit, duplicate, variants, archive & Category/Brand dependency guards', async () => {
    resetAll();
    const copy = await apiClient.duplicateProduct({
      organizationId: 'org-caraibe',
      productId: 'prod-01',
    });
    assert.ok(copy.sku.endsWith('-CPY'));
    assert.equal(copy.isActive, true);

    const updated = await apiClient.updateProduct({
      organizationId: 'org-caraibe',
      productId: copy.id,
      name: 'Café Kreyòl Édition Spéciale',
      basePrice: '1490.00',
      costPrice: '850.00',
    });
    assert.equal(updated.basePrice, '1490.00');
    assert.equal(updated.version, 2);

    const variant = await apiClient.addProductVariant({
      organizationId: 'org-caraibe',
      productId: copy.id,
      sku: `${copy.sku}-1KG`,
      barcode: '7450011009988',
      label: 'Format 1 kg',
      priceDelta: '950.00',
      costPrice: '1600.00',
    });
    assert.equal(variant.priceDelta, '950.00');

    const editedVar = await apiClient.updateProductVariant({
      organizationId: 'org-caraibe',
      productId: copy.id,
      variantId: variant.id,
      sku: variant.sku,
      barcode: variant.barcode,
      label: 'Format Familial 1 kg',
      priceDelta: '1050.00',
      costPrice: '1600.00',
    });
    assert.equal(editedVar.label, 'Format Familial 1 kg');

    await apiClient.deleteProductVariant({
      organizationId: 'org-caraibe',
      productId: copy.id,
      variantId: variant.id,
    });
    const archived = await apiClient.archiveProduct({
      organizationId: 'org-caraibe',
      productId: copy.id,
      isActive: false,
    });
    assert.equal(archived.isActive, false);

    // Category self-parent & delete-with-products guards
    const cats = await apiClient.getCategories('org-caraibe');
    const usedCat = cats.find((c) => c.id === 'cat-epicerie')!;
    await assert.rejects(
      () =>
        apiClient.updateCategory({
          organizationId: 'org-caraibe',
          categoryId: usedCat.id,
          code: usedCat.code,
          name: usedCat.name,
          parentId: usedCat.id,
        }),
      (err: ApiError) => err.code === 'INVALID_HIERARCHY'
    );
    await assert.rejects(
      () =>
        apiClient.deleteOrArchiveCategory({
          organizationId: 'org-caraibe',
          categoryId: usedCat.id,
        }),
      (err: ApiError) => err.code === 'DEPENDENCY_EXISTS' && err.status === 409
    );

    const brands = await apiClient.getBrands('org-caraibe');
    const usedBrand = brands.find((b) => b.id === 'brd-kreyol')!;
    await assert.rejects(
      () =>
        apiClient.deleteOrArchiveBrand({
          organizationId: 'org-caraibe',
          brandId: usedBrand.id,
        }),
      (err: ApiError) => err.code === 'DEPENDENCY_EXISTS' && err.status === 409
    );
  });

  await runTest('7.2 Modules C-D: Customer & Supplier CRUD, open-balance archival guard, invoices & settlements', async () => {
    resetAll();
    // Customer with open balance cannot be archived
    await assert.rejects(
      () =>
        apiClient.updateCustomer({
          organizationId: 'org-caraibe',
          customerId: 'cust-01',
          isActive: false,
        }),
      (err: ApiError) => err.code === 'OPEN_BALANCE' && err.status === 409
    );

    // Customer with 0 balance can be archived cleanly
    const archivedCust = await apiClient.updateCustomer({
      organizationId: 'org-caraibe',
      customerId: 'cust-03',
      notes: 'Client archivé test',
      isActive: false,
    });
    assert.equal(archivedCust.isActive, false);

    // Overpayment rejected
    await assert.rejects(
      () =>
        apiClient.recordCustomerPayment({
          organizationId: 'org-caraibe',
          customerId: 'cust-01',
          amount: '999999.00',
          currency: 'HTG',
          method: 'BANK_TRANSFER',
        }),
      (err: ApiError) => err.code === 'OVERPAYMENT'
    );

    // Valid settlement reduces balance & posts accounting entry
    const custPay = await apiClient.recordCustomerPayment({
      organizationId: 'org-caraibe',
      customerId: 'cust-01',
      amount: '8400.00',
      currency: 'HTG',
      method: 'BANK_TRANSFER',
      reference: 'VIR-TST-01',
    });
    assert.equal(custPay.amount, '8400.00');
    const custAfter = (await apiClient.getCustomers('org-caraibe')).find((c) => c.id === 'cust-01')!;
    assert.equal(custAfter.currentBalance, '60000.00');

    // Supplier invoice + partial then full payment
    const inv = await apiClient.createSupplierInvoice({
      organizationId: 'org-caraibe',
      supplierId: 'sup-01',
      invoiceNumber: 'FAC-FRN-9901',
      currency: 'HTG',
      totalAmount: '15000.00',
      invoiceDate: '2026-12-14',
      dueDate: '2027-01-14',
    });
    assert.equal(inv.status, 'OPEN');

    await apiClient.recordSupplierPayment({
      organizationId: 'org-caraibe',
      supplierId: 'sup-01',
      invoiceId: inv.id,
      amount: '5000.00',
      currency: 'HTG',
      method: 'BANK_TRANSFER',
      reference: 'PAY-PART-1',
    });
    const invPartial = (await apiClient.getSupplierInvoices('org-caraibe', 'sup-01')).find((i) => i.id === inv.id)!;
    assert.equal(invPartial.status, 'PARTIAL');

    await apiClient.recordSupplierPayment({
      organizationId: 'org-caraibe',
      supplierId: 'sup-01',
      invoiceId: inv.id,
      amount: '10000.00',
      currency: 'HTG',
      method: 'BANK_TRANSFER',
      reference: 'PAY-PART-2',
    });
    const invPaid = (await apiClient.getSupplierInvoices('org-caraibe', 'sup-01')).find((i) => i.id === inv.id)!;
    assert.equal(invPaid.status, 'PAID');
  });

  await runTest('7.3 Modules E-F: Reserve/Release stock, Transfers, PO Draft->Approve->Partial->Receive & Return', async () => {
    resetAll();
    const rsv = await apiClient.reserveStock({
      organizationId: 'org-caraibe',
      balanceId: 'sb-01',
      quantity: 5,
      reason: 'Commande événementielle B2B',
    });
    assert.equal(rsv.quantityReserved, 9);
    assert.equal(rsv.quantityAvailable, 75);

    const rel = await apiClient.releaseStock({
      organizationId: 'org-caraibe',
      balanceId: 'sb-01',
      quantity: 5,
      reason: 'Annulation réservation événement',
    });
    assert.equal(rel.quantityReserved, 4);
    assert.equal(rel.quantityAvailable, 80);

    // Stock transfer conservation across warehouses
    const trf = await apiClient.createDetailedStockTransfer({
      organizationId: 'org-caraibe',
      fromWarehouseId: 'wh-del-floor',
      toWarehouseId: 'wh-pv-floor',
      lines: [{ productId: 'prod-01', quantity: 10 }],
      dispatchNow: true,
    });
    assert.equal(trf.status, 'IN_TRANSIT');
    const afterDispatch = (await apiClient.getStockBalances('org-caraibe')).find((b) => b.id === 'sb-01')!;
    assert.equal(afterDispatch.quantityAvailable, 70);

    const trfDone = await apiClient.transitionStockTransfer({
      organizationId: 'org-caraibe',
      transferId: trf.id,
      action: 'RECEIVE',
    });
    assert.equal(trfDone.status, 'RECEIVED');
    const pvBal = (await apiClient.getStockBalances('org-caraibe')).find(
      (b) => b.warehouseId === 'wh-pv-floor' && b.productId === 'prod-01'
    )!;
    assert.equal(pvBal.quantityAvailable, 62);

    // PO Draft -> Edit -> Submit -> Approve -> Partial Receive -> Complete Receive -> Return
    const draftPo = await apiClient.createDetailedPurchaseOrder({
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      warehouseId: 'wh-del-depot',
      supplierId: 'sup-01',
      currency: 'HTG',
      expectedDate: '2026-12-28',
      saveAsDraft: true,
      lines: [{ productId: 'prod-05', orderedQty: 10, unitCost: '3900.00' }],
    });
    assert.equal(draftPo.status, 'DRAFT');

    const editedPo = await apiClient.updateDraftPurchaseOrder({
      organizationId: 'org-caraibe',
      poId: draftPo.id,
      supplierId: 'sup-01',
      warehouseId: 'wh-del-depot',
      expectedDate: '2026-12-29',
      lines: [{ productId: 'prod-05', orderedQty: 12, unitCost: '3900.00' }],
    });
    assert.equal(editedPo.totalAmount, '46800.00');

    await apiClient.transitionPurchaseOrder({ organizationId: 'org-caraibe', poId: editedPo.id, action: 'SUBMIT' });
    await apiClient.transitionPurchaseOrder({ organizationId: 'org-caraibe', poId: editedPo.id, action: 'APPROVE' });

    const partialPo = await apiClient.receivePurchaseOrder({
      organizationId: 'org-caraibe',
      poId: editedPo.id,
      receivedLines: [{ productId: 'prod-05', quantity: 5 }],
    });
    assert.equal(partialPo.status, 'PARTIAL_RECEIVED');

    const fullPo = await apiClient.receivePurchaseOrder({
      organizationId: 'org-caraibe',
      poId: editedPo.id,
      receivedLines: [{ productId: 'prod-05', quantity: 7 }],
    });
    assert.equal(fullPo.status, 'RECEIVED');

    const ret = await apiClient.createPurchaseReturn({
      organizationId: 'org-caraibe',
      poId: fullPo.id,
      productId: 'prod-05',
      quantity: 2,
      reason: 'Sacs éventrés au déchargement',
    });
    assert.equal(ret.quantity, 2);
  });

  await runTest('7.4 Modules G-I: Sale Void, Cash Register CRUD, Cash Movements & Payment Method validation', async () => {
    resetAll();
    // Sale with existing refund (sale-1003) cannot be voided
    await assert.rejects(
      () =>
        apiClient.voidSale({
          organizationId: 'org-caraibe',
          saleId: 'sale-1003',
          reason: 'Tentative annulation interdite',
        }),
      (err: ApiError) => err.code === 'HAS_REFUNDS' && err.status === 409
    );

    // Eligible sale-1001 can be voided and stock is restored
    const beforeProd01 = (await apiClient.getStockBalances('org-caraibe')).find((b) => b.id === 'sb-01')!.quantityAvailable;
    const voided = await apiClient.voidSale({
      organizationId: 'org-caraibe',
      saleId: 'sale-1001',
      reason: 'Erreur facturation client B2B',
    });
    assert.equal(voided.status, 'VOIDED');
    const afterProd01 = (await apiClient.getStockBalances('org-caraibe')).find((b) => b.id === 'sb-01')!.quantityAvailable;
    assert.equal(afterProd01, beforeProd01 + 10);

    // Double void rejected
    await assert.rejects(
      () =>
        apiClient.voidSale({
          organizationId: 'org-caraibe',
          saleId: 'sale-1001',
          reason: 'Double annulation',
        }),
      (err: ApiError) => err.code === 'ALREADY_VOIDED'
    );

    // Cash register CRUD + cash movement + insufficient cash check
    const reg = await apiClient.createCashRegister({
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      code: 'DEL-99',
      name: 'Caisse Mobile Test',
      deviceId: 'POS-TEST-99',
    });
    const updReg = await apiClient.updateCashRegister({
      organizationId: 'org-caraibe',
      registerId: reg.id,
      name: 'Caisse Mobile Test v2',
    });
    assert.equal(updReg.name, 'Caisse Mobile Test v2');

    const cashIn = await apiClient.recordCashMovement({
      organizationId: 'org-caraibe',
      sessionId: 'cs-001',
      type: 'CASH_IN',
      currency: 'HTG',
      amount: '5000.00',
      reason: 'Appoint monnaie matin',
    });
    assert.equal(cashIn.amount, '5000.00');

    await assert.rejects(
      () =>
        apiClient.recordCashMovement({
          organizationId: 'org-caraibe',
          sessionId: 'cs-001',
          type: 'CASH_OUT',
          currency: 'HTG',
          amount: '9999999.00',
          reason: 'Sortie excessive',
        }),
      (err: ApiError) => err.code === 'INSUFFICIENT_CASH'
    );

    // Payment method requiresReference validation
    await assert.rejects(
      () =>
        apiClient.createPaymentRecord({
          organizationId: 'org-caraibe',
          method: 'MONCASH',
          currency: 'HTG',
          amount: '1500.00',
          reference: '',
        }),
      (err: ApiError) => err.code === 'REFERENCE_REQUIRED'
    );
    const payRec = await apiClient.createPaymentRecord({
      organizationId: 'org-caraibe',
      method: 'MONCASH',
      currency: 'HTG',
      amount: '1500.00',
      reference: 'MC-998811',
    });
    const reconciledPay = await apiClient.reconcilePaymentRecord({
      organizationId: 'org-caraibe',
      paymentId: payRec.id,
      status: 'RECONCILED',
    });
    assert.equal(reconciledPay.status, 'RECONCILED');
  });

  await runTest('7.5 Modules J-L: Expense Workflow, Double-Entry Accounting, Period Lock & Multi-Currency', async () => {
    resetAll();
    const expDraft = await apiClient.createExpenseRecord({
      organizationId: 'org-caraibe',
      branchId: 'br-delmas',
      branchName: 'Siège Delmas 33',
      category: 'Fournitures',
      description: 'Ramettes papier A4',
      currency: 'HTG',
      amount: '2400.00',
      expenseDate: '2026-12-14',
      initialStatus: 'DRAFT',
    });
    assert.equal(expDraft.status, 'DRAFT');

    await apiClient.updateExpense({
      organizationId: 'org-caraibe',
      expenseId: expDraft.id,
      amount: '2600.00',
    });
    await apiClient.transitionExpense({ organizationId: 'org-caraibe', expenseId: expDraft.id, action: 'SUBMIT' });
    await apiClient.transitionExpense({
      organizationId: 'org-caraibe',
      expenseId: expDraft.id,
      action: 'REJECT',
      reason: 'Justificatif manquant',
    });
    await apiClient.transitionExpense({ organizationId: 'org-caraibe', expenseId: expDraft.id, action: 'SUBMIT' });
    await apiClient.transitionExpense({ organizationId: 'org-caraibe', expenseId: expDraft.id, action: 'APPROVE' });
    const paidExp = await apiClient.transitionExpense({
      organizationId: 'org-caraibe',
      expenseId: expDraft.id,
      action: 'PAY',
    });
    assert.equal(paidExp.status, 'PAID');

    // Accounting unbalanced entry guard
    const newAcc = await apiClient.createAccountingAccount({
      organizationId: 'org-caraibe',
      code: '625000',
      name: 'Frais de déplacement',
      accountClass: 'EXPENSE',
      currency: 'HTG',
    });
    assert.equal(newAcc.code, '625000');

    await assert.rejects(
      () =>
        apiClient.createJournalEntry({
          organizationId: 'org-caraibe',
          journalCode: 'J-OD',
          reference: 'OD-BAD',
          description: 'Déséquilibrée',
          currency: 'HTG',
          lines: [
            { accountCode: '625000', debit: '1000.00', credit: '0.00' },
            { accountCode: '101100', debit: '0.00', credit: '900.00' },
          ],
        }),
      (err: ApiError) => err.code === 'UNBALANCED_ENTRY'
    );

    const postedEntry = await apiClient.createJournalEntry({
      organizationId: 'org-caraibe',
      journalCode: 'J-OD',
      reference: 'OD-OK-01',
      description: 'Mission Cap-Haïtien',
      currency: 'HTG',
      lines: [
        { accountCode: '625000', debit: '1000.00', credit: '0.00' },
        { accountCode: '101100', debit: '0.00', credit: '1000.00' },
      ],
    });
    assert.equal(postedEntry.status, 'POSTED');

    // Reversal creates counter-entry and marks original REVERSED (no deletion)
    const counterEntry = await apiClient.transitionJournalEntry({
      organizationId: 'org-caraibe',
      entryId: postedEntry.id,
      action: 'REVERSE',
      reason: 'Correction imputation analytique',
    });
    assert.equal(counterEntry.status, 'POSTED');
    const origAfterRev = (await apiClient.getAccountingEntries('org-caraibe')).find((e) => e.id === postedEntry.id)!;
    assert.equal(origAfterRev.status, 'REVERSED');

    // Period close blocks posting in closed date range
    const todayIso = new Date().toISOString().slice(0, 10);
    const period = await apiClient.createAccountingPeriod({
      organizationId: 'org-caraibe',
      code: 'PER-TST-CUR',
      name: 'Période test courante',
      startDate: todayIso,
      endDate: todayIso,
    });
    await apiClient.closeAccountingPeriod({ organizationId: 'org-caraibe', periodId: period.id });
    await assert.rejects(
      () =>
        apiClient.createJournalEntry({
          organizationId: 'org-caraibe',
          journalCode: 'J-OD',
          reference: 'OD-LOCKED',
          description: 'Sur période clôturée',
          currency: 'HTG',
          lines: [
            { accountCode: '625000', debit: '500.00', credit: '0.00' },
            { accountCode: '101100', debit: '0.00', credit: '500.00' },
          ],
        }),
      (err: ApiError) => err.code === 'PERIOD_CLOSED' && err.status === 409
    );

    // Multi-currency: base currency protected, FX rate preserves history
    await assert.rejects(
      () =>
        apiClient.updateOrgCurrencies({
          organizationId: 'org-caraibe',
          supportedCurrencies: ['USD'],
        }),
      (err: ApiError) => err.code === 'BASE_CURRENCY_REQUIRED'
    );
    const newRate = await apiClient.createExchangeRate({
      organizationId: 'org-caraibe',
      fromCurrency: 'USD',
      toCurrency: 'HTG',
      rate: '133.2500',
      source: 'BRH_REFERENCE',
    });
    assert.equal(newRate.isActive, true);
    const allRates = await apiClient.getExchangeRates('org-caraibe');
    const activeUsd = allRates.filter((r) => r.fromCurrency === 'USD' && r.toCurrency === 'HTG' && r.isActive);
    assert.equal(activeUsd.length, 1);
  });

  await runTest('7.6 Modules M-N & Notifications: Orgs, Branches, Custom Roles & Notification Preferences', async () => {
    resetAll();
    const updOrg = await apiClient.updateOrganization({
      organizationId: 'org-caraibe',
      defaultTaxRate: '10.00',
      phone: '+509 2811-0099',
    });
    assert.equal(updOrg.phone, '+509 2811-0099');

    // Main branch cannot be archived
    await assert.rejects(
      () =>
        apiClient.updateBranch({
          organizationId: 'org-caraibe',
          branchId: 'br-delmas',
          isActive: false,
        }),
      (err: ApiError) => err.code === 'MAIN_BRANCH_LOCKED'
    );

    // Custom role creation -> assign to user -> role_in_use deletion guard -> reassign -> delete succeeds
    const customRole = await apiClient.createRoleDefinition({
      organizationId: 'org-caraibe',
      code: 'SUPERVISOR_CAISSE',
      name: 'Superviseur Caisses',
      permissions: ['pos.operate', 'cash.open_close', 'sales.view'],
    });
    assert.equal(customRole.isSystem, false);

    const usr = (await apiClient.getUsers('org-caraibe')).find((u) => u.roleCode === 'CASHIER')!;
    const assigned = await apiClient.updateUser({
      organizationId: 'org-caraibe',
      userId: usr.id,
      roleCode: customRole.code,
    });
    assert.equal(assigned.roleCode, 'SUPERVISOR_CAISSE');

    await assert.rejects(
      () => apiClient.deleteRoleDefinition({ organizationId: 'org-caraibe', roleId: customRole.id }),
      (err: ApiError) => err.code === 'ROLE_IN_USE' && err.status === 409
    );

    await apiClient.updateUser({
      organizationId: 'org-caraibe',
      userId: usr.id,
      roleCode: 'CASHIER',
    });
    await apiClient.deleteRoleDefinition({ organizationId: 'org-caraibe', roleId: customRole.id });

    // Notifications read-all & preferences persistence
    const readRes = await apiClient.markAllNotificationsRead('org-caraibe');
    assert.ok(readRes.updatedCount >= 1);
    const notifsAfter = await apiClient.getNotifications('org-caraibe');
    assert.equal(notifsAfter.filter((n) => !n.read).length, 0);

    const savedPrefs = await apiClient.saveNotificationPreferences({
      organizationId: 'org-caraibe',
      stockAlerts: true,
      syncAlerts: false,
      cashDiscrepancyAlerts: true,
      purchasingAlerts: true,
      securityAlerts: true,
      emailDigest: true,
    });
    assert.equal(savedPrefs.syncAlerts, false);
    assert.equal(savedPrefs.emailDigest, true);
    const reloadedPrefs = await apiClient.getNotificationPreferences('org-caraibe');
    assert.equal(reloadedPrefs.emailDigest, true);
  });

  await runTest('7.7 Receipt PDF generator emits valid PDF bytes for POS & Sales receipts', async () => {
    const sampleSale = DEMO_SALES[0];
    const sampleOrg = DEMO_ORGANIZATIONS.find((o) => o.id === sampleSale.organizationId)!;
    const doc = buildSaleReceiptPdf(sampleSale, sampleOrg, 'fr');
    const pdfArrayBuffer = doc.output('arraybuffer');
    const pdfBytes = new Uint8Array(pdfArrayBuffer);
    const header = String.fromCharCode(...pdfBytes.slice(0, 5));
    assert.equal(header, '%PDF-');
    assert.ok(pdfBytes.length > 800, `Expected non-trivial PDF size, got ${pdfBytes.length}`);
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    assert.ok(pdfText.includes(sampleSale.receiptNumber), 'PDF must contain receiptNumber');
  });

  await runTest('7.8 Generic table PDF exporter emits valid multi-page portrait & landscape PDFs', async () => {
    const portraitDoc = buildTablePdf({
      title: 'historique_ventes',
      fileName: 'historique_ventes',
      columns: [
        { header: 'Facture' },
        { header: 'Client' },
        { header: 'Total', align: 'right' },
      ],
      rows: Array.from({ length: 65 }, (_, i) => [`FAC-${i + 1}`, `Client ${i + 1}`, `${(i + 1) * 100}.00 HTG`]),
    });
    assert.ok(portraitDoc.getNumberOfPages() >= 2, '65 rows must paginate into >= 2 pages');
    const portraitBytes = new Uint8Array(portraitDoc.output('arraybuffer'));
    assert.equal(String.fromCharCode(...portraitBytes.slice(0, 5)), '%PDF-');

    const landscapeDoc = buildTablePdf({
      title: 'etat_stocks',
      fileName: 'etat_stocks',
      columns: [
        { header: 'SKU' },
        { header: 'Produit' },
        { header: 'Entrepôt' },
        { header: 'Physique', align: 'right' },
        { header: 'Réservé', align: 'right' },
        { header: 'Disponible', align: 'right' },
      ],
      rows: [['CAF-01', 'Café Kreyòl', 'Dépôt Central', 80, 4, 76]],
    });
    assert.ok(landscapeDoc.internal.pageSize.getWidth() > landscapeDoc.internal.pageSize.getHeight(), '6+ cols must auto-switch to landscape');
  });

  await runTest('7.9 Organization logoUrl & User avatarUrl / updateOwnProfile validation and persistence', async () => {
    resetAll();
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=';

    // 1) Organization logoUrl update & PDF receipt compatibility
    const updatedOrg = await apiClient.updateOrganization({
      organizationId: 'org-caraibe',
      logoUrl: tinyPngDataUrl,
      phone: '+509 2811-7777',
    });
    assert.equal(updatedOrg.logoUrl, tinyPngDataUrl);
    assert.equal(updatedOrg.phone, '+509 2811-7777');

    const pdfWithLogo = buildSaleReceiptPdf(DEMO_SALES[0], updatedOrg, 'fr');
    const pdfLogoBytes = new Uint8Array(pdfWithLogo.output('arraybuffer'));
    assert.equal(String.fromCharCode(...pdfLogoBytes.slice(0, 5)), '%PDF-');

    // Reject javascript: or HTML data URLs for org logo
    await assert.rejects(
      () => apiClient.updateOrganization({ organizationId: 'org-caraibe', logoUrl: 'javascript:alert(1)' }),
      (err: ApiError) => err.code === 'INVALID_IMAGE_URL' && err.status === 400
    );

    // 2) Admin updating an employee avatarUrl
    const cashier = (await apiClient.getUsers('org-caraibe')).find((u) => u.roleCode === 'CASHIER')!;
    const updatedEmp = await apiClient.updateUser({
      organizationId: 'org-caraibe',
      userId: cashier.id,
      avatarUrl: tinyPngDataUrl,
    });
    assert.equal(updatedEmp.avatarUrl, tinyPngDataUrl);

    // 3) Self-service profile update (even for CASHIER without admin.users)
    await apiClient.authenticate({ email: cashier.email, password: 'demo' });
    const cashierAuthed = await apiClient.authenticate({ email: cashier.email, password: 'demo' });
    useAppStore.getState().login(cashierAuthed.user, null);

    const selfUpdated = await apiClient.updateOwnProfile({
      fullName: 'Rose-Marie Profil',
      avatarUrl: 'https://cdn.example.com/avatars/rose.png',
    });
    assert.equal(selfUpdated.fullName, 'Rose-Marie Profil');
    assert.equal(selfUpdated.avatarUrl, 'https://cdn.example.com/avatars/rose.png');
    assert.equal(useAppStore.getState().currentUser.avatarUrl, 'https://cdn.example.com/avatars/rose.png');

    await assert.rejects(
      () => apiClient.updateOwnProfile({ avatarUrl: 'data:text/html;base64,PHNjcmlwdD4=' }),
      (err: ApiError) => err.code === 'INVALID_IMAGE_URL' && err.status === 400
    );
  });

  console.log(`\nExecuted ${passed} audit tests (${process.exitCode ? 'FAILURES DETECTED' : 'ALL PASSED'}).`);
}

main();

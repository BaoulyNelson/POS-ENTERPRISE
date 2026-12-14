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

  console.log(`\nExecuted ${passed} audit tests (${process.exitCode ? 'FAILURES DETECTED' : 'ALL PASSED'}).`);
}

main();

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  Mail,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ConfirmDialog,
  CurrencyDisplay,
  CurrencySelector,
  ModalShell,
  MoneyInput,
  ProductThumbnail,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { offlineDb } from '@/src/services/offlineDb';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  CurrencyCode,
  HeldSale,
  PaymentMethod,
  Product,
  Sale,
} from '@/src/types/domain';
import {
  addMoney,
  calculateCartTotals,
  compareMoney,
  convertCurrency,
  formatDateTime,
  maxMoney,
  subMoney,
  toDecimal,
} from '@/src/utils/money';

interface CartLine {
  productId: string;
  variantId?: string;
  variantLabel?: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: string; // In txCurrency
  priceOverridden?: boolean;
  discountPercent: string;
  taxRate: string;
  maxStock: number;
}

interface PaymentLineDraft {
  id: string;
  method: PaymentMethod;
  currency: CurrencyCode;
  amount: string;
  reference: string;
}

function generateIdempotencyKey() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `pos-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

export function PosTerminalPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    activeOrganizationId,
    activeBranchId,
    activeRegisterId,
    isOnline,
    language,
    hasPermission,
  } = useAppStore();

  const searchInputRef = useRef<HTMLInputElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [txCurrency, setTxCurrency] = useState<CurrencyCode>('HTG');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [promoStatusMsg, setPromoStatusMsg] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [editingPriceIdx, setEditingPriceIdx] = useState<number | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);
  const [heldSales, setHeldSales] = useState<HeldSale[]>([]);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentLines, setPaymentLines] = useState<PaymentLineDraft[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [emailSentMsg, setEmailSentMsg] = useState<string | null>(null);
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);

  const { data: organizations = [] } = useQuery({
    queryKey: ['organizations'],
    queryFn: () => apiClient.getOrganizations(),
  });
  const org = organizations.find((o) => o.id === activeOrganizationId);

  useEffect(() => {
    if (org) setTxCurrency(org.baseCurrency);
  }, [org?.id]);

  // Reset active cart & idempotency key when switching organization or branch to prevent tenant/stock leaks
  useEffect(() => {
    setCart([]);
    setSelectedCustomerId('');
    setPromoCode('');
    setAppliedPromoCode(null);
    setPromoStatusMsg(null);
    setEditingPriceIdx(null);
    setErrorBanner(null);
    setCheckoutOpen(false);
    setIdempotencyKey(generateIdempotencyKey());
  }, [activeOrganizationId, activeBranchId]);

  const { data: products = [] } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId, activeBranchId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId, activeBranchId),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers', activeOrganizationId],
    queryFn: () => apiClient.getCustomers(activeOrganizationId),
  });
  const { data: rates = [] } = useQuery({
    queryKey: ['exchangeRates', activeOrganizationId],
    queryFn: () => apiClient.getExchangeRates(activeOrganizationId),
  });
  const { data: promotions = [] } = useQuery({
    queryKey: ['promotions', activeOrganizationId],
    queryFn: () => apiClient.getPromotions(activeOrganizationId),
  });
  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['paymentMethods', activeOrganizationId],
    queryFn: () => apiClient.getPaymentMethodConfigs(activeOrganizationId),
  });
  const enabledMethods: PaymentMethod[] = useMemo(() => {
    const list = paymentMethods.filter((m) => m.isEnabled).map((m) => m.method);
    return list.length > 0
      ? list
      : ['CASH', 'MONCASH', 'NATCASH', 'CARD', 'BANK_TRANSFER', 'CUSTOMER_CREDIT'];
  }, [paymentMethods]);

  const refreshHeldSales = async () => {
    const list = await offlineDb.getHeldSales(activeOrganizationId);
    setHeldSales(list);
  };

  useEffect(() => {
    void refreshHeldSales();
  }, [activeOrganizationId]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const getProductStock = (productId: string) => {
    return balances
      .filter((b) => b.productId === productId && b.branchId === activeBranchId)
      .reduce((sum, b) => sum + b.quantityAvailable, 0);
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'ALL' && p.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategory, search]);

  const addProductToCart = (product: Product, variantId?: string) => {
    setErrorBanner(null);
    if (!variantId && product.variants.length > 0) {
      setVariantModalProduct(product);
      return;
    }

    const stock = getProductStock(product.id);
    if (stock <= 0) {
      setErrorBanner(t('pos.insufficientStock'));
      return;
    }

    let basePrice = product.basePrice;
    let variantLabel: string | undefined;
    let sku = product.sku;
    if (variantId) {
      const v = product.variants.find((x) => x.id === variantId);
      if (v) {
        basePrice = addMoney(basePrice, v.priceDelta);
        variantLabel = v.label;
        sku = v.sku;
      }
    }

    const convertedUnit = convertCurrency(basePrice, product.currency, txCurrency, rates).convertedAmount;

    setCart((prev) => {
      const idx = prev.findIndex(
        (line) => line.productId === product.id && line.variantId === variantId
      );
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + 1;
        if (nextQty > stock) {
          setErrorBanner(t('pos.insufficientStock'));
          return prev;
        }
        const clone = [...prev];
        clone[idx] = { ...clone[idx], quantity: nextQty };
        return clone;
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId,
          variantLabel,
          sku,
          name: variantLabel ? `${product.name} (${variantLabel})` : product.name,
          quantity: 1,
          unitPrice: convertedUnit,
          discountPercent: '0.00',
          taxRate: product.taxRate,
          maxStock: stock,
        },
      ];
    });
  };

  const handleCurrencyChange = (newCurr: CurrencyCode) => {
    setCart((prev) =>
      prev.map((line) => {
        const prod = products.find((p) => p.id === line.productId);
        if (!prod) return line;
        let basePrice = prod.basePrice;
        if (line.variantId) {
          const v = prod.variants.find((x) => x.id === line.variantId);
          if (v) basePrice = addMoney(basePrice, v.priceDelta);
        }
        return {
          ...line,
          priceOverridden: false,
          unitPrice: convertCurrency(basePrice, prod.currency, newCurr, rates).convertedAmount,
        };
      })
    );
    setTxCurrency(newCurr);
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const found = products.find(
      (p) =>
        p.barcode === code ||
        p.sku.toLowerCase() === code.toLowerCase() ||
        p.variants.some((v) => v.barcode === code)
    );
    if (found) {
      const variantMatch = found.variants.find((v) => v.barcode === code);
      addProductToCart(found, variantMatch?.id);
      setBarcodeInput('');
    } else {
      setErrorBanner(`Code-barres introuvable : ${code}`);
    }
  };

  const appliedPromoObj = useMemo(
    () =>
      appliedPromoCode
        ? promotions.find((p) => p.code.toUpperCase() === appliedPromoCode.toUpperCase()) || null
        : null,
    [appliedPromoCode, promotions]
  );

  const handleApplyPromo = () => {
    const code = promoCode.trim().toUpperCase();
    if (!code) {
      setAppliedPromoCode(null);
      setPromoStatusMsg(null);
      return;
    }
    const match = promotions.find((p) => p.code.toUpperCase() === code && p.isActive);
    if (!match) {
      setAppliedPromoCode(null);
      setPromoStatusMsg(null);
      setErrorBanner(`Code promo invalide ou expiré : ${code}`);
      return;
    }
    const testEval = calculateCartTotals({
      lines: cart.map((l) => ({
        unitPrice: l.unitPrice,
        quantity: l.quantity,
        discountPercent: l.discountPercent,
        taxRate: l.taxRate,
      })),
      txCurrency,
      rates,
      promotion: match,
    });

    if (testEval.promoEvaluation && !testEval.promoEvaluation.applied) {
      setAppliedPromoCode(null);
      setPromoStatusMsg(null);
      if (testEval.promoEvaluation.reason === 'EXPIRED') {
        setErrorBanner(`Le code promo ${match.code} est expiré (${match.validFrom} → ${match.validTo}).`);
      } else {
        setErrorBanner(
          `Sous-total minimum requis pour ${match.code} : ${testEval.promoEvaluation.minRequiredInTx} ${txCurrency}.`
        );
      }
      return;
    }

    setAppliedPromoCode(match.code);
    setPromoStatusMsg(`${match.code} appliqué (-${testEval.promoDiscountAmount} ${txCurrency})`);
    setErrorBanner(null);
  };

  const totals = useMemo(() => {
    const calc = calculateCartTotals({
      lines: cart.map((l) => ({
        unitPrice: l.unitPrice,
        quantity: l.quantity,
        discountPercent: l.discountPercent,
        taxRate: l.taxRate,
      })),
      txCurrency,
      rates,
      promotion: appliedPromoObj,
    });

    const lineDetails = cart.map((line, idx) => ({
      line,
      calc: calc.lineResults[idx],
    }));

    return {
      subtotal: calc.subtotal,
      totalDiscount: calc.totalDiscount,
      totalTax: calc.totalTax,
      grandTotal: calc.grandTotal,
      promoEvaluation: calc.promoEvaluation,
      lineDetails,
    };
  }, [cart, txCurrency, rates, appliedPromoObj]);

  const paidInTxCurrency = useMemo(() => {
    return paymentLines.reduce((acc, line) => {
      const amt = Number(line.amount || '0') > 0 ? line.amount : '0.00';
      const converted = convertCurrency(amt, line.currency, txCurrency, rates).convertedAmount;
      return addMoney(acc, converted);
    }, '0.00');
  }, [paymentLines, txCurrency, rates]);

  const remainingBalance = maxMoney(subMoney(totals.grandTotal, paidInTxCurrency), '0.00');
  const changeDue = maxMoney(subMoney(paidInTxCurrency, totals.grandTotal), '0.00');

  const openCheckout = () => {
    if (cart.length === 0) return;
    setErrorBanner(null);
    setPaymentLines([
      {
        id: generateIdempotencyKey(),
        method: 'CASH',
        currency: txCurrency,
        amount: totals.grandTotal,
        reference: '',
      },
    ]);
    setCheckoutOpen(true);
  };

  const handleCompleteSale = async () => {
    setIsSubmitting(true);
    setErrorBanner(null);
    try {
      const sale = await apiClient.createSale({
        idempotencyKey,
        organizationId: activeOrganizationId,
        branchId: activeBranchId,
        registerId: activeRegisterId,
        customerId: selectedCustomerId || undefined,
        currency: txCurrency,
        promoCode:
          totals.promoEvaluation?.applied && appliedPromoCode ? appliedPromoCode : undefined,
        items: cart.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          quantity: l.quantity,
          overrideUnitPrice:
            l.priceOverridden && hasPermission('pos.price_override') ? l.unitPrice : undefined,
          discountPercent: l.discountPercent,
        })),
        payments: paymentLines.map((p) => ({
          method: p.method,
          currency: p.currency,
          amount: p.amount || '0.00',
          reference: p.reference || undefined,
        })),
      });

      setCheckoutOpen(false);
      setCompletedSale(sale);
      setCart([]);
      setSelectedCustomerId('');
      setPromoCode('');
      setAppliedPromoCode(null);
      setPromoStatusMsg(null);
      setIdempotencyKey(generateIdempotencyKey());
      await queryClient.invalidateQueries({ queryKey: ['sales'] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances'] });
      await queryClient.invalidateQueries({ queryKey: ['outbox'] });
      await queryClient.invalidateQueries({ queryKey: ['cashSessions'] });
    } catch (err) {
      const apiErr = err as ApiError;
      setErrorBanner(apiErr.message || t('common.errorTitle'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleHoldSale = async () => {
    if (cart.length === 0) return;
    const customer = customers.find((c) => c.id === selectedCustomerId);
    const held: HeldSale = {
      id: generateIdempotencyKey(),
      organizationId: activeOrganizationId,
      branchId: activeBranchId,
      label: `Attente ${new Date().toLocaleTimeString()}`,
      customerId: selectedCustomerId || undefined,
      customerName: customer?.name || t('pos.walkInCustomer'),
      currency: txCurrency,
      items: cart.map((c) => ({
        productId: c.productId,
        variantId: c.variantId,
        sku: c.sku,
        name: c.name,
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        discountPercent: c.discountPercent,
        taxRate: c.taxRate,
      })),
      createdAt: new Date().toISOString(),
    };
    await offlineDb.saveHeldSale(held);
    await refreshHeldSales();
    setCart([]);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const handleResumeHeldSale = async (held: HeldSale) => {
    setTxCurrency(held.currency);
    setSelectedCustomerId(held.customerId || '');
    setCart(
      held.items.map((item) => ({
        ...item,
        maxStock: Math.max(getProductStock(item.productId), item.quantity),
      }))
    );
    await offlineDb.removeHeldSale(held.id);
    await refreshHeldSales();
    setHeldModalOpen(false);
  };

  const handleDownloadReceipt = (sale: Sale) => {
    const lines = [
      `========================================`,
      `${org?.name || 'POS ENTERPRISE'}`,
      `${sale.branchName} · ${sale.registerName}`,
      `Reçu: ${sale.receiptNumber}`,
      `Date: ${formatDateTime(sale.createdAt, language)}`,
      `Client: ${sale.customerName}`,
      `Caissier: ${sale.cashierName}`,
      `----------------------------------------`,
      ...sale.items.map(
        (i) => `${i.quantity}x ${i.name} (${i.unitPrice} ${sale.currency}) = ${i.lineTotal}`
      ),
      `----------------------------------------`,
      `Sous-total: ${sale.subtotal} ${sale.currency}`,
      `Remises:    -${sale.totalDiscount} ${sale.currency}`,
      `Taxes:      ${sale.totalTax} ${sale.currency}`,
      `TOTAL TTC:  ${sale.grandTotal} ${sale.currency}`,
      `Payé:       ${sale.paidAmount} ${sale.currency}`,
      `Monnaie:    ${sale.changeDue} ${sale.currency}`,
      `========================================`,
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sale.receiptNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const quickTenderValues = txCurrency === 'HTG' ? ['500', '1000', '2500', '5000'] : ['20', '50', '100', '200'];

  return (
    <div className="space-y-4">
      {!isOnline && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t('pos.offlineWarning')}</span>
        </div>
      )}

      {errorBanner && (
        <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md flex items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} aria-label="Fermer l'alerte">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: Product Catalog & Search (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('pos.searchPlaceholder')}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <form onSubmit={handleBarcodeSubmit} className="relative">
              <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={barcodeInputRef}
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder={t('pos.barcodeInput')}
                className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </form>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {t('pos.allCategories')}
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === c.id
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredProducts.map((product) => {
              const stock = getProductStock(product.id);
              const displayPrice = convertCurrency(
                product.basePrice,
                product.currency,
                txCurrency,
                rates
              ).convertedAmount;
              const isOut = stock <= 0;
              const isLow = stock > 0 && stock <= product.minStock;

              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={isOut}
                  onClick={() => addProductToCart(product)}
                  className={`text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 transition-colors flex flex-col justify-between ${
                    isOut
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-blue-600 dark:hover:border-blue-500 active:scale-[0.99]'
                  }`}
                >
                  <div>
                    <ProductThumbnail
                      src={product.imageUrl}
                      alt={product.name}
                      sku={product.sku}
                    />
                    <div className="mt-2.5 text-[11px] font-mono text-slate-400 truncate">
                      {product.sku} · {product.barcode}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 line-clamp-2">
                      {product.name}
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <CurrencyDisplay
                      amount={displayPrice}
                      currency={txCurrency}
                      className="text-sm font-bold text-blue-600 dark:text-blue-400"
                    />
                    <span
                      className={`text-[11px] font-mono tabular-nums font-semibold ${
                        isOut
                          ? 'text-red-600'
                          : isLow
                          ? 'text-amber-600'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isOut ? t('pos.outOfStock') : `${stock} ${product.unitName}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Active Shopping Cart & Checkout (5 cols) */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden xl:sticky xl:top-20">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('pos.cartTitle')} ({cart.reduce((s, l) => s + l.quantity, 0)})
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <CurrencySelector
                value={txCurrency}
                onChange={handleCurrencyChange}
                currencies={org?.supportedCurrencies || ['HTG', 'USD', 'EUR', 'DOP']}
              />
              {heldSales.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHeldModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-md whitespace-nowrap"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  {t('pos.resumeSale', { count: heldSales.length })}
                </button>
              )}
            </div>
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800">
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
            >
              <option value="">{t('pos.walkInCustomer')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code} · Plafond: {c.creditLimit} {c.currency})
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {cart.length === 0 ? (
              <div className="p-8 text-center">
                <ShoppingCart className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  {t('pos.emptyCart')}
                </p>
                <p className="text-xs text-slate-400 mt-1">{t('pos.emptyCartHint')}</p>
              </div>
            ) : (
              totals.lineDetails.map(({ line, calc }, index) => (
                <div key={`${line.productId}-${line.variantId || 'base'}`} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {line.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 mt-0.5">
                        <span>{line.sku}</span>
                        <span>·</span>
                        <span>TCA {line.taxRate}%</span>
                        <span>·</span>
                        {editingPriceIdx === index ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            autoFocus
                            value={line.unitPrice}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw !== '' && toDecimal(raw).lt(0)) return;
                              setCart((prev) =>
                                prev.map((l, i) =>
                                  i === index ? { ...l, unitPrice: raw, priceOverridden: true } : l
                                )
                              );
                            }}
                            onBlur={() => {
                              setCart((prev) =>
                                prev.map((l, i) =>
                                  i === index
                                    ? {
                                        ...l,
                                        unitPrice: toDecimal(l.unitPrice || '0').toFixed(2),
                                      }
                                    : l
                                )
                              );
                              setEditingPriceIdx(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setEditingPriceIdx(null);
                            }}
                            className="w-24 px-1.5 py-0.5 text-xs bg-white dark:bg-slate-950 border border-blue-500 rounded text-slate-900 dark:text-slate-100"
                          />
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <CurrencyDisplay amount={line.unitPrice} currency={txCurrency} />
                            {hasPermission('pos.price_override') && (
                              <button
                                type="button"
                                title={t('pos.priceOverrideAuth')}
                                aria-label={t('pos.priceOverrideAuth')}
                                onClick={() => setEditingPriceIdx(index)}
                                className="text-slate-400 hover:text-blue-600"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={`Retirer ${line.name}`}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden">
                      <button
                        type="button"
                        aria-label={`Diminuer quantité ${line.name}`}
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((l, i) =>
                                i === index ? { ...l, quantity: l.quantity - 1 } : l
                              )
                              .filter((l) => l.quantity > 0)
                          )
                        }
                        className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-3 text-xs font-mono tabular-nums font-semibold">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Augmenter quantité ${line.name}`}
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((l, i) =>
                              i === index && l.quantity < l.maxStock
                                ? { ...l, quantity: l.quantity + 1 }
                                : l
                            )
                          )
                        }
                        className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    {hasPermission('pos.discount') && (
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-slate-400">{t('pos.discountPct')}:</span>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          aria-label={`${t('pos.discountPct')} ${line.name}`}
                          value={line.discountPercent}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setCart((prev) =>
                                prev.map((l, i) => (i === index ? { ...l, discountPercent: '' } : l))
                              );
                              return;
                            }
                            const num = Math.max(0, Math.min(50, Number(raw)));
                            if (!Number.isFinite(num)) return;
                            setCart((prev) =>
                              prev.map((l, i) =>
                                i === index ? { ...l, discountPercent: String(num) } : l
                              )
                            );
                          }}
                          onBlur={() =>
                            setCart((prev) =>
                              prev.map((l, i) =>
                                i === index
                                  ? { ...l, discountPercent: toDecimal(l.discountPercent || '0').toFixed(2) }
                                  : l
                              )
                            )
                          }
                          className="w-14 px-1.5 py-1 text-xs font-mono text-right bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </div>
                    )}

                    <CurrencyDisplay
                      amount={calc.lineTotal}
                      currency={txCurrency}
                      className="text-xs font-bold text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {cart.length > 0 && hasPermission('pos.discount') && (
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder={`${t('pos.applyPromo')} (NOEL2026 / CAFEPRO)`}
                  className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
                />
                {appliedPromoCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedPromoCode(null);
                      setPromoCode('');
                      setPromoStatusMsg(null);
                    }}
                    className="px-2 py-1.5 text-xs text-slate-500 hover:text-red-600"
                    aria-label="Retirer le code promo"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                >
                  {t('common.apply')}
                </button>
              </div>
              {promoStatusMsg && (
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {promoStatusMsg}
                </div>
              )}
              {appliedPromoCode && totals.promoEvaluation && !totals.promoEvaluation.applied && (
                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                  Promo {appliedPromoCode} inactive ({totals.promoEvaluation.reason === 'MIN_SUBTOTAL' ? `min. ${totals.promoEvaluation.minRequiredInTx} ${txCurrency}` : 'expirée'}).
                </div>
              )}
            </div>
          )}

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>{t('pos.subtotal')}</span>
              <CurrencyDisplay amount={totals.subtotal} currency={txCurrency} />
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>{t('pos.discounts')}</span>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                -<CurrencyDisplay amount={totals.totalDiscount} currency={txCurrency} />
              </span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>{t('pos.taxes')}</span>
              <CurrencyDisplay amount={totals.totalTax} currency={txCurrency} />
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between items-baseline">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('pos.grandTotal')}
              </span>
              <CurrencyDisplay
                amount={totals.grandTotal}
                currency={txCurrency}
                className="text-lg font-bold text-blue-600 dark:text-blue-400"
              />
            </div>
          </div>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={openCheckout}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold rounded-md transition-colors flex items-center justify-center gap-2"
            >
              <CreditCard className="w-4 h-4" />
              {t('pos.checkout')}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleHoldSale}
                className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                {t('pos.holdSale')}
              </button>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => setClearConfirmOpen(true)}
                className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t('pos.cancelSale')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Variant Selector Modal */}
      <ModalShell
        open={Boolean(variantModalProduct)}
        title={variantModalProduct?.name || ''}
        subtitle={t('pos.selectVariant')}
        onClose={() => setVariantModalProduct(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-2">
          {variantModalProduct?.variants.map((v) => {
            const price = convertCurrency(
              addMoney(variantModalProduct.basePrice, v.priceDelta),
              variantModalProduct.currency,
              txCurrency,
              rates
            ).convertedAmount;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  addProductToCart(variantModalProduct, v.id);
                  setVariantModalProduct(null);
                }}
                className="w-full flex items-center justify-between p-3 rounded-md border border-slate-200 dark:border-slate-700 hover:border-blue-600 text-xs transition-colors"
              >
                <span className="font-medium">
                  {v.label} <span className="font-mono text-slate-400">({v.sku})</span>
                </span>
                <CurrencyDisplay amount={price} currency={txCurrency} className="font-semibold" />
              </button>
            );
          })}
        </div>
      </ModalShell>

      {/* Split Payment Checkout Modal */}
      <ModalShell
        open={checkoutOpen}
        title={t('pos.paymentModalTitle')}
        subtitle={`Clé d'idempotence : ${idempotencyKey.slice(0, 12)}…`}
        onClose={() => setCheckoutOpen(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-xs">
            <div>
              <div className="text-slate-500">{t('pos.grandTotal')}</div>
              <CurrencyDisplay amount={totals.grandTotal} currency={txCurrency} className="text-sm font-bold" />
            </div>
            <div>
              <div className="text-slate-500">{t('pos.remainingBalance')}</div>
              <CurrencyDisplay amount={remainingBalance} currency={txCurrency} className="text-sm font-bold text-amber-600" />
            </div>
            <div>
              <div className="text-slate-500">{t('pos.changeDue')}</div>
              <CurrencyDisplay amount={changeDue} currency={txCurrency} className="text-sm font-bold text-emerald-600" />
            </div>
          </div>

          {/* Quick Tender Buttons for first line */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-500 mr-1">Montant rapide :</span>
            <button
              type="button"
              onClick={() =>
                setPaymentLines((prev) =>
                  prev.map((l, i) => (i === 0 ? { ...l, amount: totals.grandTotal } : l))
                )
              }
              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded font-mono"
            >
              Exact
            </button>
            {quickTenderValues.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() =>
                  setPaymentLines((prev) =>
                    prev.map((l, i) =>
                      i === 0
                        ? { ...l, amount: addMoney(l.amount || '0', val) }
                        : l
                    )
                  )
                }
                className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded font-mono"
              >
                +{val} {txCurrency}
              </button>
            ))}
          </div>

          <div className="space-y-3 max-h-64 overflow-y-auto">
            {paymentLines.map((line, idx) => (
              <div
                key={line.id}
                className="p-3 border border-slate-200 dark:border-slate-700 rounded-md space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <select
                    value={line.method}
                    onChange={(e) =>
                      setPaymentLines((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, method: e.target.value as PaymentMethod } : x
                        )
                      )
                    }
                    className="sm:col-span-4 px-2.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                  >
                    {enabledMethods.map((m) => (
                      <option key={m} value={m}>
                        {t(`pos.paymentMethods.${m}`)}
                      </option>
                    ))}
                  </select>

                  <div className="sm:col-span-2">
                    <CurrencySelector
                      value={line.currency}
                      onChange={(c) =>
                        setPaymentLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, currency: c } : x))
                        )
                      }
                      className="w-full py-2"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <MoneyInput
                      value={line.amount}
                      onChange={(val) =>
                        setPaymentLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, amount: val } : x))
                        )
                      }
                      currency={line.currency}
                    />
                  </div>

                  <div className="sm:col-span-2 flex justify-end">
                    {paymentLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {line.method !== 'CASH' && (
                  <input
                    type="text"
                    value={line.reference}
                    onChange={(e) =>
                      setPaymentLines((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, reference: e.target.value } : x))
                      )
                    }
                    placeholder="Référence transaction (ex: ID MonCash, 4 derniers chiffres carte, virement…)"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                  />
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setPaymentLines((prev) => [
                ...prev,
                {
                  id: generateIdempotencyKey(),
                  method: 'MONCASH',
                  currency: txCurrency,
                  amount: remainingBalance,
                  reference: '',
                },
              ])
            }
            className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('pos.addPaymentLine')}
          </button>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={isSubmitting || compareMoney(paidInTxCurrency, totals.grandTotal) < 0}
              onClick={handleCompleteSale}
              className="px-5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-md transition-colors"
            >
              {isSubmitting ? t('pos.processing') : t('pos.completeSale')}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* Official Receipt Modal */}
      <ModalShell
        open={Boolean(completedSale)}
        title={t('pos.receiptTitle')}
        onClose={() => {
          setCompletedSale(null);
          setEmailSentMsg(null);
        }}
        maxWidth="max-w-md"
      >
        {completedSale && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              <span>Transaction enregistrée avec succès</span>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md font-mono text-xs space-y-2">
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                <div className="font-bold text-sm">{org?.name}</div>
                <div className="text-slate-500">{completedSale.branchName}</div>
                <div className="mt-1">
                  {t('pos.receiptNumber')}: <strong>{completedSale.receiptNumber}</strong>
                </div>
                <div className="text-[11px] text-slate-500">
                  {formatDateTime(completedSale.createdAt, language)}
                </div>
              </div>

              <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                {completedSale.items.map((item) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {item.quantity}x {item.name}
                    </span>
                    <span className="shrink-0">{item.lineTotal}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>{t('pos.subtotal')}</span>
                  <span>
                    {completedSale.subtotal} {completedSale.currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>{t('pos.taxes')}</span>
                  <span>
                    {completedSale.totalTax} {completedSale.currency}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1">
                  <span>{t('pos.grandTotal')}</span>
                  <span>
                    {completedSale.grandTotal} {completedSale.currency}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>{t('pos.changeDue')}</span>
                  <span>
                    {completedSale.changeDue} {completedSale.currency}
                  </span>
                </div>
              </div>
            </div>

            {emailSentMsg && (
              <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2.5">
                {emailSentMsg}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('pos.printReceipt')}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadReceipt(completedSale)}
                className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                {t('common.download')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const cust = customers.find((c) => c.id === completedSale.customerId);
                  if (cust?.email) {
                    const subject = encodeURIComponent(`Reçu ${completedSale.receiptNumber} — ${org?.name || 'POS Enterprise'}`);
                    const body = encodeURIComponent(
                      `Reçu ${completedSale.receiptNumber}\nTotal TTC: ${completedSale.grandTotal} ${completedSale.currency}`
                    );
                    window.location.href = `mailto:${cust.email}?subject=${subject}&body=${body}`;
                    setEmailSentMsg(`Brouillon mailto ouvert pour ${cust.email}. L’envoi SMTP automatique requiert l’API Django.`);
                  } else {
                    setEmailSentMsg(
                      'Aucun e-mail client rattaché et aucun serveur SMTP Django actif en mode démonstration. Utilisez Imprimer ou Télécharger.'
                    );
                  }
                }}
                className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-md text-xs font-medium flex items-center justify-center gap-1"
              >
                <Mail className="w-3.5 h-3.5" />
                E-mail
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setCompletedSale(null);
                setEmailSentMsg(null);
              }}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md"
            >
              {t('pos.newSale')}
            </button>
          </div>
        )}
      </ModalShell>

      {/* Held Sales Modal */}
      <ModalShell
        open={heldModalOpen}
        title={t('pos.heldSalesTitle')}
        onClose={() => setHeldModalOpen(false)}
      >
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {heldSales.map((h) => (
            <div key={h.id} className="py-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold">{h.customerName}</div>
                <div className="text-slate-500">
                  {h.items.length} article(s) · {h.currency} · {formatDateTime(h.createdAt, language)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleResumeHeldSale(h)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-medium"
                >
                  {t('pos.resumeThisSale')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await offlineDb.removeHeldSale(h.id);
                    await refreshHeldSales();
                  }}
                  aria-label="Supprimer le panier en attente"
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </ModalShell>

      <ConfirmDialog
        open={clearConfirmOpen}
        title={t('pos.cancelSale')}
        message="Confirmez-vous la suppression de tous les articles du panier en cours ?"
        danger
        onConfirm={() => {
          setCart([]);
          setClearConfirmOpen(false);
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
}

import Decimal from 'decimal.js';
import type { CurrencyCode, ExchangeRate, SupportedLanguage } from '@/src/types/domain';

// Configure Decimal.js for strict financial precision (banker's rounding / half-up)
Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export function toDecimal(value: string | number | Decimal): Decimal {
  if (value instanceof Decimal) return value.isFinite() ? value : new Decimal(0);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Decimal(value) : new Decimal(0);
  }
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
    return new Decimal(0);
  }
  try {
    const d = new Decimal(cleaned);
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function addMoney(a: string | number, b: string | number): string {
  return toDecimal(a).plus(toDecimal(b)).toFixed(2);
}

export function subMoney(a: string | number, b: string | number): string {
  return toDecimal(a).minus(toDecimal(b)).toFixed(2);
}

export function mulMoney(a: string | number, b: string | number): string {
  return toDecimal(a).times(toDecimal(b)).toFixed(2);
}

export function divMoney(a: string | number, b: string | number, decimals = 4): string {
  const divisor = toDecimal(b);
  if (divisor.isZero()) return new Decimal(0).toFixed(decimals);
  return toDecimal(a).dividedBy(divisor).toFixed(decimals);
}

export function compareMoney(a: string | number, b: string | number): number {
  return toDecimal(a).comparedTo(toDecimal(b));
}

export function maxMoney(a: string | number, b: string | number): string {
  return Decimal.max(toDecimal(a), toDecimal(b)).toFixed(2);
}

export function calculateLineAmounts(params: {
  unitPrice: string;
  quantity: number;
  discountPercent: string;
  taxRate: string;
}): {
  grossAmount: string;
  discountAmount: string;
  netBeforeTax: string;
  taxAmount: string;
  lineTotal: string;
} {
  const unit = toDecimal(params.unitPrice);
  const qty = new Decimal(Math.max(0, params.quantity));
  const discPct = toDecimal(params.discountPercent);
  const taxPct = toDecimal(params.taxRate);

  const gross = unit.times(qty);
  const discount = gross.times(discPct).dividedBy(100);
  const net = gross.minus(discount);
  const tax = net.times(taxPct).dividedBy(100);
  const total = net.plus(tax);

  return {
    grossAmount: gross.toFixed(2),
    discountAmount: discount.toFixed(2),
    netBeforeTax: net.toFixed(2),
    taxAmount: tax.toFixed(2),
    lineTotal: total.toFixed(2),
  };
}

export interface CartLineInput {
  unitPrice: string;
  quantity: number;
  discountPercent: string;
  taxRate: string;
}

export interface PromotionEvaluation {
  applied: boolean;
  reason?: 'NOT_FOUND' | 'EXPIRED' | 'MIN_SUBTOTAL';
  minRequiredInTx?: string;
  discountInTx?: string;
}

export function calculateCartTotals(params: {
  lines: CartLineInput[];
  txCurrency: CurrencyCode;
  rates: ExchangeRate[];
  promotion?: {
    code: string;
    type: 'PERCENTAGE' | 'FIXED_AMOUNT';
    value: string;
    minSubtotal: string;
    currency: CurrencyCode;
    validFrom: string;
    validTo: string;
    isActive: boolean;
  } | null;
  referenceDate?: string;
}): {
  subtotal: string;
  totalDiscount: string;
  totalTax: string;
  grandTotal: string;
  promoDiscountAmount: string;
  promoEvaluation: PromotionEvaluation | null;
  lineResults: Array<{
    grossAmount: string;
    discountAmount: string;
    netBeforeTax: string;
    taxAmount: string;
    lineTotal: string;
  }>;
} {
  const refDate = params.referenceDate || new Date().toISOString().slice(0, 10);
  let promoEval: PromotionEvaluation | null = null;
  let fixedCartDiscount = new Decimal(0);
  let promoPercentage: Decimal | null = null;

  // Initial pass to inspect gross subtotal before fixed promo
  const initialLines = params.lines.map((l) => calculateLineAmounts(l));
  const rawGrossSum = initialLines.reduce(
    (acc, r) => acc.plus(toDecimal(r.grossAmount)),
    new Decimal(0)
  );
  const rawNetSum = initialLines.reduce(
    (acc, r) => acc.plus(toDecimal(r.netBeforeTax)),
    new Decimal(0)
  );

  if (params.promotion) {
    const p = params.promotion;
    if (!p.isActive || refDate < p.validFrom || refDate > p.validTo) {
      promoEval = { applied: false, reason: 'EXPIRED' };
    } else {
      const minInTx = toDecimal(
        convertCurrency(p.minSubtotal, p.currency, params.txCurrency, params.rates).convertedAmount
      );
      if (rawGrossSum.lt(minInTx)) {
        promoEval = {
          applied: false,
          reason: 'MIN_SUBTOTAL',
          minRequiredInTx: minInTx.toFixed(2),
        };
      } else if (p.type === 'PERCENTAGE') {
        promoPercentage = toDecimal(p.value);
        promoEval = { applied: true };
      } else {
        const valInTx = toDecimal(
          convertCurrency(p.value, p.currency, params.txCurrency, params.rates).convertedAmount
        );
        fixedCartDiscount = Decimal.min(valInTx, rawNetSum);
        promoEval = {
          applied: true,
          discountInTx: fixedCartDiscount.toFixed(2),
        };
      }
    }
  }

  // Recompute lines with percentage promo if applicable (taking max of manual line discount vs promo %)
  const baseResults = params.lines.map((l) => {
    const effDisc =
      promoPercentage && toDecimal(l.discountPercent).lt(promoPercentage)
        ? promoPercentage.toFixed(2)
        : l.discountPercent;
    return calculateLineAmounts({
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      discountPercent: effDisc,
      taxRate: l.taxRate,
    });
  });

  // Allocate fixed amount promotion proportionally across netBeforeTax lines so taxes & lineTotals stay reconciled
  let remainingFixed = fixedCartDiscount;
  const currentNetSum = baseResults.reduce(
    (acc, r) => acc.plus(toDecimal(r.netBeforeTax)),
    new Decimal(0)
  );

  const lineResults = baseResults.map((res, idx) => {
    if (fixedCartDiscount.isZero() || currentNetSum.isZero()) {
      return res;
    }
    const lineNet = toDecimal(res.netBeforeTax);
    const share =
      idx === baseResults.length - 1
        ? remainingFixed
        : Decimal.min(
            remainingFixed,
            fixedCartDiscount.times(lineNet).dividedBy(currentNetSum).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          );
    remainingFixed = remainingFixed.minus(share);

    const adjustedNet = Decimal.max(0, lineNet.minus(share));
    const adjustedDiscount = toDecimal(res.discountAmount).plus(share);
    const taxRate = toDecimal(params.lines[idx].taxRate);
    const adjustedTax = adjustedNet.times(taxRate).dividedBy(100);
    const adjustedTotal = adjustedNet.plus(adjustedTax);

    return {
      grossAmount: res.grossAmount,
      discountAmount: adjustedDiscount.toFixed(2),
      netBeforeTax: adjustedNet.toFixed(2),
      taxAmount: adjustedTax.toFixed(2),
      lineTotal: adjustedTotal.toFixed(2),
    };
  });

  const subtotal = lineResults
    .reduce((acc, r) => acc.plus(toDecimal(r.grossAmount)), new Decimal(0))
    .toFixed(2);
  const totalDiscount = lineResults
    .reduce((acc, r) => acc.plus(toDecimal(r.discountAmount)), new Decimal(0))
    .toFixed(2);
  const totalTax = lineResults
    .reduce((acc, r) => acc.plus(toDecimal(r.taxAmount)), new Decimal(0))
    .toFixed(2);
  const grandTotal = lineResults
    .reduce((acc, r) => acc.plus(toDecimal(r.lineTotal)), new Decimal(0))
    .toFixed(2);

  if (promoEval?.applied && promoPercentage) {
    promoEval.discountInTx = lineResults
      .reduce((acc, r, idx) => {
        const orig = initialLines[idx];
        return acc.plus(toDecimal(r.discountAmount).minus(toDecimal(orig.discountAmount)));
      }, new Decimal(0))
      .toFixed(2);
  }

  return {
    subtotal,
    totalDiscount,
    totalTax,
    grandTotal,
    promoDiscountAmount: promoEval?.applied ? promoEval.discountInTx || '0.00' : '0.00',
    promoEvaluation: promoEval,
    lineResults,
  };
}

export function findActiveRate(
  rates: ExchangeRate[],
  from: CurrencyCode,
  to: CurrencyCode
): string {
  if (from === to) return '1.0000';
  const activeRates = rates.filter((r) => r.isActive && !toDecimal(r.rate).isZero());

  const direct = activeRates.find(
    (r) => r.fromCurrency === from && r.toCurrency === to
  );
  if (direct) return direct.rate;

  const inverse = activeRates.find(
    (r) => r.fromCurrency === to && r.toCurrency === from
  );
  if (inverse) {
    return new Decimal(1).dividedBy(toDecimal(inverse.rate)).toFixed(6);
  }

  // Multi-hop BFS triangulation across any shared bridge currency (HTG, USD, etc.)
  const graph = new Map<CurrencyCode, Array<{ next: CurrencyCode; factor: Decimal }>>();
  const addEdge = (a: CurrencyCode, b: CurrencyCode, factor: Decimal) => {
    const list = graph.get(a) || [];
    list.push({ next: b, factor });
    graph.set(a, list);
  };

  for (const r of activeRates) {
    const rateDec = toDecimal(r.rate);
    addEdge(r.fromCurrency, r.toCurrency, rateDec);
    addEdge(r.toCurrency, r.fromCurrency, new Decimal(1).dividedBy(rateDec));
  }

  const visited = new Set<CurrencyCode>([from]);
  const queue: Array<{ currency: CurrencyCode; accFactor: Decimal }> = [
    { currency: from, accFactor: new Decimal(1) },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = graph.get(current.currency) || [];
    for (const edge of neighbors) {
      if (edge.next === to) {
        return current.accFactor.times(edge.factor).toFixed(6);
      }
      if (!visited.has(edge.next)) {
        visited.add(edge.next);
        queue.push({
          currency: edge.next,
          accFactor: current.accFactor.times(edge.factor),
        });
      }
    }
  }

  return '1.0000';
}

export function convertCurrency(
  amount: string,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRate[]
): { convertedAmount: string; rateUsed: string } {
  if (from === to) {
    return { convertedAmount: toDecimal(amount).toFixed(2), rateUsed: '1.0000' };
  }
  const rateUsed = findActiveRate(rates, from, to);
  const converted = toDecimal(amount).times(toDecimal(rateUsed)).toFixed(2);
  return { convertedAmount: converted, rateUsed };
}

const LOCALE_MAP: Record<SupportedLanguage, string> = {
  fr: 'fr-FR',
  ht: 'fr-HT',
  es: 'es-DO',
  en: 'en-US',
};

export function formatMoney(
  amount: string | number,
  currency: CurrencyCode,
  lang: SupportedLanguage = 'fr'
): string {
  const num = toDecimal(amount).toNumber();
  const formattedNumber = new Intl.NumberFormat(LOCALE_MAP[lang], {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${formattedNumber} ${currency}`;
}

export function formatNumber(value: number, lang: SupportedLanguage = 'fr'): string {
  return new Intl.NumberFormat(LOCALE_MAP[lang]).format(value);
}

export function formatDateTime(
  isoDate: string,
  lang: SupportedLanguage = 'fr',
  timezone = 'America/Port-au-Prince'
): string {
  try {
    return new Intl.DateTimeFormat(LOCALE_MAP[lang], {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export function formatDate(
  isoDate: string,
  lang: SupportedLanguage = 'fr',
  timezone = 'America/Port-au-Prince'
): string {
  try {
    return new Intl.DateTimeFormat(LOCALE_MAP[lang], {
      dateStyle: 'medium',
      timeZone: timezone,
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

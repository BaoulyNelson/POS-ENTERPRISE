from collections import deque
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Iterable, Optional

TWO_PLACES = Decimal('0.01')
FOUR_PLACES = Decimal('0.0001')
SIX_PLACES = Decimal('0.000001')
HUNDRED = Decimal('100')


def to_decimal(value) -> Decimal:
    if isinstance(value, Decimal):
        return value if value.is_finite() else Decimal('0')
    if isinstance(value, (int, float)):
        try:
            d = Decimal(str(value))
            return d if d.is_finite() else Decimal('0')
        except InvalidOperation:
            return Decimal('0')
    cleaned = str(value or '').strip()
    if not cleaned or cleaned in ('-', '.', '-.'):
        return Decimal('0')
    try:
        d = Decimal(cleaned)
        return d if d.is_finite() else Decimal('0')
    except InvalidOperation:
        return Decimal('0')


def q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def fmt2(value) -> str:
    return f'{q2(to_decimal(value)):.2f}'


def calculate_line_amounts(unit_price, quantity: int, discount_percent, tax_rate) -> dict[str, Decimal]:
    unit = to_decimal(unit_price)
    qty = Decimal(max(0, int(quantity)))
    disc_pct = to_decimal(discount_percent)
    tax_pct = to_decimal(tax_rate)

    gross = unit * qty
    discount = (gross * disc_pct) / HUNDRED
    net = gross - discount
    tax = (net * tax_pct) / HUNDRED
    total = net + tax

    return {
        'gross': gross,
        'discount': discount,
        'net': net,
        'tax': tax,
        'total': total,
    }


def find_active_rate(rates: Iterable, from_currency: str, to_currency: str) -> Decimal:
    if from_currency == to_currency:
        return Decimal('1.0000')

    active = [r for r in rates if r.is_active and to_decimal(r.rate) > 0]

    for r in active:
        if r.from_currency == from_currency and r.to_currency == to_currency:
            return to_decimal(r.rate)

    for r in active:
        if r.from_currency == to_currency and r.to_currency == from_currency:
            return (Decimal('1') / to_decimal(r.rate)).quantize(SIX_PLACES, rounding=ROUND_HALF_UP)

    graph: dict[str, list[tuple[str, Decimal]]] = {}
    for r in active:
        rate_dec = to_decimal(r.rate)
        graph.setdefault(r.from_currency, []).append((r.to_currency, rate_dec))
        graph.setdefault(r.to_currency, []).append((r.from_currency, Decimal('1') / rate_dec))

    visited = {from_currency}
    queue = deque([(from_currency, Decimal('1'))])

    while queue:
        curr, acc = queue.popleft()
        for nxt, factor in graph.get(curr, []):
            if nxt == to_currency:
                return (acc * factor).quantize(SIX_PLACES, rounding=ROUND_HALF_UP)
            if nxt not in visited:
                visited.add(nxt)
                queue.append((nxt, acc * factor))

    return Decimal('1.0000')


def convert_currency(amount, from_currency: str, to_currency: str, rates: Iterable) -> tuple[Decimal, Decimal]:
    amt = to_decimal(amount)
    if from_currency == to_currency:
        return q2(amt), Decimal('1.0000')
    rate_used = find_active_rate(rates, from_currency, to_currency)
    return q2(amt * rate_used), rate_used


def calculate_cart_totals(
    lines: list[dict],
    tx_currency: str,
    rates: Iterable,
    promotion=None,
    reference_date: Optional[str] = None,
) -> dict:
    ref_day = reference_date or date.today().isoformat()
    promo_eval = None
    fixed_cart_discount = Decimal('0')
    promo_percentage = None

    initial = [
        calculate_line_amounts(l['unit_price'], l['quantity'], l['discount_percent'], l['tax_rate'])
        for l in lines
    ]
    raw_gross_sum = sum((r['gross'] for r in initial), Decimal('0'))
    raw_net_sum = sum((r['net'] for r in initial), Decimal('0'))

    if promotion is not None:
        valid_from = promotion.valid_from.isoformat() if hasattr(promotion.valid_from, 'isoformat') else str(promotion.valid_from)
        valid_to = promotion.valid_to.isoformat() if hasattr(promotion.valid_to, 'isoformat') else str(promotion.valid_to)
        if not promotion.is_active or ref_day < valid_from or ref_day > valid_to:
            promo_eval = {'applied': False, 'reason': 'EXPIRED'}
        else:
            min_in_tx, _ = convert_currency(promotion.min_subtotal, promotion.currency, tx_currency, rates)
            if raw_gross_sum < min_in_tx:
                promo_eval = {
                    'applied': False,
                    'reason': 'MIN_SUBTOTAL',
                    'min_required': fmt2(min_in_tx),
                }
            elif promotion.type == 'PERCENTAGE':
                promo_percentage = to_decimal(promotion.value)
                promo_eval = {'applied': True}
            else:
                val_in_tx, _ = convert_currency(promotion.value, promotion.currency, tx_currency, rates)
                fixed_cart_discount = min(val_in_tx, raw_net_sum)
                promo_eval = {'applied': True}

    base_results = []
    for l in lines:
        eff_disc = to_decimal(l['discount_percent'])
        if promo_percentage is not None and eff_disc < promo_percentage:
            eff_disc = promo_percentage
        res = calculate_line_amounts(l['unit_price'], l['quantity'], eff_disc, l['tax_rate'])
        res['effective_discount_pct'] = eff_disc
        base_results.append(res)

    remaining_fixed = fixed_cart_discount
    current_net_sum = sum((r['net'] for r in base_results), Decimal('0'))
    line_results = []

    for idx, res in enumerate(base_results):
        if fixed_cart_discount == 0 or current_net_sum == 0:
            line_results.append({
                'gross': q2(res['gross']),
                'discount': q2(res['discount']),
                'net': q2(res['net']),
                'tax': q2(res['tax']),
                'total': q2(res['total']),
                'effective_discount_pct': q2(res['effective_discount_pct']),
            })
            continue

        line_net = res['net']
        if idx == len(base_results) - 1:
            share = remaining_fixed
        else:
            share = min(remaining_fixed, q2((fixed_cart_discount * line_net) / current_net_sum))
        remaining_fixed -= share

        adj_net = max(Decimal('0'), line_net - share)
        adj_disc = res['discount'] + share
        tax_rate = to_decimal(lines[idx]['tax_rate'])
        adj_tax = (adj_net * tax_rate) / HUNDRED
        adj_total = adj_net + adj_tax
        line_results.append({
            'gross': q2(res['gross']),
            'discount': q2(adj_disc),
            'net': q2(adj_net),
            'tax': q2(adj_tax),
            'total': q2(adj_total),
            'effective_discount_pct': q2(res['effective_discount_pct']),
        })

    return {
        'subtotal': q2(sum((r['gross'] for r in line_results), Decimal('0'))),
        'total_discount': q2(sum((r['discount'] for r in line_results), Decimal('0'))),
        'total_tax': q2(sum((r['tax'] for r in line_results), Decimal('0'))),
        'grand_total': q2(sum((r['total'] for r in line_results), Decimal('0'))),
        'promo_evaluation': promo_eval,
        'line_results': line_results,
    }

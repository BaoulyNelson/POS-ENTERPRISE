from decimal import Decimal
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.catalog.models import Product, Promotion
from apps.core.models import AuditLog, Branch, CashRegister, gen_id
from apps.core.money import (
    calculate_cart_totals,
    convert_currency,
    find_active_rate,
    fmt2,
    q2,
    to_decimal,
)
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.finance.models import (
    AccountingEntry,
    CashMovement,
    CashSession,
    ExchangeRate,
)
from apps.finance.services import (
    AccountingDomainError,
    PeriodClosedError,
    ensure_period_open,
    post_balanced_entry,
)
from apps.inventory.models import StockBalance, StockMovement
from apps.sales.models import Customer, CustomerPayment, PaymentEntry, RefundRecord, Sale, SaleItem
from apps.sales.serializers import (
    CustomerPaymentSerializer,
    CustomerSerializer,
    RefundRecordSerializer,
    SaleSerializer,
)


class SaleDomainError(Exception):
    def __init__(self, code: str, detail: str, http_status: int = 400):
        self.code = code
        self.detail = detail
        self.http_status = http_status
        super().__init__(detail)


def _error(code: str, message: str, http_status: int) -> Response:
    return Response({'code': code, 'detail': message}, status=http_status)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('customers.view')])
def customers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(CustomerSerializer(Customer.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'customers.credit'):
        return _error('FORBIDDEN', 'Permission customers.credit requise.', status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    name = str(request.data.get('name', '')).strip()
    phone = str(request.data.get('phone', '')).strip()
    if not name or not phone:
        return _error('VALIDATION_ERROR', 'Nom et téléphone du client requis.', status.HTTP_400_BAD_REQUEST)
    credit_limit = to_decimal(request.data.get('creditLimit', '0'))
    if credit_limit < 0:
        return _error('INVALID_AMOUNT', 'Plafond de crédit invalide.', status.HTTP_400_BAD_REQUEST)
    code = str(request.data.get('code') or f"CLI-{timezone.now().strftime('%H%M%S')}").strip().upper()
    if Customer.objects.filter(organization=org, code__iexact=code).exists():
        return _error('DUPLICATE_CODE', f'Le code client "{code}" existe déjà.', status.HTTP_409_CONFLICT)
    cust = Customer.objects.create(
        id=gen_id('cust'),
        organization=org,
        code=code,
        name=name,
        type=request.data.get('type', 'RETAIL'),
        phone=phone,
        email=str(request.data.get('email', '')).strip(),
        address=str(request.data.get('address', '')).strip(),
        tax_id=str(request.data.get('taxId', '')).strip() or None,
        credit_limit=fmt2(credit_limit),
        currency=request.data.get('currency', org.base_currency),
        notes=str(request.data.get('notes', '')).strip(),
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-cust-{cust.id[:8]}',
        organization=org,
        branch_id=request.headers.get('X-Branch-ID') or '',
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='CUSTOMER_CREATED',
        entity='Customer',
        entity_id=cust.code,
        new_state=f'{cust.name} ({cust.type})',
    )
    return Response(CustomerSerializer(cust).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([require_permission('customers.view')])
def customer_detail(request, pk: str):
    org = get_scoped_organization(request)
    cust = Customer.objects.filter(id=pk, organization=org).first()
    if not cust:
        return _error('NOT_FOUND', 'Client introuvable dans cette société.', status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        return Response(CustomerSerializer(cust).data)

    if not has_app_permission(request.user, 'customers.credit'):
        return _error('FORBIDDEN', 'Permission customers.credit requise.', status.HTTP_403_FORBIDDEN)

    if request.method == 'DELETE':
        if to_decimal(cust.current_balance) > 0:
            return _error('OPEN_BALANCE', 'Impossible d’archiver un client avec un solde dû.', status.HTTP_409_CONFLICT)
        cust.is_active = False
        cust.save(update_fields=['is_active'])
        return Response(CustomerSerializer(cust).data)

    data = request.data
    next_name = str(data.get('name', cust.name)).strip()
    next_phone = str(data.get('phone', cust.phone)).strip()
    if not next_name or not next_phone:
        return _error('VALIDATION_ERROR', 'Nom et téléphone requis.', status.HTTP_400_BAD_REQUEST)
    credit_limit = to_decimal(data.get('creditLimit', cust.credit_limit))
    if credit_limit < 0:
        return _error('INVALID_AMOUNT', 'Plafond de crédit invalide.', status.HTTP_400_BAD_REQUEST)
    if data.get('isActive') is False and to_decimal(cust.current_balance) > 0:
        return _error('OPEN_BALANCE', 'Impossible d’archiver un client avec un solde dû.', status.HTTP_409_CONFLICT)

    cust.name = next_name
    cust.type = data.get('type', cust.type)
    cust.phone = next_phone
    if 'email' in data:
        cust.email = str(data.get('email') or '').strip()
    if 'address' in data:
        cust.address = str(data.get('address') or '').strip()
    if 'taxId' in data:
        cust.tax_id = str(data.get('taxId') or '').strip() or None
    cust.credit_limit = fmt2(credit_limit)
    if 'notes' in data:
        cust.notes = str(data.get('notes') or '').strip()
    if 'isActive' in data:
        cust.is_active = bool(data.get('isActive'))
    cust.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-cust-{cust.id[:8]}',
        organization=org,
        branch_id=request.headers.get('X-Branch-ID') or '',
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='CUSTOMER_UPDATED',
        entity='Customer',
        entity_id=cust.code,
        new_state=f'{cust.name} · active={cust.is_active}',
    )
    return Response(CustomerSerializer(cust).data)


@api_view(['GET'])
@permission_classes([require_permission('customers.view')])
def customer_payments_all(request):
    org = get_scoped_organization(request)
    return Response(CustomerPaymentSerializer(CustomerPayment.objects.filter(organization=org), many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('customers.view')])
def customer_payments(request, pk: str):
    org = get_scoped_organization(request)
    if request.method == 'GET':
        return Response(CustomerPaymentSerializer(CustomerPayment.objects.filter(organization=org, customer_id=pk), many=True).data)

    if not has_app_permission(request.user, 'customers.credit'):
        return _error('FORBIDDEN', 'Permission customers.credit requise.', status.HTTP_403_FORBIDDEN)

    amt = to_decimal(request.data.get('amount', '0'))
    if amt <= 0:
        return _error('INVALID_AMOUNT', 'Le montant doit être strictement positif.', status.HTTP_400_BAD_REQUEST)

    pay_currency = request.data.get('currency') or org.base_currency
    method = str(request.data.get('method') or 'CASH').strip().upper()
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))

    closed = ensure_period_open(org, timezone.now().date().isoformat())
    if closed:
        return _error('PERIOD_CLOSED', f'Période {closed.code} clôturée.', status.HTTP_409_CONFLICT)

    with transaction.atomic():
        cust = Customer.objects.select_for_update().filter(id=pk, organization=org).first()
        if not cust:
            return _error('NOT_FOUND', 'Client introuvable.', status.HTTP_404_NOT_FOUND)
        in_cust_curr, _ = convert_currency(amt, pay_currency, cust.currency, rates)
        if in_cust_curr > to_decimal(cust.current_balance):
            return _error('OVERPAYMENT', f'Règlement ({in_cust_curr} {cust.currency}) supérieur à la créance.', status.HTTP_400_BAD_REQUEST)

        prev_balance = cust.current_balance
        cust.current_balance = q2(to_decimal(cust.current_balance) - in_cust_curr)
        cust.save(update_fields=['current_balance'])

        seq = CustomerPayment.objects.filter(organization=org).count() + 101
        pay_num = f'REG-CLI-{seq:04d}'
        while CustomerPayment.objects.filter(organization=org, payment_number=pay_num).exists():
            seq += 1
            pay_num = f'REG-CLI-{seq:04d}'
        payment = CustomerPayment.objects.create(
            id=gen_id('cpay'),
            organization=org,
            customer=cust,
            customer_name=cust.name,
            payment_number=pay_num,
            amount=q2(amt),
            currency=pay_currency,
            amount_in_customer_currency=in_cust_curr,
            method=method,
            reference=str(request.data.get('reference') or '').strip() or None,
            notes=str(request.data.get('notes') or '').strip(),
            recorded_by=request.user.full_name,
        )

        if method == 'CASH':
            pref_branch = request.headers.get('X-Branch-ID') or ''
            open_session_qs = CashSession.objects.select_for_update().filter(organization=org, status='OPEN')
            open_session = (
                open_session_qs.filter(branch_id=pref_branch).first() if pref_branch else None
            ) or open_session_qs.first()
            if open_session:
                balances = dict(open_session.expected_balances or {})
                balances[pay_currency] = fmt2(to_decimal(balances.get(pay_currency, '0.00')) + q2(amt))
                open_session.expected_balances = balances
                open_session.save(update_fields=['expected_balances'])
                CashMovement.objects.create(
                    id=gen_id('cm'),
                    organization=org,
                    branch_id=open_session.branch_id,
                    session=open_session,
                    register_name=open_session.register_name,
                    type='CASH_IN',
                    currency=pay_currency,
                    amount=q2(amt),
                    reason=f'Règlement créance client {cust.name} ({pay_num})',
                    performed_by=request.user.full_name,
                )

        base_amt, _ = convert_currency(amt, pay_currency, org.base_currency, rates)
        cash_acc_code = '101100' if method in ('CASH', 'MONCASH', 'NATCASH') else '111100'
        try:
            post_balanced_entry(
                org=org,
                journal_code='J-TRS',
                reference=payment.payment_number,
                description=f'Encaissement créance client — {cust.name}',
                lines=[
                    (cash_acc_code, f'Trésorerie ({method})', base_amt, Decimal('0.00')),
                    ('4110', 'Clients & Créances', Decimal('0.00'), base_amt),
                ],
                posted_by=request.user.full_name,
                currency=org.base_currency,
                entry_prefix='ECR-REG',
            )
        except PeriodClosedError as exc:
            return _error('PERIOD_CLOSED', str(exc), status.HTTP_409_CONFLICT)

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-cpay-{payment.id[:8]}',
            organization=org,
            branch_id=request.headers.get('X-Branch-ID') or '',
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='CUSTOMER_PAYMENT_RECORDED',
            entity='CustomerPayment',
            entity_id=payment.payment_number,
            previous_state=f'{prev_balance} {cust.currency}',
            new_state=f'{cust.current_balance} {cust.currency}',
        )

    return Response(CustomerPaymentSerializer(payment).data, status=status.HTTP_201_CREATED)


def create_sale_atomic(org, user, data: dict, idempotency_key: str, from_offline_sync: bool = False) -> tuple[Sale, bool]:
    existing = Sale.objects.filter(organization=org, idempotency_key=idempotency_key).prefetch_related('items', 'payments').first()
    if existing:
        return existing, False

    closed = ensure_period_open(org, timezone.now().date().isoformat())
    if closed:
        raise SaleDomainError('PERIOD_CLOSED', f'Période {closed.code} clôturée.', status.HTTP_409_CONFLICT)

    branch = Branch.objects.filter(id=data.get('branchId'), organization=org).first()
    register = CashRegister.objects.filter(id=data.get('registerId'), organization=org, branch_id=data.get('branchId')).first()
    if not branch or not register:
        raise SaleDomainError('TENANT_ERROR', 'Société, succursale ou caisse invalide.', status.HTTP_403_FORBIDDEN)

    items_payload = data.get('items') or []
    payments_payload = data.get('payments') or []
    if not items_payload:
        raise SaleDomainError('EMPTY_CART', 'Le panier ne contient aucun article.', status.HTTP_400_BAD_REQUEST)

    tx_currency = data.get('currency') or org.base_currency
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    tx_to_base_rate = find_active_rate(rates, tx_currency, org.base_currency)

    can_discount = has_app_permission(user, 'pos.discount')
    can_override_price = has_app_permission(user, 'pos.price_override')

    with transaction.atomic():
        customer = None
        if data.get('customerId'):
            customer = Customer.objects.select_for_update().filter(id=data['customerId'], organization=org).first()
            if not customer:
                raise SaleDomainError('TENANT_ERROR', 'Client introuvable dans cette société.', status.HTTP_403_FORBIDDEN)

        prepared_lines = []
        locked_branch_stock: dict[str, list[StockBalance]] = {}

        for line in items_payload:
            product = Product.objects.prefetch_related('variants').filter(id=line.get('productId'), organization=org).first()
            if not product:
                raise SaleDomainError('PRODUCT_NOT_FOUND', 'Produit introuvable dans cette société.', status.HTTP_404_NOT_FOUND)
            if not product.is_active:
                raise SaleDomainError('PRODUCT_INACTIVE', f'Produit archivé : {product.name} ne peut plus être vendu.', status.HTTP_409_CONFLICT)

            qty = line.get('quantity')
            if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0:
                raise SaleDomainError('INVALID_QTY', 'La quantité doit être un entier positif.', status.HTTP_400_BAD_REQUEST)

            branch_rows = list(
                StockBalance.objects.select_for_update()
                .select_related('warehouse')
                .filter(organization=org, branch=branch, product=product)
                .order_by('id')
            )
            available = sum(r.quantity_available for r in branch_rows)
            if available < qty:
                raise SaleDomainError('INSUFFICIENT_STOCK', f'Stock insuffisant pour {product.name} ({available} disponible).', status.HTTP_409_CONFLICT)

            locked_branch_stock[product.id] = branch_rows

            base_unit_price = to_decimal(product.base_price)
            display_name = product.name
            line_sku = product.sku
            variant_id = line.get('variantId')
            if variant_id:
                variant = product.variants.filter(id=variant_id).first()
                if not variant:
                    raise SaleDomainError('VARIANT_NOT_FOUND', 'Variante produit invalide.', status.HTTP_400_BAD_REQUEST)
                base_unit_price += to_decimal(variant.price_delta)
                display_name = f'{product.name} ({variant.label})'
                line_sku = variant.sku

            authoritative_unit, _ = convert_currency(base_unit_price, product.currency, tx_currency, rates)
            if line.get('overrideUnitPrice') is not None and can_override_price:
                ov = to_decimal(line['overrideUnitPrice'])
                if ov < 0:
                    raise SaleDomainError('INVALID_PRICE', 'Le prix unitaire modifié est invalide.', status.HTTP_400_BAD_REQUEST)
                authoritative_unit = q2(ov)

            eff_disc = Decimal('0.00')
            if can_discount and line.get('discountPercent') is not None:
                disc = to_decimal(line['discountPercent'])
                if disc < 0 or disc > 50:
                    raise SaleDomainError('INVALID_DISCOUNT', 'La remise ligne doit être comprise entre 0% et 50%.', status.HTTP_400_BAD_REQUEST)
                eff_disc = q2(disc)

            prepared_lines.append({
                'product': product,
                'variant_id': variant_id,
                'sku': line_sku,
                'name': display_name,
                'quantity': qty,
                'unit_price': authoritative_unit,
                'discount_percent': eff_disc,
                'tax_rate': to_decimal(product.tax_rate),
            })

        promo_obj = None
        promo_code = str(data.get('promoCode') or '').strip().upper()
        if can_discount and promo_code:
            promo_obj = Promotion.objects.filter(organization=org, code__iexact=promo_code).first()
            if not promo_obj:
                raise SaleDomainError('INVALID_PROMO', f'Code promotionnel inconnu : {promo_code}', status.HTTP_400_BAD_REQUEST)

        cart_calc = calculate_cart_totals(
            lines=prepared_lines,
            tx_currency=tx_currency,
            rates=rates,
            promotion=promo_obj,
        )

        if promo_obj and cart_calc['promo_evaluation'] and not cart_calc['promo_evaluation']['applied']:
            reason = cart_calc['promo_evaluation']['reason']
            msg = (
                f'Le code promotionnel {promo_obj.code} est expiré ou inactif.'
                if reason == 'EXPIRED'
                else f"Montant minimum requis pour {promo_obj.code} : {cart_calc['promo_evaluation']['min_required']} {tx_currency}."
            )
            raise SaleDomainError('PROMO_NOT_ELIGIBLE', msg, status.HTTP_400_BAD_REQUEST)

        subtotal = cart_calc['subtotal']
        total_discount = cart_calc['total_discount']
        total_tax = cart_calc['total_tax']
        grand_total = cart_calc['grand_total']

        paid_in_tx = Decimal('0.00')
        pending_credit_delta = Decimal('0.00')
        payment_rows = []

        for p in payments_payload:
            amt = to_decimal(p.get('amount', '0'))
            if amt < 0:
                raise SaleDomainError('INVALID_PAYMENT', 'Montant de paiement invalide.', status.HTTP_400_BAD_REQUEST)
            if amt == 0:
                continue

            p_currency = p.get('currency') or tx_currency
            method = p.get('method', 'CASH')

            if method == 'CUSTOMER_CREDIT':
                if not customer:
                    raise SaleDomainError('CUSTOMER_REQUIRED', 'Veuillez sélectionner un client pour une vente à crédit.', status.HTTP_400_BAD_REQUEST)
                credit_in_cust, _ = convert_currency(amt, p_currency, customer.currency, rates)
                pending_credit_delta += credit_in_cust
                if to_decimal(customer.current_balance) + pending_credit_delta > to_decimal(customer.credit_limit):
                    raise SaleDomainError('CREDIT_LIMIT_EXCEEDED', f'Plafond de crédit dépassé pour {customer.name}.', status.HTTP_409_CONFLICT)

            conv_tx, _ = convert_currency(amt, p_currency, tx_currency, rates)
            conv_base, rate_to_base = convert_currency(amt, p_currency, org.base_currency, rates)
            paid_in_tx += conv_tx

            payment_rows.append({
                'method': method,
                'currency': p_currency,
                'amount': q2(amt),
                'rate_to_base': rate_to_base,
                'base_amount': conv_base,
                'reference': p.get('reference'),
            })

        if paid_in_tx < grand_total:
            raise SaleDomainError('UNDERPAID', 'Le montant encaissé est inférieur au total TTC de la vente.', status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        change_due = q2(paid_in_tx - grand_total)
        base_grand_total, _ = convert_currency(grand_total, tx_currency, org.base_currency, rates)
        seq = Sale.objects.filter(organization=org).count() + 420
        prefix = branch.code.split('-')[0]
        receipt_number = str(data.get('receiptNumber') or '').strip() or f'FAC-{prefix}-{now.year}-{seq:04d}'
        while Sale.objects.filter(organization=org, receipt_number=receipt_number).exists():
            seq += 1
            receipt_number = f'FAC-{prefix}-{now.year}-{seq:04d}'

        if customer and pending_credit_delta > 0:
            customer.current_balance = q2(to_decimal(customer.current_balance) + pending_credit_delta)
            customer.last_purchase_at = now
            customer.save(update_fields=['current_balance', 'last_purchase_at'])

        sale = Sale.objects.create(
            id=str(data.get('id') or '').strip() or gen_id('sale'),
            idempotency_key=idempotency_key,
            receipt_number=receipt_number,
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            register_id=register.id,
            register_name=register.name,
            cashier_id=user.id,
            cashier_name=user.full_name,
            customer_id=customer.id if customer else None,
            customer_name=customer.name if customer else 'Client de passage',
            currency=tx_currency,
            base_currency=org.base_currency,
            exchange_rate=tx_to_base_rate,
            subtotal=subtotal,
            total_discount=total_discount,
            total_tax=total_tax,
            grand_total=grand_total,
            base_grand_total=base_grand_total,
            paid_amount=q2(paid_in_tx),
            change_due=change_due,
            status='COMPLETED',
            sync_status='SYNCHRONIZED',
        )

        for idx, l in enumerate(prepared_lines):
            calc = cart_calc['line_results'][idx]
            SaleItem.objects.create(
                id=gen_id('si'),
                sale=sale,
                product_id=l['product'].id,
                variant_id=l['variant_id'],
                sku=l['sku'],
                name=l['name'],
                quantity=l['quantity'],
                unit_price=l['unit_price'],
                discount_percent=calc['effective_discount_pct'],
                discount_amount=calc['discount'],
                tax_rate=l['tax_rate'],
                tax_amount=calc['tax'],
                line_total=calc['total'],
            )

            remaining = l['quantity']
            for stock_row in locked_branch_stock[l['product'].id]:
                if remaining <= 0:
                    break
                deduct = min(stock_row.quantity_available, remaining)
                if deduct <= 0:
                    continue
                stock_row.quantity_on_hand = F('quantity_on_hand') - deduct
                stock_row.quantity_available = F('quantity_available') - deduct
                stock_row.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                stock_row.refresh_from_db()
                remaining -= deduct

                StockMovement.objects.create(
                    id=gen_id('sm'),
                    organization=org,
                    branch_id=branch.id,
                    warehouse_id=stock_row.warehouse_id,
                    warehouse_name=stock_row.warehouse.name,
                    product_id=l['product'].id,
                    product_name=l['product'].name,
                    sku=l['sku'],
                    movement_type='SALE_OUT',
                    quantity_delta=-deduct,
                    balance_after=stock_row.quantity_on_hand,
                    unit_cost=l['product'].cost_price,
                    currency=l['product'].currency,
                    reference_type='SALE',
                    reference_code=receipt_number,
                    performed_by=user.full_name,
                )

        open_session = (
            CashSession.objects.select_for_update()
            .filter(organization=org, register_id=register.id, status='OPEN')
            .first()
        )
        remaining_change = change_due
        for p in payment_rows:
            PaymentEntry.objects.create(
                id=gen_id('pay'),
                sale=sale,
                method=p['method'],
                currency=p['currency'],
                amount=p['amount'],
                exchange_rate_to_base=p['rate_to_base'],
                base_amount=p['base_amount'],
                reference=p['reference'],
                paid_at=now,
            )
            if open_session and p['method'] in ('CASH', 'MONCASH', 'NATCASH'):
                net_drawer_amt = p['amount']
                if p['method'] == 'CASH' and p['currency'] == tx_currency and remaining_change > 0:
                    given = min(remaining_change, net_drawer_amt)
                    net_drawer_amt = q2(net_drawer_amt - given)
                    remaining_change = q2(remaining_change - given)
                if net_drawer_amt > 0:
                    balances = dict(open_session.expected_balances or {})
                    balances[p['currency']] = fmt2(to_decimal(balances.get(p['currency'], '0.00')) + net_drawer_amt)
                    open_session.expected_balances = balances
                    open_session.save(update_fields=['expected_balances'])

                    CashMovement.objects.create(
                        id=gen_id('cm'),
                        organization=org,
                        branch_id=branch.id,
                        session=open_session,
                        register_name=open_session.register_name,
                        type='SALE_IN',
                        currency=p['currency'],
                        amount=net_drawer_amt,
                        reason=f"Vente {receipt_number} ({p['method']})",
                        performed_by=user.full_name,
                    )

        credit_base = min(base_grand_total, sum((p['base_amount'] for p in payment_rows if p['method'] == 'CUSTOMER_CREDIT'), Decimal('0.00')))
        bank_base = min(q2(base_grand_total - credit_base), sum((p['base_amount'] for p in payment_rows if p['method'] in ('CARD', 'BANK_TRANSFER')), Decimal('0.00')))
        cash_base = q2(base_grand_total - credit_base - bank_base)

        net_base = q2(base_grand_total - convert_currency(total_tax, tx_currency, org.base_currency, rates)[0])
        tax_base = q2(base_grand_total - net_base)

        entry_lines: list[tuple[str, str, Decimal, Decimal]] = []
        if cash_base > 0:
            entry_lines.append(('101100', f'Caisse & Mobile Money ({org.base_currency})', cash_base, Decimal('0.00')))
        if bank_base > 0:
            entry_lines.append(('111100', f'Banque & TPE ({org.base_currency})', bank_base, Decimal('0.00')))
        if credit_base > 0:
            entry_lines.append(('4110', 'Clients & Créances', credit_base, Decimal('0.00')))
        entry_lines.append(('401000', 'Ventes de Marchandises (Net)', Decimal('0.00'), net_base))
        if tax_base > 0:
            entry_lines.append(('241000', 'TCA Collectée', Decimal('0.00'), tax_base))

        try:
            post_balanced_entry(
                org=org,
                journal_code='J-VTE',
                reference=receipt_number,
                description=f'Constatation vente & TCA — {sale.customer_name}',
                lines=entry_lines,
                posted_by='Système Automatique (Django)',
                currency=org.base_currency,
                entry_prefix='ECR-VTE',
                posted_at=now,
            )
        except PeriodClosedError as exc:
            raise SaleDomainError('PERIOD_CLOSED', str(exc), status.HTTP_409_CONFLICT) from exc

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{sale.id[:12]}',
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            device_id=register.device_id or 'POS-WEB',
            user_id=user.id,
            user_name=user.full_name,
            action='SALE_SYNCED_FROM_OFFLINE' if from_offline_sync else 'SALE_COMPLETED',
            entity='Sale',
            entity_id=receipt_number,
            new_state=f'{grand_total} {tx_currency}',
        )

    sale.refresh_from_db()
    return sale, True


@api_view(['GET', 'POST'])
@permission_classes([require_permission('sales.view')])
def sales_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = Sale.objects.filter(organization=org).prefetch_related('items', 'payments')
        return Response(SaleSerializer(qs, many=True).data)

    if not has_app_permission(request.user, 'pos.operate'):
        return _error('FORBIDDEN', 'Permission pos.operate requise.', status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    idempotency_key = (request.headers.get('Idempotency-Key') or data.get('idempotencyKey') or '').strip()
    if not idempotency_key:
        return _error('IDEMPOTENCY_REQUIRED', 'Clé d’idempotence requise.', status.HTTP_400_BAD_REQUEST)

    try:
        sale, created = create_sale_atomic(org, request.user, data, idempotency_key)
    except SaleDomainError as exc:
        return _error(exc.code, exc.detail, exc.http_status)
    except AccountingDomainError as exc:
        return _error(exc.code, exc.detail, exc.http_status)

    return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


def create_refund_atomic(org, user, data: dict, refund_id: str | None = None) -> RefundRecord:
    closed = ensure_period_open(org, timezone.now().date().isoformat())
    if closed:
        raise SaleDomainError('PERIOD_CLOSED', f'Période {closed.code} clôturée.', status.HTTP_409_CONFLICT)

    reason = str(data.get('reason', '')).strip()
    if len(reason) < 3:
        raise SaleDomainError('REASON_REQUIRED', 'Veuillez saisir un motif d’au moins 3 caractères.', status.HTTP_400_BAD_REQUEST)

    amt = to_decimal(data.get('amount') if data.get('amount') is not None else data.get('refundAmount', '0'))
    if amt <= 0:
        raise SaleDomainError('INVALID_AMOUNT', 'Le montant du remboursement doit être strictement positif.', status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        if refund_id:
            existing_ref = RefundRecord.objects.filter(id=refund_id, organization=org).first()
            if existing_ref:
                return existing_ref

        sale = (
            Sale.objects.select_for_update()
            .prefetch_related('payments')
            .filter(id=data.get('saleId'), organization=org)
            .first()
        )
        if not sale:
            raise SaleDomainError('NOT_FOUND', 'Vente introuvable dans cette société.', status.HTTP_404_NOT_FOUND)
        if sale.status == 'VOIDED':
            raise SaleDomainError('SALE_VOIDED', 'Impossible de rembourser une facture annulée.', status.HTTP_409_CONFLICT)

        already = sum((to_decimal(r.refund_amount) for r in RefundRecord.objects.filter(sale=sale)), Decimal('0.00'))
        remaining = q2(to_decimal(sale.grand_total) - already)
        norm_amt = q2(amt)

        if norm_amt > remaining:
            raise SaleDomainError(
                'OVER_REFUND',
                f'Remboursement refusé : le montant demandé dépasse le solde remboursable ({remaining} {sale.currency}).',
                status.HTTP_400_BAD_REQUEST,
            )

        now = timezone.now()
        seq = RefundRecord.objects.filter(organization=org).count() + 20
        br_code = sale.branch_id[3:6].upper() or 'GEN'
        ref_num = f'AVO-{br_code}-{now.year}-{seq:04d}'
        while RefundRecord.objects.filter(organization=org, refund_number=ref_num).exists():
            seq += 1
            ref_num = f'AVO-{br_code}-{now.year}-{seq:04d}'

        refund = RefundRecord.objects.create(
            id=refund_id or gen_id('ref'),
            refund_number=ref_num,
            sale=sale,
            receipt_number=sale.receipt_number,
            organization=org,
            branch_id=sale.branch_id,
            customer_name=sale.customer_name,
            currency=sale.currency,
            refund_amount=norm_amt,
            reason=reason,
            processed_by=user.full_name,
            sync_status='SYNCHRONIZED',
        )

        sale.status = 'REFUNDED' if norm_amt == remaining else 'PARTIAL_REFUND'
        sale.save(update_fields=['status'])

        rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
        sale_grand = to_decimal(sale.grand_total)
        ratio = (norm_amt / sale_grand) if sale_grand > 0 else Decimal('1')

        base_refund, _ = convert_currency(norm_amt, sale.currency, org.base_currency, rates)
        sale_base_total = to_decimal(sale.base_grand_total)
        base_refund = min(base_refund, sale_base_total) if norm_amt < remaining else q2(base_refund)
        tax_ratio = (to_decimal(sale.total_tax) / sale_grand) if sale_grand > 0 else Decimal('0')
        tax_base_ref = q2(base_refund * tax_ratio)
        net_base_ref = q2(base_refund - tax_base_ref)

        payments_list = list(sale.payments.all())
        orig_credit_base = min(sale_base_total, sum((to_decimal(p.base_amount) for p in payments_list if p.method == 'CUSTOMER_CREDIT'), Decimal('0.00')))
        orig_bank_base = min(q2(sale_base_total - orig_credit_base), sum((to_decimal(p.base_amount) for p in payments_list if p.method in ('CARD', 'BANK_TRANSFER')), Decimal('0.00')))
        credit_refund_base = min(base_refund, q2(orig_credit_base * ratio))
        bank_refund_base = min(q2(base_refund - credit_refund_base), q2(orig_bank_base * ratio))
        cash_refund_base = q2(base_refund - credit_refund_base - bank_refund_base)

        if sale.customer_id and credit_refund_base > 0:
            cust = Customer.objects.select_for_update().filter(id=sale.customer_id, organization=org).first()
            if cust:
                cred_in_cust, _ = convert_currency(credit_refund_base, org.base_currency, cust.currency, rates)
                cust.current_balance = max(Decimal('0.00'), q2(to_decimal(cust.current_balance) - cred_in_cust))
                cust.save(update_fields=['current_balance'])

        cash_refund_tx, _ = convert_currency(cash_refund_base, org.base_currency, sale.currency, rates)
        if cash_refund_tx > 0:
            open_session = (
                CashSession.objects.select_for_update()
                .filter(organization=org, register_id=sale.register_id, status='OPEN')
                .first()
            )
            if open_session:
                balances = dict(open_session.expected_balances or {})
                curr_val = to_decimal(balances.get(sale.currency, '0.00'))
                balances[sale.currency] = fmt2(max(Decimal('0.00'), curr_val - cash_refund_tx))
                open_session.expected_balances = balances
                open_session.save(update_fields=['expected_balances'])
                CashMovement.objects.create(
                    id=gen_id('cm'),
                    organization=org,
                    branch_id=sale.branch_id,
                    session=open_session,
                    register_name=open_session.register_name,
                    type='REFUND_OUT',
                    currency=sale.currency,
                    amount=cash_refund_tx,
                    reason=f'Avoir {refund.refund_number} ({sale.receipt_number}) : {reason}',
                    performed_by=user.full_name,
                )

        rev_lines: list[tuple[str, str, Decimal, Decimal]] = [
            ('401000', 'Ventes de Marchandises (Avoir)', net_base_ref, Decimal('0.00')),
        ]
        if tax_base_ref > 0:
            rev_lines.append(('241000', 'TCA Collectée (Avoir)', tax_base_ref, Decimal('0.00')))
        if cash_refund_base > 0:
            rev_lines.append(('101100', f'Caisse / Remboursements ({org.base_currency})', Decimal('0.00'), cash_refund_base))
        if bank_refund_base > 0:
            rev_lines.append(('111100', f'Banque / TPE ({org.base_currency})', Decimal('0.00'), bank_refund_base))
        if credit_refund_base > 0:
            rev_lines.append(('4110', 'Clients & Créances (Avoir)', Decimal('0.00'), credit_refund_base))

        try:
            post_balanced_entry(
                org=org,
                journal_code='J-VTE',
                reference=refund.refund_number,
                description=f'Avoir client {sale.receipt_number} — {reason}',
                lines=rev_lines,
                posted_by=user.full_name,
                currency=org.base_currency,
                entry_prefix='ECR-AVO',
                posted_at=now,
            )
        except PeriodClosedError as exc:
            raise SaleDomainError('PERIOD_CLOSED', str(exc), status.HTTP_409_CONFLICT) from exc

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-ref-{refund.id[:8]}',
            organization=org,
            branch_id=sale.branch_id,
            device_id='POS-ADMIN',
            user_id=user.id,
            user_name=user.full_name,
            action='REFUND_PROCESSED',
            entity='Refund',
            entity_id=refund.refund_number,
            new_state=f'{refund.refund_amount} {refund.currency}',
            reason=reason,
        )

    return refund


@api_view(['GET', 'POST'])
@permission_classes([require_permission('sales.view')])
def refunds_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(RefundRecordSerializer(RefundRecord.objects.filter(organization=org), many=True).data)

    if not has_app_permission(request.user, 'sales.refund'):
        return _error('FORBIDDEN', 'Permission sales.refund requise.', status.HTTP_403_FORBIDDEN)

    org = get_scoped_organization(request, request.data.get('organizationId'))
    try:
        refund = create_refund_atomic(org, request.user, request.data)
    except SaleDomainError as exc:
        return _error(exc.code, exc.detail, exc.http_status)
    except AccountingDomainError as exc:
        return _error(exc.code, exc.detail, exc.http_status)

    return Response(RefundRecordSerializer(refund).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('sales.refund')])
def void_sale(request, pk: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    reason = str(request.data.get('reason', '')).strip()
    if len(reason) < 3:
        return _error('REASON_REQUIRED', 'Un motif d’annulation d’au moins 3 caractères est obligatoire.', status.HTTP_400_BAD_REQUEST)

    closed = ensure_period_open(org, timezone.now().date().isoformat())
    if closed:
        return _error('PERIOD_CLOSED', f'Période {closed.code} clôturée.', status.HTTP_409_CONFLICT)

    with transaction.atomic():
        sale = (
            Sale.objects.select_for_update()
            .prefetch_related('items', 'payments')
            .filter(id=pk, organization=org)
            .first()
        )
        if not sale:
            return _error('NOT_FOUND', 'Facture introuvable dans cette société.', status.HTTP_404_NOT_FOUND)
        if sale.status == 'VOIDED':
            return _error('ALREADY_VOIDED', 'Cette facture est déjà annulée.', status.HTTP_409_CONFLICT)
        if sale.status in ('REFUNDED', 'PARTIAL_REFUND') or RefundRecord.objects.filter(sale=sale).exists():
            return _error(
                'HAS_REFUNDS',
                'Impossible d’annuler une vente ayant déjà fait l’objet d’un avoir ou remboursement.',
                status.HTTP_409_CONFLICT,
            )

        now = timezone.now()
        sale.status = 'VOIDED'
        sale.save(update_fields=['status'])

        for item in sale.items.all():
            bal = (
                StockBalance.objects.select_for_update()
                .select_related('warehouse')
                .filter(organization=org, branch_id=sale.branch_id, product_id=item.product_id)
                .order_by('id')
                .first()
            )
            prod = Product.objects.filter(id=item.product_id, organization=org).first()
            if bal:
                bal.quantity_on_hand = F('quantity_on_hand') + item.quantity
                bal.quantity_available = F('quantity_available') + item.quantity
                bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                bal.refresh_from_db()
                StockMovement.objects.create(
                    id=gen_id('sm'),
                    organization=org,
                    branch_id=sale.branch_id,
                    warehouse_id=bal.warehouse_id,
                    warehouse_name=bal.warehouse.name,
                    product_id=item.product_id,
                    product_name=prod.name if prod else item.name,
                    sku=item.sku,
                    movement_type='ADJUSTMENT_IN',
                    quantity_delta=item.quantity,
                    balance_after=bal.quantity_on_hand,
                    unit_cost=prod.cost_price if prod else item.unit_price,
                    currency=prod.currency if prod else sale.base_currency,
                    reference_type='SALE',
                    reference_code=sale.receipt_number,
                    reason=f'Annulation facture : {reason}',
                    performed_by=request.user.full_name,
                )

        rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
        payments_list = list(sale.payments.all())
        if sale.customer_id:
            cust = Customer.objects.select_for_update().filter(id=sale.customer_id, organization=org).first()
            if cust:
                credit_paid = Decimal('0.00')
                for p in payments_list:
                    if p.method == 'CUSTOMER_CREDIT':
                        c_amt, _ = convert_currency(p.amount, p.currency, cust.currency, rates)
                        credit_paid += c_amt
                if credit_paid > 0:
                    cust.current_balance = max(Decimal('0.00'), q2(to_decimal(cust.current_balance) - credit_paid))
                    cust.save(update_fields=['current_balance'])

        open_session = (
            CashSession.objects.select_for_update()
            .filter(organization=org, register_id=sale.register_id, status='OPEN')
            .first()
        )
        if open_session:
            rem_change = to_decimal(sale.change_due)
            for p in payments_list:
                if p.method in ('CASH', 'MONCASH', 'NATCASH'):
                    net_drawer = to_decimal(p.amount)
                    if p.method == 'CASH' and p.currency == sale.currency and rem_change > 0:
                        given = min(rem_change, net_drawer)
                        net_drawer = q2(net_drawer - given)
                        rem_change = q2(rem_change - given)
                    if net_drawer > 0:
                        balances = dict(open_session.expected_balances or {})
                        curr_val = to_decimal(balances.get(p.currency, '0.00'))
                        balances[p.currency] = fmt2(max(Decimal('0.00'), curr_val - net_drawer))
                        open_session.expected_balances = balances
                        open_session.save(update_fields=['expected_balances'])
                        CashMovement.objects.create(
                            id=gen_id('cm'),
                            organization=org,
                            branch_id=sale.branch_id,
                            session=open_session,
                            register_name=open_session.register_name,
                            type='REFUND_OUT',
                            currency=p.currency,
                            amount=net_drawer,
                            reason=f"Annulation {sale.receipt_number} ({p.method}) : {reason}",
                            performed_by=request.user.full_name,
                        )

        orig_entry = AccountingEntry.objects.select_for_update().filter(
            organization=org,
            journal_code='J-VTE',
            reference=sale.receipt_number,
            status='POSTED',
        ).first()
        if orig_entry:
            orig_entry.status = 'REVERSED'
            orig_entry.save(update_fields=['status'])

        base_total = to_decimal(sale.base_grand_total)
        tax_in_base, _ = convert_currency(sale.total_tax, sale.currency, sale.base_currency, rates)
        net_in_base = max(Decimal('0.00'), q2(base_total - tax_in_base))
        eff_tax = q2(base_total - net_in_base)

        credit_base = min(base_total, sum((to_decimal(p.base_amount) for p in payments_list if p.method == 'CUSTOMER_CREDIT'), Decimal('0.00')))
        bank_base = min(q2(base_total - credit_base), sum((to_decimal(p.base_amount) for p in payments_list if p.method in ('CARD', 'BANK_TRANSFER')), Decimal('0.00')))
        cash_base = q2(base_total - credit_base - bank_base)

        rev_lines: list[tuple[str, str, Decimal, Decimal]] = [
            ('401000', 'Ventes de Marchandises (Annulation)', net_in_base, Decimal('0.00')),
        ]
        if eff_tax > 0:
            rev_lines.append(('241000', 'TCA Collectée (Annulation)', eff_tax, Decimal('0.00')))
        if cash_base > 0:
            rev_lines.append(('101100', f'Caisse / Annulation ({sale.base_currency})', Decimal('0.00'), cash_base))
        if bank_base > 0:
            rev_lines.append(('111100', f'Banque / Annulation ({sale.base_currency})', Decimal('0.00'), bank_base))
        if credit_base > 0:
            rev_lines.append(('4110', 'Clients & Créances (Annulation)', Decimal('0.00'), credit_base))

        try:
            post_balanced_entry(
                org=org,
                journal_code='J-VTE',
                reference=f'ANN-{sale.receipt_number}',
                description=f'Contre-passation annulation facture {sale.receipt_number} — {reason}',
                lines=rev_lines,
                posted_by=request.user.full_name,
                currency=sale.base_currency,
                entry_prefix='ECR-ANN',
                posted_at=now,
            )
        except PeriodClosedError as exc:
            return _error('PERIOD_CLOSED', str(exc), status.HTTP_409_CONFLICT)

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-void-{sale.id[:8]}',
            organization=org,
            branch_id=sale.branch_id,
            branch_name=sale.branch_name,
            device_id='POS-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='SALE_VOIDED',
            entity='Sale',
            entity_id=sale.receipt_number,
            previous_state='COMPLETED',
            new_state='VOIDED',
            reason=reason,
        )

    sale.refresh_from_db()
    return Response(SaleSerializer(sale).data)



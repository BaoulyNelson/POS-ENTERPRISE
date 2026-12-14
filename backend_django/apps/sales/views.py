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
    AccountingEntryLine,
    CashMovement,
    CashSession,
    ExchangeRate,
)
from apps.inventory.models import StockBalance, StockMovement
from apps.sales.models import Customer, PaymentEntry, RefundRecord, Sale, SaleItem
from apps.sales.serializers import (
    CustomerSerializer,
    RefundRecordSerializer,
    SaleSerializer,
)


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
    cust = Customer.objects.create(
        id=gen_id('cust'),
        organization=org,
        code=str(request.data.get('code', f"CLI-{timezone.now().strftime('%H%M%S')}")).strip().upper(),
        name=str(request.data.get('name', '')).strip(),
        type=request.data.get('type', 'RETAIL'),
        phone=str(request.data.get('phone', '')).strip(),
        email=str(request.data.get('email', '')).strip(),
        address=str(request.data.get('address', '')).strip(),
        credit_limit=fmt2(request.data.get('creditLimit', '0')),
        currency=request.data.get('currency', org.base_currency),
    )
    return Response(CustomerSerializer(cust).data, status=status.HTTP_201_CREATED)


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

    existing = Sale.objects.filter(organization=org, idempotency_key=idempotency_key).prefetch_related('items', 'payments').first()
    if existing:
        return Response(SaleSerializer(existing).data, status=status.HTTP_200_OK)

    branch = Branch.objects.filter(id=data.get('branchId'), organization=org).first()
    register = CashRegister.objects.filter(id=data.get('registerId'), organization=org, branch_id=data.get('branchId')).first()
    if not branch or not register:
        return _error('TENANT_ERROR', 'Société, succursale ou caisse invalide.', status.HTTP_403_FORBIDDEN)

    items_payload = data.get('items') or []
    payments_payload = data.get('payments') or []
    if not items_payload:
        return _error('EMPTY_CART', 'Le panier ne contient aucun article.', status.HTTP_400_BAD_REQUEST)

    tx_currency = data.get('currency') or org.base_currency
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    tx_to_base_rate = find_active_rate(rates, tx_currency, org.base_currency)

    can_discount = has_app_permission(request.user, 'pos.discount')
    can_override_price = has_app_permission(request.user, 'pos.price_override')

    with transaction.atomic():
        customer = None
        if data.get('customerId'):
            customer = Customer.objects.select_for_update().filter(id=data['customerId'], organization=org).first()
            if not customer:
                return _error('TENANT_ERROR', 'Client introuvable dans cette société.', status.HTTP_403_FORBIDDEN)

        prepared_lines = []
        locked_branch_stock: dict[str, list[StockBalance]] = {}

        for line in items_payload:
            product = Product.objects.prefetch_related('variants').filter(id=line.get('productId'), organization=org).first()
            if not product:
                return _error('PRODUCT_NOT_FOUND', 'Produit introuvable dans cette société.', status.HTTP_404_NOT_FOUND)

            qty = line.get('quantity')
            if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0:
                return _error('INVALID_QTY', 'La quantité doit être un entier positif.', status.HTTP_400_BAD_REQUEST)

            branch_rows = list(
                StockBalance.objects.select_for_update()
                .select_related('warehouse')
                .filter(organization=org, branch=branch, product=product)
                .order_by('id')
            )
            available = sum(r.quantity_available for r in branch_rows)
            if available < qty:
                return _error('INSUFFICIENT_STOCK', f'Stock insuffisant pour {product.name} ({available} disponible).', status.HTTP_409_CONFLICT)

            locked_branch_stock[product.id] = branch_rows

            base_unit_price = to_decimal(product.base_price)
            display_name = product.name
            line_sku = product.sku
            variant_id = line.get('variantId')
            if variant_id:
                variant = product.variants.filter(id=variant_id).first()
                if not variant:
                    return _error('VARIANT_NOT_FOUND', 'Variante produit invalide.', status.HTTP_400_BAD_REQUEST)
                base_unit_price += to_decimal(variant.price_delta)
                display_name = f'{product.name} ({variant.label})'
                line_sku = variant.sku

            authoritative_unit, _ = convert_currency(base_unit_price, product.currency, tx_currency, rates)
            if line.get('overrideUnitPrice') is not None and can_override_price:
                ov = to_decimal(line['overrideUnitPrice'])
                if ov < 0:
                    return _error('INVALID_PRICE', 'Le prix unitaire modifié est invalide.', status.HTTP_400_BAD_REQUEST)
                authoritative_unit = q2(ov)

            eff_disc = Decimal('0.00')
            if can_discount and line.get('discountPercent') is not None:
                disc = to_decimal(line['discountPercent'])
                if disc < 0 or disc > 50:
                    return _error('INVALID_DISCOUNT', 'La remise ligne doit être comprise entre 0% et 50%.', status.HTTP_400_BAD_REQUEST)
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
                return _error('INVALID_PROMO', f'Code promotionnel inconnu : {promo_code}', status.HTTP_400_BAD_REQUEST)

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
            return _error('PROMO_NOT_ELIGIBLE', msg, status.HTTP_400_BAD_REQUEST)

        subtotal = cart_calc['subtotal']
        total_discount = cart_calc['total_discount']
        total_tax = cart_calc['total_tax']
        grand_total = cart_calc['grand_total']

        # Validate split payments before committing stock/credit
        paid_in_tx = Decimal('0.00')
        pending_credit_delta = Decimal('0.00')
        payment_rows = []

        for p in payments_payload:
            amt = to_decimal(p.get('amount', '0'))
            if amt < 0:
                return _error('INVALID_PAYMENT', 'Montant de paiement invalide.', status.HTTP_400_BAD_REQUEST)
            if amt == 0:
                continue

            p_currency = p.get('currency') or tx_currency
            method = p.get('method', 'CASH')

            if method == 'CUSTOMER_CREDIT':
                if not customer:
                    return _error('CUSTOMER_REQUIRED', 'Veuillez sélectionner un client pour une vente à crédit.', status.HTTP_400_BAD_REQUEST)
                credit_in_cust, _ = convert_currency(amt, p_currency, customer.currency, rates)
                pending_credit_delta += credit_in_cust
                if to_decimal(customer.current_balance) + pending_credit_delta > to_decimal(customer.credit_limit):
                    return _error('CREDIT_LIMIT_EXCEEDED', f'Plafond de crédit dépassé pour {customer.name}.', status.HTTP_409_CONFLICT)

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
            return _error('UNDERPAID', 'Le montant encaissé est inférieur au total TTC de la vente.', status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        change_due = q2(paid_in_tx - grand_total)
        base_grand_total, _ = convert_currency(grand_total, tx_currency, org.base_currency, rates)
        seq = Sale.objects.filter(organization=org).count() + 420
        receipt_number = f"FAC-{branch.code.split('-')[0]}-{now.year}-{seq:04d}"

        if customer and pending_credit_delta > 0:
            customer.current_balance = q2(to_decimal(customer.current_balance) + pending_credit_delta)
            customer.last_purchase_at = now
            customer.save(update_fields=['current_balance', 'last_purchase_at'])

        sale = Sale.objects.create(
            id=gen_id('sale'),
            idempotency_key=idempotency_key,
            receipt_number=receipt_number,
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            register_id=register.id,
            register_name=register.name,
            cashier_id=request.user.id,
            cashier_name=request.user.full_name,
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
                    performed_by=request.user.full_name,
                )

        open_session = (
            CashSession.objects.select_for_update()
            .filter(organization=org, register_id=register.id, status='OPEN')
            .first()
        )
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
                balances = dict(open_session.expected_balances or {})
                balances[p['currency']] = fmt2(to_decimal(balances.get(p['currency'], '0.00')) + p['amount'])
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
                    amount=p['amount'],
                    reason=f"Vente {receipt_number} ({p['method']})",
                    performed_by=request.user.full_name,
                )

        # Balanced Double-Entry Accounting Journal Posting (org baseCurrency)
        net_base = q2(base_grand_total - convert_currency(total_tax, tx_currency, org.base_currency, rates)[0])
        tax_base = q2(base_grand_total - net_base)
        entry = AccountingEntry.objects.create(
            id=gen_id('ae'),
            entry_number=f"ECR-VTE-{now.year}-{seq:04d}",
            organization=org,
            journal_code='J-VTE',
            reference=receipt_number,
            description=f'Constatation vente & TCA — {sale.customer_name}',
            currency=org.base_currency,
            total_debit=base_grand_total,
            total_credit=base_grand_total,
            status='POSTED',
            posted_at=now,
            posted_by='Système Automatique (Django)',
        )
        AccountingEntryLine.objects.create(
            entry=entry,
            account_code='101100',
            account_name=f'Encaissements / Créances ({org.base_currency})',
            debit=base_grand_total,
            credit=Decimal('0.00'),
        )
        AccountingEntryLine.objects.create(
            entry=entry,
            account_code='401000',
            account_name='Ventes de Marchandises (Net)',
            debit=Decimal('0.00'),
            credit=net_base,
        )
        if tax_base > 0:
            AccountingEntryLine.objects.create(
                entry=entry,
                account_code='241000',
                account_name='TCA Collectée',
                debit=Decimal('0.00'),
                credit=tax_base,
            )

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{sale.id[:12]}',
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            device_id=register.device_id or 'POS-WEB',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='SALE_COMPLETED',
            entity='Sale',
            entity_id=receipt_number,
            new_state=f'{grand_total} {tx_currency}',
        )

    sale.refresh_from_db()
    return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('sales.view')])
def refunds_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(RefundRecordSerializer(RefundRecord.objects.filter(organization=org), many=True).data)

    if not has_app_permission(request.user, 'sales.refund'):
        return _error('FORBIDDEN', 'Permission sales.refund requise.', status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request)
    reason = str(data.get('reason', '')).strip()
    if len(reason) < 3:
        return _error('REASON_REQUIRED', 'Veuillez saisir un motif d’au moins 3 caractères.', status.HTTP_400_BAD_REQUEST)

    amt = to_decimal(data.get('amount', '0'))
    if amt <= 0:
        return _error('INVALID_AMOUNT', 'Le montant du remboursement doit être strictement positif.', status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        sale = Sale.objects.select_for_update().filter(id=data.get('saleId'), organization=org).first()
        if not sale:
            return _error('NOT_FOUND', 'Vente introuvable dans cette société.', status.HTTP_404_NOT_FOUND)
        if sale.status == 'VOIDED':
            return _error('SALE_VOIDED', 'Impossible de rembourser une facture annulée.', status.HTTP_409_CONFLICT)

        already = sum((to_decimal(r.refund_amount) for r in RefundRecord.objects.filter(sale=sale)), Decimal('0.00'))
        remaining = q2(to_decimal(sale.grand_total) - already)
        norm_amt = q2(amt)

        if norm_amt > remaining:
            return _error(
                'OVER_REFUND',
                f'Remboursement refusé : le montant demandé dépasse le solde remboursable ({remaining} {sale.currency}).',
                status.HTTP_400_BAD_REQUEST,
            )

        seq = RefundRecord.objects.filter(organization=org).count() + 20
        refund = RefundRecord.objects.create(
            id=gen_id('ref'),
            refund_number=f'AVO-{sale.branch_id[3:6].upper()}-{timezone.now().year}-{seq:04d}',
            sale=sale,
            receipt_number=sale.receipt_number,
            organization=org,
            branch_id=sale.branch_id,
            customer_name=sale.customer_name,
            currency=sale.currency,
            refund_amount=norm_amt,
            reason=reason,
            processed_by=request.user.full_name,
            sync_status='SYNCHRONIZED',
        )

        sale.status = 'REFUNDED' if norm_amt == remaining else 'PARTIAL_REFUND'
        sale.save(update_fields=['status'])

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-ref-{refund.id[:8]}',
            organization=org,
            branch_id=sale.branch_id,
            device_id='POS-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='REFUND_PROCESSED',
            entity='Refund',
            entity_id=refund.refund_number,
            new_state=f'{refund.refund_amount} {refund.currency}',
            reason=reason,
        )

    return Response(RefundRecordSerializer(refund).data, status=status.HTTP_201_CREATED)

from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.catalog.models import Product
from apps.core.models import AuditLog, Warehouse, gen_id
from apps.core.money import convert_currency, fmt2, q2, to_decimal
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.finance.models import ExchangeRate
from apps.finance.services import PeriodClosedError, ensure_period_open, post_balanced_entry
from apps.inventory.models import (
    InventoryCount,
    PurchaseOrder,
    PurchaseReturn,
    StockBalance,
    StockMovement,
    StockTransfer,
    Supplier,
    SupplierInvoice,
    SupplierPayment,
)
from apps.inventory.serializers import (
    InventoryCountSerializer,
    PurchaseOrderSerializer,
    PurchaseReturnSerializer,
    StockBalanceSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
    SupplierInvoiceSerializer,
    SupplierPaymentSerializer,
    SupplierSerializer,
)


@api_view(['GET'])
@permission_classes([require_permission('inventory.view')])
def list_stock_balances(request):
    org = get_scoped_organization(request)
    qs = StockBalance.objects.filter(organization=org).select_related('warehouse')
    branch_id = request.query_params.get('branch')
    if branch_id:
        qs = qs.filter(branch_id=branch_id)
    return Response(StockBalanceSerializer(qs, many=True).data)


@api_view(['GET'])
@permission_classes([require_permission('inventory.view')])
def list_stock_movements(request):
    org = get_scoped_organization(request)
    qs = StockMovement.objects.filter(organization=org)[:250]
    return Response(StockMovementSerializer(qs, many=True).data)


@api_view(['POST'])
@permission_classes([require_permission('inventory.adjust')])
def adjust_stock(request):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))

    delta = data.get('delta')
    if not isinstance(delta, int) or isinstance(delta, bool) or delta == 0:
        return Response(
            {'code': 'INVALID_DELTA', 'detail': 'La variation de stock doit être un entier non nul.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    reason = str(data.get('reason', '')).strip()
    if len(reason) < 3:
        return Response(
            {'code': 'REASON_REQUIRED', 'detail': 'Veuillez indiquer un motif d’audit valide (min. 3 caractères).'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        try:
            row = (
                StockBalance.objects.select_for_update()
                .select_related('product', 'warehouse')
                .get(id=data.get('balanceId'), organization=org)
            )
        except StockBalance.DoesNotExist:
            return Response({'code': 'NOT_FOUND', 'detail': 'Ligne de stock introuvable.'}, status=status.HTTP_404_NOT_FOUND)

        if row.quantity_available + delta < 0 or row.quantity_on_hand + delta < 0:
            return Response(
                {'code': 'NEGATIVE_STOCK', 'detail': 'Ajustement refusé : le stock disponible ne peut pas devenir négatif.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        row.quantity_on_hand += delta
        row.quantity_available += delta
        row.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])

        StockMovement.objects.create(
            id=gen_id('sm'),
            organization=org,
            branch_id=row.branch_id,
            warehouse_id=row.warehouse_id,
            warehouse_name=row.warehouse.name,
            product_id=row.product_id,
            product_name=row.product.name,
            sku=row.product.sku,
            movement_type='ADJUSTMENT_IN' if delta > 0 else 'ADJUSTMENT_OUT',
            quantity_delta=delta,
            balance_after=row.quantity_on_hand,
            unit_cost=row.product.cost_price,
            currency=row.product.currency,
            reference_type='ADJUSTMENT',
            reference_code=f"ADJ-{timezone.now().strftime('%H%M%S')}",
            reason=reason,
            performed_by=request.user.full_name,
        )

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-adj-{row.id[:8]}',
            organization=org,
            branch_id=row.branch_id,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='STOCK_ADJUSTED',
            entity='StockBalance',
            entity_id=row.product.sku,
            new_state=f'{row.quantity_on_hand} u. ({delta:+d})',
            reason=reason,
        )

    return Response(StockBalanceSerializer(row).data)


def _ensure_stock_balance(org, warehouse: Warehouse, product: Product) -> StockBalance:
    bal = (
        StockBalance.objects.select_for_update()
        .filter(organization=org, warehouse=warehouse, product=product)
        .first()
    )
    if not bal:
        bal = StockBalance.objects.create(
            id=gen_id('sb'),
            organization=org,
            branch=warehouse.branch,
            warehouse=warehouse,
            product=product,
            quantity_on_hand=0,
            quantity_reserved=0,
            quantity_available=0,
        )
    return bal


@api_view(['POST'])
@permission_classes([require_permission('inventory.adjust')])
def reserve_stock(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    qty = data.get('quantity')
    reason = str(data.get('reason', '')).strip()
    if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0:
        return Response({'code': 'INVALID_QTY', 'detail': 'Quantité entière positive requise.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(reason) < 3:
        return Response({'code': 'REASON_REQUIRED', 'detail': 'Motif de réservation requis.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        row = StockBalance.objects.select_for_update().select_related('product', 'warehouse').filter(id=pk, organization=org).first()
        if not row:
            return Response({'code': 'NOT_FOUND', 'detail': 'Ligne de stock introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if row.quantity_available < qty:
            return Response({'code': 'INSUFFICIENT_AVAILABLE', 'detail': 'Stock disponible insuffisant.'}, status=status.HTTP_409_CONFLICT)

        row.quantity_reserved += qty
        row.quantity_available = row.quantity_on_hand - row.quantity_reserved
        row.save(update_fields=['quantity_reserved', 'quantity_available', 'updated_at'])

        StockMovement.objects.create(
            id=gen_id('sm'),
            organization=org,
            branch_id=row.branch_id,
            warehouse_id=row.warehouse_id,
            warehouse_name=row.warehouse.name,
            product_id=row.product_id,
            product_name=row.product.name,
            sku=row.product.sku,
            movement_type='RESERVE',
            quantity_delta=0,
            balance_after=row.quantity_on_hand,
            unit_cost=row.product.cost_price,
            currency=row.product.currency,
            reference_type='ADJUSTMENT',
            reference_code=f"RSV-{timezone.now().strftime('%H%M%S')}",
            reason=f'Réservation ({qty} u.) : {reason}',
            performed_by=request.user.full_name,
        )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-rsv-{row.id[:8]}',
            organization=org,
            branch_id=row.branch_id,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='STOCK_RESERVED',
            entity='StockBalance',
            entity_id=row.product.sku,
            new_state=f'{qty} réservé(s) à {row.warehouse.name}',
            reason=reason,
        )
    return Response(StockBalanceSerializer(row).data)


@api_view(['POST'])
@permission_classes([require_permission('inventory.adjust')])
def release_stock(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    qty = data.get('quantity')
    reason = str(data.get('reason', '')).strip()
    if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0:
        return Response({'code': 'INVALID_QTY', 'detail': 'Quantité entière positive requise.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(reason) < 3:
        return Response({'code': 'REASON_REQUIRED', 'detail': 'Motif de libération requis.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        row = StockBalance.objects.select_for_update().select_related('product', 'warehouse').filter(id=pk, organization=org).first()
        if not row:
            return Response({'code': 'NOT_FOUND', 'detail': 'Ligne de stock introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if row.quantity_reserved < qty:
            return Response({'code': 'INVALID_RELEASE', 'detail': 'Quantité réservée insuffisante.'}, status=status.HTTP_409_CONFLICT)

        row.quantity_reserved -= qty
        row.quantity_available = row.quantity_on_hand - row.quantity_reserved
        row.save(update_fields=['quantity_reserved', 'quantity_available', 'updated_at'])

        StockMovement.objects.create(
            id=gen_id('sm'),
            organization=org,
            branch_id=row.branch_id,
            warehouse_id=row.warehouse_id,
            warehouse_name=row.warehouse.name,
            product_id=row.product_id,
            product_name=row.product.name,
            sku=row.product.sku,
            movement_type='RELEASE',
            quantity_delta=0,
            balance_after=row.quantity_on_hand,
            unit_cost=row.product.cost_price,
            currency=row.product.currency,
            reference_type='ADJUSTMENT',
            reference_code=f"REL-{timezone.now().strftime('%H%M%S')}",
            reason=f'Libération ({qty} u.) : {reason}',
            performed_by=request.user.full_name,
        )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-rel-{row.id[:8]}',
            organization=org,
            branch_id=row.branch_id,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='STOCK_RELEASED',
            entity='StockBalance',
            entity_id=row.product.sku,
            new_state=f'{qty} libéré(s) à {row.warehouse.name}',
            reason=reason,
        )
    return Response(StockBalanceSerializer(row).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def suppliers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(SupplierSerializer(Supplier.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    code = str(request.data.get('code', '')).strip().upper()
    name = str(request.data.get('name', '')).strip()
    if not code or not name:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code et raison sociale requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if Supplier.objects.filter(organization=org, code__iexact=code).exists():
        return Response({'code': 'DUPLICATE_CODE', 'detail': f'Le code fournisseur "{code}" existe déjà.'}, status=status.HTTP_409_CONFLICT)
    sup = Supplier.objects.create(
        id=gen_id('sup'),
        organization=org,
        code=code,
        name=name,
        contact_person=str(request.data.get('contactPerson', '')).strip(),
        phone=str(request.data.get('phone', '')).strip(),
        email=str(request.data.get('email', '')).strip(),
        address=str(request.data.get('address', '')).strip(),
        tax_id=str(request.data.get('taxId', '')).strip() or None,
        country=str(request.data.get('country', 'Haïti')).strip(),
        currency=request.data.get('currency', org.base_currency),
        payment_terms_days=max(0, int(request.data.get('paymentTermsDays', 30))),
        notes=str(request.data.get('notes', '')).strip(),
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-sup-{sup.id[:8]}',
        organization=org,
        branch_id=request.headers.get('X-Branch-ID') or '',
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='SUPPLIER_CREATED',
        entity='Supplier',
        entity_id=sup.code,
        new_state=sup.name,
    )
    return Response(SupplierSerializer(sup).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([require_permission('purchasing.view')])
def supplier_detail(request, pk: str):
    org = get_scoped_organization(request)
    sup = Supplier.objects.filter(id=pk, organization=org).first()
    if not sup:
        return Response({'code': 'NOT_FOUND', 'detail': 'Fournisseur introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(SupplierSerializer(sup).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'DELETE':
        if to_decimal(sup.current_balance) > 0:
            return Response({'code': 'OPEN_BALANCE', 'detail': 'Solde fournisseur dû non nul.'}, status=status.HTTP_409_CONFLICT)
        sup.is_active = False
        sup.save(update_fields=['is_active'])
        return Response(SupplierSerializer(sup).data)

    data = request.data
    next_name = str(data.get('name', sup.name)).strip()
    if not next_name:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Raison sociale requise.'}, status=status.HTTP_400_BAD_REQUEST)
    if data.get('isActive') is False and to_decimal(sup.current_balance) > 0:
        return Response({'code': 'OPEN_BALANCE', 'detail': 'Solde fournisseur dû non nul.'}, status=status.HTTP_409_CONFLICT)

    sup.name = next_name
    if 'contactPerson' in data:
        sup.contact_person = str(data.get('contactPerson') or '').strip()
    if 'phone' in data:
        sup.phone = str(data.get('phone') or '').strip()
    if 'email' in data:
        sup.email = str(data.get('email') or '').strip()
    if 'address' in data:
        sup.address = str(data.get('address') or '').strip()
    if 'taxId' in data:
        sup.tax_id = str(data.get('taxId') or '').strip() or None
    if 'country' in data:
        sup.country = str(data.get('country') or '').strip()
    if 'paymentTermsDays' in data:
        sup.payment_terms_days = max(0, int(data.get('paymentTermsDays') or 0))
    if 'notes' in data:
        sup.notes = str(data.get('notes') or '').strip()
    if 'isActive' in data:
        sup.is_active = bool(data.get('isActive'))
    sup.save()
    return Response(SupplierSerializer(sup).data)


@api_view(['GET'])
@permission_classes([require_permission('purchasing.view')])
def supplier_invoices_all(request):
    org = get_scoped_organization(request)
    qs = SupplierInvoice.objects.filter(organization=org)
    sup_id = request.query_params.get('supplier')
    if sup_id:
        qs = qs.filter(supplier_id=sup_id)
    return Response(SupplierInvoiceSerializer(qs, many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def supplier_invoices(request, pk: str):
    org = get_scoped_organization(request)
    if request.method == 'GET':
        return Response(SupplierInvoiceSerializer(SupplierInvoice.objects.filter(organization=org, supplier_id=pk), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    inv_num = str(request.data.get('invoiceNumber', '')).strip().upper()
    amt = to_decimal(request.data.get('totalAmount', '0'))
    if not inv_num or amt <= 0:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Numéro facture et montant positif requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if SupplierInvoice.objects.filter(organization=org, invoice_number=inv_num).exists():
        return Response({'code': 'DUPLICATE_INVOICE', 'detail': f'Facture {inv_num} déjà enregistrée.'}, status=status.HTTP_409_CONFLICT)

    curr = request.data.get('currency') or org.base_currency
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    with transaction.atomic():
        sup = Supplier.objects.select_for_update().filter(id=pk, organization=org).first()
        if not sup:
            return Response({'code': 'NOT_FOUND', 'detail': 'Fournisseur introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        in_sup_curr, _ = convert_currency(amt, curr, sup.currency, rates)
        sup.current_balance = q2(to_decimal(sup.current_balance) + in_sup_curr)
        sup.save(update_fields=['current_balance'])

        po = PurchaseOrder.objects.filter(id=request.data.get('poId'), organization=org).first() if request.data.get('poId') else None
        inv = SupplierInvoice.objects.create(
            id=gen_id('sinv'),
            organization=org,
            supplier=sup,
            supplier_name=sup.name,
            po_id=po.id if po else None,
            po_number=po.po_number if po else None,
            invoice_number=inv_num,
            currency=curr,
            total_amount=q2(amt),
            paid_amount=Decimal('0.00'),
            status='OPEN',
            invoice_date=request.data.get('invoiceDate') or timezone.now().date().isoformat(),
            due_date=request.data.get('dueDate') or timezone.now().date().isoformat(),
            notes=str(request.data.get('notes', '')).strip(),
        )
    return Response(SupplierInvoiceSerializer(inv).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([require_permission('purchasing.view')])
def supplier_payments_all(request):
    org = get_scoped_organization(request)
    qs = SupplierPayment.objects.filter(organization=org)
    sup_id = request.query_params.get('supplier')
    if sup_id:
        qs = qs.filter(supplier_id=sup_id)
    return Response(SupplierPaymentSerializer(qs, many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def supplier_payments(request, pk: str):
    org = get_scoped_organization(request)
    if request.method == 'GET':
        return Response(SupplierPaymentSerializer(SupplierPayment.objects.filter(organization=org, supplier_id=pk), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    amt = to_decimal(request.data.get('amount', '0'))
    if amt <= 0:
        return Response({'code': 'INVALID_AMOUNT', 'detail': 'Montant positif requis.'}, status=status.HTTP_400_BAD_REQUEST)
    curr = request.data.get('currency') or org.base_currency
    method = request.data.get('method') or 'BANK_TRANSFER'
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))

    closed = ensure_period_open(org, timezone.now().date().isoformat())
    if closed:
        return Response({'code': 'PERIOD_CLOSED', 'detail': f'Période {closed.code} clôturée.'}, status=status.HTTP_409_CONFLICT)

    with transaction.atomic():
        sup = Supplier.objects.select_for_update().filter(id=pk, organization=org).first()
        if not sup:
            return Response({'code': 'NOT_FOUND', 'detail': 'Fournisseur introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        in_sup_curr, _ = convert_currency(amt, curr, sup.currency, rates)
        if in_sup_curr > to_decimal(sup.current_balance):
            return Response({'code': 'OVERPAYMENT', 'detail': 'Paiement supérieur à la dette fournisseur.'}, status=status.HTTP_400_BAD_REQUEST)

        inv = None
        if request.data.get('invoiceId'):
            inv = SupplierInvoice.objects.select_for_update().filter(id=request.data['invoiceId'], supplier=sup, organization=org).first()
            if not inv:
                return Response({'code': 'NOT_FOUND', 'detail': 'Facture fournisseur introuvable.'}, status=status.HTTP_404_NOT_FOUND)
            in_inv_curr, _ = convert_currency(amt, curr, inv.currency, rates)
            remaining = q2(to_decimal(inv.total_amount) - to_decimal(inv.paid_amount))
            if in_inv_curr > remaining:
                return Response({'code': 'OVERPAYMENT', 'detail': 'Dépasse le solde restant sur la facture.'}, status=status.HTTP_400_BAD_REQUEST)
            inv.paid_amount = q2(to_decimal(inv.paid_amount) + in_inv_curr)
            inv.status = 'PAID' if inv.paid_amount >= to_decimal(inv.total_amount) else 'PARTIAL'
            inv.save(update_fields=['paid_amount', 'status'])

        sup.current_balance = q2(to_decimal(sup.current_balance) - in_sup_curr)
        sup.save(update_fields=['current_balance'])

        seq = SupplierPayment.objects.filter(organization=org).count() + 101
        pay_num = f"PAY-FRN-{seq:04d}-{gen_id('p')[-3:].upper()}"
        pay = SupplierPayment.objects.create(
            id=gen_id('spay'),
            organization=org,
            supplier=sup,
            supplier_name=sup.name,
            invoice_id=inv.id if inv else None,
            invoice_number=inv.invoice_number if inv else None,
            payment_number=pay_num,
            amount=q2(amt),
            currency=curr,
            method=method,
            reference=str(request.data.get('reference') or '').strip() or None,
            notes=str(request.data.get('notes') or '').strip(),
            recorded_by=request.user.full_name,
        )

        base_amt, _ = convert_currency(amt, curr, org.base_currency, rates)
        cash_acc_code = '101100' if method in ('CASH', 'MONCASH', 'NATCASH') else '111100'
        try:
            post_balanced_entry(
                org=org,
                journal_code='J-ACH',
                reference=pay.payment_number,
                description=f'Règlement fournisseur — {sup.name}',
                lines=[
                    ('4010', 'Fournisseurs & Comptes à payer', base_amt, Decimal('0.00')),
                    (cash_acc_code, f'Trésorerie ({method})', Decimal('0.00'), base_amt),
                ],
                posted_by=request.user.full_name,
                currency=org.base_currency,
                entry_prefix='ECR-FRN',
            )
        except PeriodClosedError as exc:
            return Response({'code': 'PERIOD_CLOSED', 'detail': str(exc)}, status=status.HTTP_409_CONFLICT)

    return Response(SupplierPaymentSerializer(pay).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def purchase_orders_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(PurchaseOrderSerializer(PurchaseOrder.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    sup = Supplier.objects.filter(id=data.get('supplierId'), organization=org).first()
    wh = Warehouse.objects.filter(id=data.get('warehouseId'), organization=org).first()
    raw_lines = data.get('lines') or []

    resolved_lines = []
    total_amt = Decimal('0.00')
    if raw_lines:
        for rl in raw_lines:
            qty = int(rl.get('orderedQty') or 0)
            cost = to_decimal(rl.get('unitCost') or '0')
            if qty <= 0 or cost <= 0:
                return Response({'code': 'VALIDATION_ERROR', 'detail': 'Quantité et coût unitaire positifs requis.'}, status=status.HTTP_400_BAD_REQUEST)
            prod = Product.objects.filter(id=rl.get('productId'), organization=org).first()
            if not prod:
                return Response({'code': 'NOT_FOUND', 'detail': 'Produit introuvable.'}, status=status.HTTP_404_NOT_FOUND)
            total_amt += q2(cost) * qty
            resolved_lines.append({
                'productId': prod.id,
                'sku': prod.sku,
                'productName': prod.name,
                'orderedQty': qty,
                'receivedQty': 0,
                'unitCost': str(q2(cost)),
            })
        items_cnt = len(resolved_lines)
    else:
        total_amt = q2(to_decimal(data.get('totalAmount', '0')))
        items_cnt = max(1, int(data.get('itemsCount', 1)))

    po_status = 'DRAFT' if data.get('saveAsDraft') else 'PENDING_APPROVAL'
    po = PurchaseOrder.objects.create(
        id=gen_id('po'),
        po_number=f"BC-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('po')[-3:].upper()}",
        organization=org,
        branch_id=data.get('branchId') or (wh.branch_id if wh else ''),
        warehouse_id=wh.id if wh else str(data.get('warehouseId', '')),
        warehouse_name=wh.name if wh else str(data.get('warehouseName', '')),
        supplier_id=sup.id if sup else str(data.get('supplierId', '')),
        supplier_name=sup.name if sup else str(data.get('supplierName', '')),
        currency=data.get('currency', org.base_currency),
        total_amount=q2(total_amt),
        status=po_status,
        expected_date=data.get('expectedDate', timezone.now().date().isoformat()),
        items_count=items_cnt,
        received_units=0,
        notes=str(data.get('notes', '')).strip(),
        lines=resolved_lines,
        created_by=request.user.full_name,
    )
    return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH'])
@permission_classes([require_permission('purchasing.view')])
def purchase_order_detail(request, pk: str):
    org = get_scoped_organization(request)
    po = PurchaseOrder.objects.filter(id=pk, organization=org).first()
    if not po:
        return Response({'code': 'NOT_FOUND', 'detail': 'Bon de commande introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(PurchaseOrderSerializer(po).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    if po.status != 'DRAFT':
        return Response({'code': 'IMMUTABLE_PO', 'detail': 'Seul un bon au statut DRAFT est modifiable.'}, status=status.HTTP_409_CONFLICT)

    data = request.data
    sup = Supplier.objects.filter(id=data.get('supplierId', po.supplier_id), organization=org).first()
    wh = Warehouse.objects.filter(id=data.get('warehouseId', po.warehouse_id), organization=org).first()
    if not sup or not wh:
        return Response({'code': 'NOT_FOUND', 'detail': 'Fournisseur ou entrepôt introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    raw_lines = data.get('lines') or []
    resolved_lines = []
    total_amt = Decimal('0.00')
    for rl in raw_lines:
        qty = int(rl.get('orderedQty') or 0)
        cost = to_decimal(rl.get('unitCost') or '0')
        if qty <= 0 or cost <= 0:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Quantité et coût positifs requis.'}, status=status.HTTP_400_BAD_REQUEST)
        prod = Product.objects.filter(id=rl.get('productId'), organization=org).first()
        if not prod:
            continue
        total_amt += q2(cost) * qty
        resolved_lines.append({
            'productId': prod.id,
            'sku': prod.sku,
            'productName': prod.name,
            'orderedQty': qty,
            'receivedQty': 0,
            'unitCost': str(q2(cost)),
        })
    if not resolved_lines:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Au moins une ligne valide requise.'}, status=status.HTTP_400_BAD_REQUEST)

    po.supplier_id = sup.id
    po.supplier_name = sup.name
    po.warehouse_id = wh.id
    po.warehouse_name = wh.name
    po.expected_date = data.get('expectedDate', po.expected_date)
    po.notes = str(data.get('notes', po.notes)).strip()
    po.lines = resolved_lines
    po.items_count = len(resolved_lines)
    po.total_amount = q2(total_amt)
    po.save()
    return Response(PurchaseOrderSerializer(po).data)


@api_view(['POST'])
@permission_classes([require_permission('purchasing.manage')])
def transition_purchase_order(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    po = PurchaseOrder.objects.filter(id=pk, organization=org).first()
    if not po:
        return Response({'code': 'NOT_FOUND', 'detail': 'Bon de commande introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    action = str(data.get('action', '')).upper()
    prev = po.status
    if action == 'SUBMIT':
        if po.status != 'DRAFT':
            return Response({'code': 'INVALID_TRANSITION', 'detail': 'Statut DRAFT requis.'}, status=status.HTTP_409_CONFLICT)
        po.status = 'PENDING_APPROVAL'
    elif action == 'APPROVE':
        if po.status != 'PENDING_APPROVAL':
            return Response({'code': 'INVALID_TRANSITION', 'detail': 'Statut PENDING_APPROVAL requis.'}, status=status.HTTP_409_CONFLICT)
        po.status = 'APPROVED'
    elif action == 'REJECT':
        if po.status != 'PENDING_APPROVAL':
            return Response({'code': 'INVALID_TRANSITION', 'detail': 'Statut PENDING_APPROVAL requis.'}, status=status.HTTP_409_CONFLICT)
        po.status = 'REJECTED'
    elif action == 'CANCEL':
        if po.status not in ('DRAFT', 'PENDING_APPROVAL', 'APPROVED'):
            return Response({'code': 'INVALID_TRANSITION', 'detail': 'Annulation impossible.'}, status=status.HTTP_409_CONFLICT)
        po.status = 'CANCELLED'
    else:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Action inconnue.'}, status=status.HTTP_400_BAD_REQUEST)

    po.save(update_fields=['status'])
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-po-{po.id[:8]}',
        organization=org,
        branch_id=po.branch_id,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action=f'PO_{action}',
        entity='PurchaseOrder',
        entity_id=po.po_number,
        previous_state=prev,
        new_state=po.status,
        reason=str(data.get('reason') or ''),
    )
    return Response(PurchaseOrderSerializer(po).data)


@api_view(['POST'])
@permission_classes([require_permission('purchasing.manage')])
def receive_purchase_order(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    with transaction.atomic():
        po = PurchaseOrder.objects.select_for_update().filter(id=pk, organization=org).first()
        if not po:
            return Response({'code': 'NOT_FOUND', 'detail': 'Bon de commande introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if po.status not in ('APPROVED', 'PARTIAL_RECEIVED'):
            return Response({'code': 'INVALID_STATUS', 'detail': 'Bon non approuvé pour réception.'}, status=status.HTTP_409_CONFLICT)
        wh = Warehouse.objects.filter(id=po.warehouse_id, organization=org).first() or Warehouse.objects.filter(organization=org).first()
        if not wh:
            return Response({'code': 'NOT_FOUND', 'detail': 'Entrepôt introuvable.'}, status=status.HTTP_404_NOT_FOUND)

        rec_lines = data.get('receivedLines') or []
        po_lines = list(po.lines or [])
        total_now = 0
        notes = str(data.get('notes', '')).strip()

        if po_lines and rec_lines:
            for rec in rec_lines:
                qty = int(rec.get('quantity') or 0)
                if qty < 0:
                    return Response({'code': 'INVALID_QTY', 'detail': 'Quantité invalide.'}, status=status.HTTP_400_BAD_REQUEST)
                if qty == 0:
                    continue
                line = next((l for l in po_lines if l.get('productId') == rec.get('productId')), None)
                if not line:
                    continue
                if line['receivedQty'] + qty > line['orderedQty']:
                    return Response({'code': 'OVER_RECEIPT', 'detail': 'Sur-réception refusée.'}, status=status.HTTP_400_BAD_REQUEST)
                line['receivedQty'] += qty
                total_now += qty
                prod = Product.objects.get(id=line['productId'], organization=org)
                bal = _ensure_stock_balance(org, wh, prod)
                bal.quantity_on_hand += qty
                bal.quantity_available += qty
                bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                StockMovement.objects.create(
                    id=gen_id('sm'),
                    organization=org,
                    branch_id=wh.branch_id,
                    warehouse_id=wh.id,
                    warehouse_name=wh.name,
                    product_id=prod.id,
                    product_name=prod.name,
                    sku=prod.sku,
                    movement_type='PURCHASE_IN',
                    quantity_delta=qty,
                    balance_after=bal.quantity_on_hand,
                    unit_cost=to_decimal(line['unitCost']),
                    currency=po.currency,
                    reference_type='PURCHASE_RECEIPT',
                    reference_code=po.po_number,
                    reason=notes or f'Réception {po.supplier_name}',
                    performed_by=request.user.full_name,
                )
            if total_now == 0:
                return Response({'code': 'VALIDATION_ERROR', 'detail': 'Quantité reçue > 0 requise.'}, status=status.HTTP_400_BAD_REQUEST)
            po.lines = po_lines
            po.received_units += total_now
            po.status = 'RECEIVED' if all(l['receivedQty'] >= l['orderedQty'] for l in po_lines) else 'PARTIAL_RECEIVED'
        else:
            qty = max(1, int(data.get('fallbackQty') or po.items_count or 1))
            prod = Product.objects.filter(id=data.get('fallbackProductId'), organization=org).first() or Product.objects.filter(organization=org).first()
            if prod:
                bal = _ensure_stock_balance(org, wh, prod)
                bal.quantity_on_hand += qty
                bal.quantity_available += qty
                bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                StockMovement.objects.create(
                    id=gen_id('sm'),
                    organization=org,
                    branch_id=wh.branch_id,
                    warehouse_id=wh.id,
                    warehouse_name=wh.name,
                    product_id=prod.id,
                    product_name=prod.name,
                    sku=prod.sku,
                    movement_type='PURCHASE_IN',
                    quantity_delta=qty,
                    balance_after=bal.quantity_on_hand,
                    unit_cost=prod.cost_price,
                    currency=po.currency,
                    reference_type='PURCHASE_RECEIPT',
                    reference_code=po.po_number,
                    reason=notes or f'Réception {po.po_number}',
                    performed_by=request.user.full_name,
                )
            po.received_units += qty
            po.status = 'RECEIVED'
        po.save()
    return Response(PurchaseOrderSerializer(po).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def purchase_returns_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(PurchaseReturnSerializer(PurchaseReturn.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    qty = int(data.get('quantity') or 0)
    reason = str(data.get('reason', '')).strip()
    if qty <= 0 or len(reason) < 3:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Quantité positive et motif requis.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        po = PurchaseOrder.objects.filter(id=data.get('poId'), organization=org).first()
        if not po or po.status not in ('RECEIVED', 'PARTIAL_RECEIVED'):
            return Response({'code': 'INVALID_PO', 'detail': 'Bon reçu requis pour retour.'}, status=status.HTTP_409_CONFLICT)
        prod = Product.objects.filter(id=data.get('productId'), organization=org).first()
        wh = Warehouse.objects.filter(id=po.warehouse_id, organization=org).first() or Warehouse.objects.filter(organization=org).first()
        if not prod or not wh:
            return Response({'code': 'NOT_FOUND', 'detail': 'Produit ou entrepôt introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        bal = StockBalance.objects.select_for_update().filter(organization=org, warehouse=wh, product=prod).first()
        if not bal or bal.quantity_available < qty:
            return Response({'code': 'INSUFFICIENT_STOCK', 'detail': 'Stock disponible insuffisant pour le retour.'}, status=status.HTTP_409_CONFLICT)

        bal.quantity_on_hand -= qty
        bal.quantity_available -= qty
        bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])

        line = next((l for l in (po.lines or []) if l.get('productId') == prod.id), None)
        unit_cost = to_decimal(line['unitCost']) if line else prod.cost_price
        ret_amount = q2(unit_cost * qty)
        seq = PurchaseReturn.objects.filter(organization=org).count() + 101
        ret_num = f'RET-ACH-{seq:04d}'

        StockMovement.objects.create(
            id=gen_id('sm'),
            organization=org,
            branch_id=wh.branch_id,
            warehouse_id=wh.id,
            warehouse_name=wh.name,
            product_id=prod.id,
            product_name=prod.name,
            sku=prod.sku,
            movement_type='PURCHASE_RETURN',
            quantity_delta=-qty,
            balance_after=bal.quantity_on_hand,
            unit_cost=unit_cost,
            currency=po.currency,
            reference_type='PURCHASE_RETURN',
            reference_code=ret_num,
            reason=reason,
            performed_by=request.user.full_name,
        )

        sup = Supplier.objects.select_for_update().filter(id=po.supplier_id, organization=org).first()
        if sup and to_decimal(sup.current_balance) > 0:
            sup.current_balance = max(Decimal('0.00'), q2(to_decimal(sup.current_balance) - ret_amount))
            sup.save(update_fields=['current_balance'])

        ret = PurchaseReturn.objects.create(
            id=gen_id('pret'),
            return_number=ret_num,
            organization=org,
            purchase_order_id=po.id,
            po_number=po.po_number,
            supplier_id=po.supplier_id,
            supplier_name=po.supplier_name,
            warehouse_id=wh.id,
            product_id=prod.id,
            product_name=prod.name,
            quantity=qty,
            amount=ret_amount,
            currency=po.currency,
            reason=reason,
            created_by=request.user.full_name,
        )
    return Response(PurchaseReturnSerializer(ret).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('inventory.view')])
def stock_transfers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(StockTransferSerializer(StockTransfer.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'inventory.transfer'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission inventory.transfer requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    raw_lines = data.get('lines') or []

    if raw_lines:
        from_wh = Warehouse.objects.filter(id=data.get('fromWarehouseId'), organization=org).first()
        to_wh = Warehouse.objects.filter(id=data.get('toWarehouseId'), organization=org).first()
        if not from_wh or not to_wh:
            return Response({'code': 'NOT_FOUND', 'detail': 'Entrepôt introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if from_wh.id == to_wh.id:
            return Response({'code': 'SAME_WAREHOUSE', 'detail': 'Entrepôts distincts requis.'}, status=status.HTTP_400_BAD_REQUEST)

        dispatch_now = bool(data.get('dispatchNow', True))
        with transaction.atomic():
            resolved = []
            total_units = 0
            for rl in raw_lines:
                qty = int(rl.get('quantity') or 0)
                if qty <= 0:
                    return Response({'code': 'INVALID_QTY', 'detail': 'Quantité positive requise.'}, status=status.HTTP_400_BAD_REQUEST)
                prod = Product.objects.filter(id=rl.get('productId'), organization=org).first()
                if not prod:
                    return Response({'code': 'NOT_FOUND', 'detail': 'Produit introuvable.'}, status=status.HTTP_404_NOT_FOUND)
                bal = StockBalance.objects.select_for_update().filter(organization=org, warehouse=from_wh, product=prod).first()
                if not bal or bal.quantity_available < qty:
                    return Response({'code': 'INSUFFICIENT_STOCK', 'detail': f'Stock insuffisant pour {prod.name}.'}, status=status.HTTP_409_CONFLICT)
                resolved.append({'productId': prod.id, 'sku': prod.sku, 'productName': prod.name, 'quantity': qty})
                total_units += qty

            tr_num = f"TRF-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('t')[-3:].upper()}"
            tr = StockTransfer.objects.create(
                id=gen_id('tr'),
                transfer_number=tr_num,
                organization=org,
                from_warehouse_id=from_wh.id,
                from_warehouse_name=from_wh.name,
                to_warehouse_id=to_wh.id,
                to_warehouse_name=to_wh.name,
                items_count=len(resolved),
                total_units=total_units,
                status='IN_TRANSIT' if dispatch_now else 'DRAFT',
                lines=resolved,
                notes=str(data.get('notes', '')).strip(),
                initiated_by=request.user.full_name,
            )
            if dispatch_now:
                for l in resolved:
                    prod = Product.objects.get(id=l['productId'], organization=org)
                    bal = _ensure_stock_balance(org, from_wh, prod)
                    bal.quantity_on_hand -= l['quantity']
                    bal.quantity_available -= l['quantity']
                    bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                    StockMovement.objects.create(
                        id=gen_id('sm'),
                        organization=org,
                        branch_id=from_wh.branch_id,
                        warehouse_id=from_wh.id,
                        warehouse_name=from_wh.name,
                        product_id=prod.id,
                        product_name=prod.name,
                        sku=prod.sku,
                        movement_type='TRANSFER_OUT',
                        quantity_delta=-l['quantity'],
                        balance_after=bal.quantity_on_hand,
                        unit_cost=prod.cost_price,
                        currency=prod.currency,
                        reference_type='TRANSFER',
                        reference_code=tr_num,
                        reason=f'Expédition vers {to_wh.name}',
                        performed_by=request.user.full_name,
                    )
        return Response(StockTransferSerializer(tr).data, status=status.HTTP_201_CREATED)

    tr = StockTransfer.objects.create(
        id=gen_id('tr'),
        transfer_number=f"TRF-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('t')[-3:].upper()}",
        organization=org,
        from_warehouse_name=str(data.get('fromWarehouseName', '')),
        to_warehouse_name=str(data.get('toWarehouseName', '')),
        items_count=int(data.get('itemsCount', 1)),
        total_units=int(data.get('totalUnits', 1)),
        status='IN_TRANSIT',
        initiated_by=request.user.full_name,
    )
    return Response(StockTransferSerializer(tr).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('inventory.transfer')])
def stock_transfer_transition(request, pk: str, action: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    act = action.upper()
    with transaction.atomic():
        tr = StockTransfer.objects.select_for_update().filter(id=pk, organization=org).first()
        if not tr:
            return Response({'code': 'NOT_FOUND', 'detail': 'Transfert introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        from_wh = Warehouse.objects.filter(id=tr.from_warehouse_id, organization=org).first() or Warehouse.objects.filter(name=tr.from_warehouse_name, organization=org).first()
        to_wh = Warehouse.objects.filter(id=tr.to_warehouse_id, organization=org).first() or Warehouse.objects.filter(name=tr.to_warehouse_name, organization=org).first()
        lines = list(tr.lines or [])

        if act == 'DISPATCH':
            if tr.status != 'DRAFT':
                return Response({'code': 'INVALID_STATE', 'detail': 'Statut DRAFT requis.'}, status=status.HTTP_409_CONFLICT)
            if from_wh:
                for l in lines:
                    prod = Product.objects.get(id=l['productId'], organization=org)
                    bal = _ensure_stock_balance(org, from_wh, prod)
                    if bal.quantity_available < l['quantity']:
                        return Response({'code': 'INSUFFICIENT_STOCK', 'detail': f'Stock insuffisant pour {prod.name}.'}, status=status.HTTP_409_CONFLICT)
                    bal.quantity_on_hand -= l['quantity']
                    bal.quantity_available -= l['quantity']
                    bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                    StockMovement.objects.create(
                        id=gen_id('sm'),
                        organization=org,
                        branch_id=from_wh.branch_id,
                        warehouse_id=from_wh.id,
                        warehouse_name=from_wh.name,
                        product_id=prod.id,
                        product_name=prod.name,
                        sku=prod.sku,
                        movement_type='TRANSFER_OUT',
                        quantity_delta=-l['quantity'],
                        balance_after=bal.quantity_on_hand,
                        unit_cost=prod.cost_price,
                        currency=prod.currency,
                        reference_type='TRANSFER',
                        reference_code=tr.transfer_number,
                        reason=f'Expédition vers {tr.to_warehouse_name}',
                        performed_by=request.user.full_name,
                    )
            tr.status = 'IN_TRANSIT'
        elif act == 'RECEIVE':
            if tr.status != 'IN_TRANSIT':
                return Response({'code': 'INVALID_STATE', 'detail': 'Statut IN_TRANSIT requis.'}, status=status.HTTP_409_CONFLICT)
            if to_wh:
                for l in lines:
                    prod = Product.objects.filter(id=l['productId'], organization=org).first()
                    if not prod:
                        continue
                    bal = _ensure_stock_balance(org, to_wh, prod)
                    bal.quantity_on_hand += l['quantity']
                    bal.quantity_available += l['quantity']
                    bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                    StockMovement.objects.create(
                        id=gen_id('sm'),
                        organization=org,
                        branch_id=to_wh.branch_id,
                        warehouse_id=to_wh.id,
                        warehouse_name=to_wh.name,
                        product_id=prod.id,
                        product_name=prod.name,
                        sku=prod.sku,
                        movement_type='TRANSFER_IN',
                        quantity_delta=l['quantity'],
                        balance_after=bal.quantity_on_hand,
                        unit_cost=prod.cost_price,
                        currency=prod.currency,
                        reference_type='TRANSFER',
                        reference_code=tr.transfer_number,
                        reason=f'Réception depuis {tr.from_warehouse_name}',
                        performed_by=request.user.full_name,
                    )
            tr.status = 'RECEIVED'
        elif act == 'CANCEL':
            if tr.status not in ('DRAFT', 'IN_TRANSIT'):
                return Response({'code': 'INVALID_STATE', 'detail': 'Annulation impossible.'}, status=status.HTTP_409_CONFLICT)
            if tr.status == 'IN_TRANSIT' and from_wh:
                for l in lines:
                    prod = Product.objects.filter(id=l['productId'], organization=org).first()
                    if not prod:
                        continue
                    bal = _ensure_stock_balance(org, from_wh, prod)
                    bal.quantity_on_hand += l['quantity']
                    bal.quantity_available += l['quantity']
                    bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                    StockMovement.objects.create(
                        id=gen_id('sm'),
                        organization=org,
                        branch_id=from_wh.branch_id,
                        warehouse_id=from_wh.id,
                        warehouse_name=from_wh.name,
                        product_id=prod.id,
                        product_name=prod.name,
                        sku=prod.sku,
                        movement_type='TRANSFER_IN',
                        quantity_delta=l['quantity'],
                        balance_after=bal.quantity_on_hand,
                        unit_cost=prod.cost_price,
                        currency=prod.currency,
                        reference_type='TRANSFER',
                        reference_code=tr.transfer_number,
                        reason=f'Annulation transfert {tr.transfer_number}',
                        performed_by=request.user.full_name,
                    )
            tr.status = 'CANCELLED'
        else:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Action transfert inconnue.'}, status=status.HTTP_400_BAD_REQUEST)
        tr.save(update_fields=['status'])
    return Response(StockTransferSerializer(tr).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('inventory.view')])
def inventory_counts_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(InventoryCountSerializer(InventoryCount.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'inventory.adjust'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission inventory.adjust requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    wh = Warehouse.objects.filter(name=request.data.get('warehouseName'), organization=org).first()
    cnt = InventoryCount.objects.create(
        id=gen_id('cnt'),
        count_number=f"INV-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('c')[-3:].upper()}",
        organization=org,
        warehouse_id=wh.id if wh else '',
        warehouse_name=str(request.data.get('warehouseName', '')),
        scope=str(request.data.get('scope', 'Cycle mensuel')),
        items_counted=int(request.data.get('itemsCounted', 0)),
        variance_units=int(request.data.get('varianceUnits', 0)),
        status='PENDING_RECONCILIATION',
        notes=str(request.data.get('notes', '')).strip(),
        counted_by=request.user.full_name,
    )
    return Response(InventoryCountSerializer(cnt).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('inventory.adjust')])
def reconcile_inventory_count(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    with transaction.atomic():
        cnt = InventoryCount.objects.select_for_update().filter(id=pk, organization=org).first()
        if not cnt:
            return Response({'code': 'NOT_FOUND', 'detail': 'Inventaire introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if cnt.status == 'RECONCILED':
            return Response({'code': 'ALREADY_RECONCILED', 'detail': 'Inventaire déjà réconcilié.'}, status=status.HTTP_409_CONFLICT)

        wh = Warehouse.objects.filter(id=cnt.warehouse_id, organization=org).first() or Warehouse.objects.filter(name=cnt.warehouse_name, organization=org).first() or Warehouse.objects.filter(organization=org).first()
        notes = str(data.get('notes', '')).strip()
        if wh and cnt.variance_units != 0:
            prod = Product.objects.filter(id=data.get('productId'), organization=org).first() or Product.objects.filter(organization=org).first()
            if prod:
                bal = _ensure_stock_balance(org, wh, prod)
                if bal.quantity_available + cnt.variance_units < 0 or bal.quantity_on_hand + cnt.variance_units < 0:
                    return Response({'code': 'NEGATIVE_STOCK', 'detail': 'Écart incompatible avec le stock disponible.'}, status=status.HTTP_409_CONFLICT)
                bal.quantity_on_hand += cnt.variance_units
                bal.quantity_available += cnt.variance_units
                bal.save(update_fields=['quantity_on_hand', 'quantity_available', 'updated_at'])
                StockMovement.objects.create(
                    id=gen_id('sm'),
                    organization=org,
                    branch_id=wh.branch_id,
                    warehouse_id=wh.id,
                    warehouse_name=wh.name,
                    product_id=prod.id,
                    product_name=prod.name,
                    sku=prod.sku,
                    movement_type='COUNT_RECONCILIATION',
                    quantity_delta=cnt.variance_units,
                    balance_after=bal.quantity_on_hand,
                    unit_cost=prod.cost_price,
                    currency=prod.currency,
                    reference_type='COUNT',
                    reference_code=cnt.count_number,
                    reason=notes or f'Réconciliation {cnt.scope}',
                    performed_by=request.user.full_name,
                )
        cnt.status = 'RECONCILED'
        if notes:
            cnt.notes = notes
        cnt.save(update_fields=['status', 'notes'])
    return Response(InventoryCountSerializer(cnt).data)

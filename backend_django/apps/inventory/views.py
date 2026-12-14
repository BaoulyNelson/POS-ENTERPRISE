from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.core.models import AuditLog, gen_id
from apps.core.money import fmt2
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.inventory.models import (
    InventoryCount,
    PurchaseOrder,
    StockBalance,
    StockMovement,
    StockTransfer,
    Supplier,
)
from apps.inventory.serializers import (
    InventoryCountSerializer,
    PurchaseOrderSerializer,
    StockBalanceSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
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


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def suppliers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(SupplierSerializer(Supplier.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    sup = Supplier.objects.create(
        id=gen_id('sup'),
        organization=org,
        code=str(request.data.get('code', '')).strip().upper(),
        name=str(request.data.get('name', '')).strip(),
        contact_person=str(request.data.get('contactPerson', '')).strip(),
        phone=str(request.data.get('phone', '')).strip(),
        email=str(request.data.get('email', '')).strip(),
        country=str(request.data.get('country', 'Haïti')).strip(),
        currency=request.data.get('currency', org.base_currency),
        payment_terms_days=int(request.data.get('paymentTermsDays', 30)),
    )
    return Response(SupplierSerializer(sup).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('purchasing.view')])
def purchase_orders_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(PurchaseOrderSerializer(PurchaseOrder.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'purchasing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission purchasing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    po = PurchaseOrder.objects.create(
        id=gen_id('po'),
        po_number=f"BC-{timezone.now().strftime('%Y-%m%d%H%M')}",
        organization=org,
        branch_id=request.data.get('branchId', ''),
        warehouse_id=request.data.get('warehouseId', ''),
        supplier_id=request.data.get('supplierId', ''),
        supplier_name=request.data.get('supplierName', ''),
        currency=request.data.get('currency', org.base_currency),
        total_amount=fmt2(request.data.get('totalAmount', '0')),
        status='PENDING_APPROVAL',
        expected_date=request.data.get('expectedDate', timezone.now().date().isoformat()),
        items_count=int(request.data.get('itemsCount', 1)),
        created_by=request.user.full_name,
    )
    return Response(PurchaseOrderSerializer(po).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('inventory.view')])
def stock_transfers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(StockTransferSerializer(StockTransfer.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'inventory.transfer'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission inventory.transfer requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    tr = StockTransfer.objects.create(
        id=gen_id('tr'),
        transfer_number=f"TRF-{timezone.now().strftime('%Y-%m%d%H%M')}",
        organization=org,
        from_warehouse_name=str(request.data.get('fromWarehouseName', '')),
        to_warehouse_name=str(request.data.get('toWarehouseName', '')),
        items_count=int(request.data.get('itemsCount', 1)),
        total_units=int(request.data.get('totalUnits', 1)),
        status='IN_TRANSIT',
        initiated_by=request.user.full_name,
    )
    return Response(StockTransferSerializer(tr).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('inventory.view')])
def inventory_counts_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(InventoryCountSerializer(InventoryCount.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'inventory.adjust'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission inventory.adjust requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    cnt = InventoryCount.objects.create(
        id=gen_id('cnt'),
        count_number=f"INV-{timezone.now().strftime('%Y-%m%d%H%M')}",
        organization=org,
        warehouse_name=str(request.data.get('warehouseName', '')),
        scope=str(request.data.get('scope', 'Cycle mensuel')),
        items_counted=int(request.data.get('itemsCounted', 0)),
        variance_units=int(request.data.get('varianceUnits', 0)),
        status='PENDING_RECONCILIATION',
        counted_by=request.user.full_name,
    )
    return Response(InventoryCountSerializer(cnt).data, status=status.HTTP_201_CREATED)

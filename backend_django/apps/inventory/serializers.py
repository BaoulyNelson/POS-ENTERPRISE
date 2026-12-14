from rest_framework import serializers

from apps.inventory.models import (
    InventoryCount,
    PurchaseOrder,
    StockBalance,
    StockMovement,
    StockTransfer,
    Supplier,
)


class StockBalanceSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    warehouseId = serializers.CharField(source='warehouse_id')
    warehouseName = serializers.CharField(source='warehouse.name', read_only=True)
    productId = serializers.CharField(source='product_id')
    variantId = serializers.CharField(source='variant_id', allow_null=True)
    quantityOnHand = serializers.IntegerField(source='quantity_on_hand')
    quantityReserved = serializers.IntegerField(source='quantity_reserved')
    quantityAvailable = serializers.IntegerField(source='quantity_available')
    batchNumber = serializers.CharField(source='batch_number', allow_null=True)
    expirationDate = serializers.CharField(source='expiration_date', allow_null=True)
    updatedAt = serializers.DateTimeField(source='updated_at')

    class Meta:
        model = StockBalance
        fields = [
            'id', 'organizationId', 'branchId', 'warehouseId', 'warehouseName',
            'productId', 'variantId', 'quantityOnHand', 'quantityReserved',
            'quantityAvailable', 'batchNumber', 'expirationDate', 'updatedAt',
        ]


class StockMovementSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    warehouseId = serializers.CharField(source='warehouse_id')
    warehouseName = serializers.CharField(source='warehouse_name')
    productId = serializers.CharField(source='product_id')
    productName = serializers.CharField(source='product_name')
    movementType = serializers.CharField(source='movement_type')
    quantityDelta = serializers.IntegerField(source='quantity_delta')
    balanceAfter = serializers.IntegerField(source='balance_after')
    unitCost = serializers.DecimalField(source='unit_cost', max_digits=14, decimal_places=2)
    referenceType = serializers.CharField(source='reference_type')
    referenceCode = serializers.CharField(source='reference_code')
    performedBy = serializers.CharField(source='performed_by')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = StockMovement
        fields = [
            'id', 'organizationId', 'branchId', 'warehouseId', 'warehouseName',
            'productId', 'productName', 'sku', 'movementType', 'quantityDelta',
            'balanceAfter', 'unitCost', 'currency', 'referenceType', 'referenceCode',
            'performedBy', 'createdAt',
        ]


class SupplierSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    contactPerson = serializers.CharField(source='contact_person')
    currentBalance = serializers.DecimalField(source='current_balance', max_digits=14, decimal_places=2)
    paymentTermsDays = serializers.IntegerField(source='payment_terms_days')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Supplier
        fields = [
            'id', 'organizationId', 'code', 'name', 'contactPerson', 'phone',
            'email', 'country', 'currency', 'currentBalance', 'paymentTermsDays', 'isActive',
        ]


class PurchaseOrderSerializer(serializers.ModelSerializer):
    poNumber = serializers.CharField(source='po_number')
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    warehouseId = serializers.CharField(source='warehouse_id')
    supplierId = serializers.CharField(source='supplier_id')
    supplierName = serializers.CharField(source='supplier_name')
    totalAmount = serializers.DecimalField(source='total_amount', max_digits=14, decimal_places=2)
    expectedDate = serializers.CharField(source='expected_date')
    itemsCount = serializers.IntegerField(source='items_count')
    createdBy = serializers.CharField(source='created_by')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = PurchaseOrder
        fields = [
            'id', 'poNumber', 'organizationId', 'branchId', 'warehouseId',
            'supplierId', 'supplierName', 'currency', 'totalAmount', 'status',
            'expectedDate', 'itemsCount', 'createdBy', 'createdAt',
        ]


class StockTransferSerializer(serializers.ModelSerializer):
    transferNumber = serializers.CharField(source='transfer_number')
    organizationId = serializers.CharField(source='organization_id')
    fromWarehouseName = serializers.CharField(source='from_warehouse_name')
    toWarehouseName = serializers.CharField(source='to_warehouse_name')
    itemsCount = serializers.IntegerField(source='items_count')
    totalUnits = serializers.IntegerField(source='total_units')
    initiatedBy = serializers.CharField(source='initiated_by')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = StockTransfer
        fields = [
            'id', 'transferNumber', 'organizationId', 'fromWarehouseName',
            'toWarehouseName', 'itemsCount', 'totalUnits', 'status',
            'initiatedBy', 'createdAt',
        ]


class InventoryCountSerializer(serializers.ModelSerializer):
    countNumber = serializers.CharField(source='count_number')
    organizationId = serializers.CharField(source='organization_id')
    warehouseName = serializers.CharField(source='warehouse_name')
    itemsCounted = serializers.IntegerField(source='items_counted')
    varianceUnits = serializers.IntegerField(source='variance_units')
    countedBy = serializers.CharField(source='counted_by')
    startedAt = serializers.DateTimeField(source='started_at')

    class Meta:
        model = InventoryCount
        fields = [
            'id', 'countNumber', 'organizationId', 'warehouseName', 'scope',
            'itemsCounted', 'varianceUnits', 'status', 'countedBy', 'startedAt',
        ]

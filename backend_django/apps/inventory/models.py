from django.db import models

from apps.catalog.models import Product
from apps.core.models import Branch, Organization, Warehouse


class StockBalance(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='stock_balances')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, related_name='stock_balances')
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name='stock_balances')
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='stock_balances')
    variant_id = models.CharField(max_length=64, blank=True, null=True)
    quantity_on_hand = models.IntegerField(default=0)
    quantity_reserved = models.IntegerField(default=0)
    quantity_available = models.IntegerField(default=0)
    batch_number = models.CharField(max_length=64, blank=True, null=True)
    expiration_date = models.CharField(max_length=32, blank=True, null=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['organization', 'branch', 'product']),
        ]


class StockMovement(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='stock_movements')
    branch_id = models.CharField(max_length=64)
    warehouse_id = models.CharField(max_length=64)
    warehouse_name = models.CharField(max_length=255)
    product_id = models.CharField(max_length=64)
    product_name = models.CharField(max_length=255)
    sku = models.CharField(max_length=64)
    movement_type = models.CharField(max_length=32)
    quantity_delta = models.IntegerField()
    balance_after = models.IntegerField()
    unit_cost = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=8, default='HTG')
    reference_type = models.CharField(max_length=32)
    reference_code = models.CharField(max_length=64)
    reason = models.TextField(blank=True)
    performed_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class Supplier(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='suppliers')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    contact_person = models.CharField(max_length=120)
    phone = models.CharField(max_length=64)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    tax_id = models.CharField(max_length=64, blank=True, null=True)
    country = models.CharField(max_length=80)
    currency = models.CharField(max_length=8, default='HTG')
    current_balance = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    payment_terms_days = models.IntegerField(default=30)
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)


class SupplierInvoice(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='supplier_invoices')
    supplier = models.ForeignKey(Supplier, on_delete=models.CASCADE, related_name='invoices')
    supplier_name = models.CharField(max_length=255)
    po_id = models.CharField(max_length=64, blank=True, null=True)
    po_number = models.CharField(max_length=64, blank=True, null=True)
    invoice_number = models.CharField(max_length=64)
    currency = models.CharField(max_length=8, default='HTG')
    total_amount = models.DecimalField(max_digits=14, decimal_places=2)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    status = models.CharField(max_length=24, default='OPEN')
    invoice_date = models.CharField(max_length=32)
    due_date = models.CharField(max_length=32)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class SupplierPayment(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='supplier_payments')
    supplier = models.ForeignKey(Supplier, on_delete=models.CASCADE, related_name='payments')
    supplier_name = models.CharField(max_length=255)
    invoice_id = models.CharField(max_length=64, blank=True, null=True)
    invoice_number = models.CharField(max_length=64, blank=True, null=True)
    payment_number = models.CharField(max_length=64)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=8, default='HTG')
    method = models.CharField(max_length=24, default='BANK_TRANSFER')
    reference = models.CharField(max_length=128, blank=True, null=True)
    notes = models.TextField(blank=True)
    recorded_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class PurchaseOrder(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    po_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='purchase_orders')
    branch_id = models.CharField(max_length=64)
    warehouse_id = models.CharField(max_length=64)
    warehouse_name = models.CharField(max_length=255, blank=True)
    supplier_id = models.CharField(max_length=64)
    supplier_name = models.CharField(max_length=255)
    currency = models.CharField(max_length=8, default='HTG')
    total_amount = models.DecimalField(max_digits=14, decimal_places=2)
    status = models.CharField(max_length=32, default='PENDING_APPROVAL')
    expected_date = models.CharField(max_length=32)
    items_count = models.IntegerField(default=1)
    received_units = models.IntegerField(default=0)
    notes = models.TextField(blank=True)
    lines = models.JSONField(default=list, blank=True)
    created_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)


class PurchaseReturn(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    return_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='purchase_returns')
    purchase_order_id = models.CharField(max_length=64)
    po_number = models.CharField(max_length=64)
    supplier_id = models.CharField(max_length=64)
    supplier_name = models.CharField(max_length=255)
    warehouse_id = models.CharField(max_length=64)
    product_id = models.CharField(max_length=64)
    product_name = models.CharField(max_length=255)
    quantity = models.IntegerField()
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=8, default='HTG')
    reason = models.TextField()
    created_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class StockTransfer(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    transfer_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='stock_transfers')
    from_warehouse_id = models.CharField(max_length=64, blank=True)
    from_warehouse_name = models.CharField(max_length=255)
    to_warehouse_id = models.CharField(max_length=64, blank=True)
    to_warehouse_name = models.CharField(max_length=255)
    items_count = models.IntegerField(default=1)
    total_units = models.IntegerField(default=1)
    status = models.CharField(max_length=24, default='IN_TRANSIT')
    lines = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True)
    initiated_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)


class InventoryCount(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    count_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='inventory_counts')
    warehouse_id = models.CharField(max_length=64, blank=True)
    warehouse_name = models.CharField(max_length=255)
    scope = models.CharField(max_length=255)
    items_counted = models.IntegerField(default=0)
    variance_units = models.IntegerField(default=0)
    status = models.CharField(max_length=32, default='IN_PROGRESS')
    notes = models.TextField(blank=True)
    counted_by = models.CharField(max_length=255)
    started_at = models.DateTimeField(auto_now_add=True)

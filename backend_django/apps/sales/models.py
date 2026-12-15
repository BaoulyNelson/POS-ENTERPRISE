from django.db import models

from apps.core.models import Organization


class Customer(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='customers')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=16, default='RETAIL')
    phone = models.CharField(max_length=64, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    tax_id = models.CharField(max_length=64, blank=True, null=True)
    credit_limit = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    current_balance = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    currency = models.CharField(max_length=8, default='HTG')
    loyalty_points = models.IntegerField(default=0)
    last_purchase_at = models.DateTimeField(blank=True, null=True)
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)


class CustomerPayment(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='customer_payments')
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name='payments')
    customer_name = models.CharField(max_length=255)
    payment_number = models.CharField(max_length=64)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=8, default='HTG')
    amount_in_customer_currency = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=24, default='CASH')
    reference = models.CharField(max_length=128, blank=True, null=True)
    notes = models.TextField(blank=True)
    recorded_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class Sale(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    idempotency_key = models.CharField(max_length=128)
    receipt_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='sales')
    branch_id = models.CharField(max_length=64)
    branch_name = models.CharField(max_length=255)
    register_id = models.CharField(max_length=64)
    register_name = models.CharField(max_length=255)
    cashier_id = models.CharField(max_length=64)
    cashier_name = models.CharField(max_length=255)
    customer_id = models.CharField(max_length=64, blank=True, null=True)
    customer_name = models.CharField(max_length=255, default='Client de passage')
    currency = models.CharField(max_length=8)
    base_currency = models.CharField(max_length=8)
    exchange_rate = models.DecimalField(max_digits=14, decimal_places=6)
    subtotal = models.DecimalField(max_digits=14, decimal_places=2)
    total_discount = models.DecimalField(max_digits=14, decimal_places=2)
    total_tax = models.DecimalField(max_digits=14, decimal_places=2)
    grand_total = models.DecimalField(max_digits=14, decimal_places=2)
    base_grand_total = models.DecimalField(max_digits=14, decimal_places=2)
    paid_amount = models.DecimalField(max_digits=14, decimal_places=2)
    change_due = models.DecimalField(max_digits=14, decimal_places=2)
    status = models.CharField(max_length=24, default='COMPLETED')
    sync_status = models.CharField(max_length=24, default='SYNCHRONIZED')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('organization', 'idempotency_key')
        ordering = ['-created_at']


class SaleItem(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='items')
    product_id = models.CharField(max_length=64)
    variant_id = models.CharField(max_length=64, blank=True, null=True)
    sku = models.CharField(max_length=64)
    name = models.CharField(max_length=255)
    quantity = models.IntegerField()
    unit_price = models.DecimalField(max_digits=14, decimal_places=2)
    discount_percent = models.DecimalField(max_digits=6, decimal_places=2)
    discount_amount = models.DecimalField(max_digits=14, decimal_places=2)
    tax_rate = models.DecimalField(max_digits=6, decimal_places=2)
    tax_amount = models.DecimalField(max_digits=14, decimal_places=2)
    line_total = models.DecimalField(max_digits=14, decimal_places=2)


class PaymentEntry(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='payments')
    method = models.CharField(max_length=24)
    currency = models.CharField(max_length=8)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    exchange_rate_to_base = models.DecimalField(max_digits=14, decimal_places=6)
    base_amount = models.DecimalField(max_digits=14, decimal_places=2)
    reference = models.CharField(max_length=128, blank=True, null=True)
    paid_at = models.DateTimeField()


class RefundRecord(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    refund_number = models.CharField(max_length=64)
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='refunds')
    receipt_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='refunds')
    branch_id = models.CharField(max_length=64)
    customer_name = models.CharField(max_length=255)
    currency = models.CharField(max_length=8)
    refund_amount = models.DecimalField(max_digits=14, decimal_places=2)
    reason = models.TextField()
    processed_by = models.CharField(max_length=255)
    sync_status = models.CharField(max_length=24, default='SYNCHRONIZED')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

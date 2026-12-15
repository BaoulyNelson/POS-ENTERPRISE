from django.db import models

from apps.core.models import Organization


class ExchangeRate(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='exchange_rates')
    from_currency = models.CharField(max_length=8)
    to_currency = models.CharField(max_length=8)
    rate = models.DecimalField(max_digits=14, decimal_places=6)
    effective_from = models.DateTimeField()
    source = models.CharField(max_length=32, default='BRH_REFERENCE')
    updated_by = models.CharField(max_length=120)
    is_active = models.BooleanField(default=True)


class CashSession(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='cash_sessions')
    branch_id = models.CharField(max_length=64)
    branch_name = models.CharField(max_length=255)
    register_id = models.CharField(max_length=64)
    register_name = models.CharField(max_length=255)
    cashier_name = models.CharField(max_length=255)
    status = models.CharField(max_length=16, default='OPEN')
    opened_at = models.DateTimeField()
    closed_at = models.DateTimeField(blank=True, null=True)
    opening_balances = models.JSONField(default=dict)
    expected_balances = models.JSONField(default=dict)
    counted_balances = models.JSONField(blank=True, null=True)
    variance = models.JSONField(blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    reconciled_at = models.DateTimeField(blank=True, null=True)
    reconciled_by = models.CharField(max_length=255, blank=True, null=True)


class CashMovement(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='cash_movements')
    branch_id = models.CharField(max_length=64)
    session = models.ForeignKey(CashSession, on_delete=models.CASCADE, related_name='movements')
    register_name = models.CharField(max_length=255)
    type = models.CharField(max_length=24)
    currency = models.CharField(max_length=8)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    reason = models.TextField()
    performed_by = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class ExpenseRecord(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='expenses')
    branch_id = models.CharField(max_length=64)
    branch_name = models.CharField(max_length=255)
    reference = models.CharField(max_length=64)
    category = models.CharField(max_length=120)
    description = models.TextField()
    supplier_name = models.CharField(max_length=255, blank=True, null=True)
    document_ref = models.CharField(max_length=128, blank=True, null=True)
    rejection_reason = models.TextField(blank=True, null=True)
    currency = models.CharField(max_length=8)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    base_amount = models.DecimalField(max_digits=14, decimal_places=2)
    status = models.CharField(max_length=16, default='PENDING')
    recorded_by = models.CharField(max_length=255)
    expense_date = models.CharField(max_length=32)


class AccountingAccount(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='accounts')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    account_class = models.CharField(max_length=24)
    currency = models.CharField(max_length=8, default='HTG')
    balance = models.DecimalField(max_digits=16, decimal_places=2, default='0.00')
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


class AccountingPeriod(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='accounting_periods')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    start_date = models.CharField(max_length=16)
    end_date = models.CharField(max_length=16)
    status = models.CharField(max_length=16, default='OPEN')
    closed_by = models.CharField(max_length=255, blank=True, null=True)
    closed_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        unique_together = ('organization', 'code')
        ordering = ['-start_date']


class AccountingEntry(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    entry_number = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='accounting_entries')
    journal_code = models.CharField(max_length=24)
    reference = models.CharField(max_length=128)
    description = models.TextField()
    currency = models.CharField(max_length=8, default='HTG')
    total_debit = models.DecimalField(max_digits=16, decimal_places=2)
    total_credit = models.DecimalField(max_digits=16, decimal_places=2)
    status = models.CharField(max_length=16, default='POSTED')
    posted_at = models.DateTimeField()
    posted_by = models.CharField(max_length=255)


class AccountingEntryLine(models.Model):
    entry = models.ForeignKey(AccountingEntry, on_delete=models.CASCADE, related_name='lines')
    account_code = models.CharField(max_length=32)
    account_name = models.CharField(max_length=255)
    debit = models.DecimalField(max_digits=16, decimal_places=2, default='0.00')
    credit = models.DecimalField(max_digits=16, decimal_places=2, default='0.00')


class PaymentRecord(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='payment_records')
    sale_id = models.CharField(max_length=64, blank=True, null=True)
    receipt_number = models.CharField(max_length=64, blank=True, null=True)
    customer_id = models.CharField(max_length=64, blank=True, null=True)
    customer_name = models.CharField(max_length=255, blank=True, null=True)
    method = models.CharField(max_length=24)
    currency = models.CharField(max_length=8)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    base_amount = models.DecimalField(max_digits=14, decimal_places=2)
    base_currency = models.CharField(max_length=8)
    reference = models.CharField(max_length=128, blank=True, null=True)
    status = models.CharField(max_length=16, default='COMPLETED')
    reconciled_at = models.DateTimeField(blank=True, null=True)
    notes = models.TextField(blank=True, null=True)
    paid_at = models.DateTimeField()

    class Meta:
        ordering = ['-paid_at']


class PaymentMethodConfig(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='payment_method_configs')
    method = models.CharField(max_length=24)
    label = models.CharField(max_length=120)
    is_enabled = models.BooleanField(default=True)
    requires_reference = models.BooleanField(default=False)
    fee_percent = models.DecimalField(max_digits=6, decimal_places=2, default='0.00')
    supported_currencies = models.JSONField(default=list)

    class Meta:
        unique_together = ('organization', 'method')


from rest_framework import serializers

from apps.finance.models import (
    AccountingAccount,
    AccountingEntry,
    AccountingEntryLine,
    AccountingPeriod,
    CashMovement,
    CashSession,
    ExchangeRate,
    ExpenseRecord,
    PaymentMethodConfig,
    PaymentRecord,
)


class ExchangeRateSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    fromCurrency = serializers.CharField(source='from_currency')
    toCurrency = serializers.CharField(source='to_currency')
    effectiveFrom = serializers.DateTimeField(source='effective_from')
    updatedBy = serializers.CharField(source='updated_by')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = ExchangeRate
        fields = [
            'id', 'organizationId', 'fromCurrency', 'toCurrency', 'rate',
            'effectiveFrom', 'source', 'updatedBy', 'isActive',
        ]


class CashSessionSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    branchName = serializers.CharField(source='branch_name')
    registerId = serializers.CharField(source='register_id')
    registerName = serializers.CharField(source='register_name')
    cashierName = serializers.CharField(source='cashier_name')
    openedAt = serializers.DateTimeField(source='opened_at')
    closedAt = serializers.DateTimeField(source='closed_at', allow_null=True)
    openingBalances = serializers.JSONField(source='opening_balances')
    expectedBalances = serializers.JSONField(source='expected_balances')
    countedBalances = serializers.JSONField(source='counted_balances', allow_null=True)
    reconciledAt = serializers.DateTimeField(source='reconciled_at', allow_null=True)
    reconciledBy = serializers.CharField(source='reconciled_by', allow_null=True)

    class Meta:
        model = CashSession
        fields = [
            'id', 'organizationId', 'branchId', 'branchName', 'registerId',
            'registerName', 'cashierName', 'status', 'openedAt', 'closedAt',
            'openingBalances', 'expectedBalances', 'countedBalances', 'variance', 'notes',
            'reconciledAt', 'reconciledBy',
        ]


class CashMovementSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    sessionId = serializers.CharField(source='session_id')
    registerName = serializers.CharField(source='register_name')
    performedBy = serializers.CharField(source='performed_by')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = CashMovement
        fields = [
            'id', 'organizationId', 'branchId', 'sessionId', 'registerName',
            'type', 'currency', 'amount', 'reason', 'performedBy', 'createdAt',
        ]


class ExpenseRecordSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    branchName = serializers.CharField(source='branch_name')
    supplierName = serializers.CharField(source='supplier_name', allow_null=True)
    documentRef = serializers.CharField(source='document_ref', allow_null=True)
    rejectionReason = serializers.CharField(source='rejection_reason', allow_null=True)
    baseAmount = serializers.DecimalField(source='base_amount', max_digits=14, decimal_places=2)
    recordedBy = serializers.CharField(source='recorded_by')
    expenseDate = serializers.CharField(source='expense_date')

    class Meta:
        model = ExpenseRecord
        fields = [
            'id', 'organizationId', 'branchId', 'branchName', 'reference',
            'category', 'description', 'supplierName', 'documentRef', 'rejectionReason',
            'currency', 'amount', 'baseAmount', 'status', 'recordedBy', 'expenseDate',
        ]


class AccountingAccountSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    accountClass = serializers.CharField(source='account_class')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = AccountingAccount
        fields = ['id', 'organizationId', 'code', 'name', 'accountClass', 'currency', 'balance', 'isActive']


class AccountingPeriodSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    startDate = serializers.CharField(source='start_date')
    endDate = serializers.CharField(source='end_date')
    closedBy = serializers.CharField(source='closed_by', allow_null=True)
    closedAt = serializers.DateTimeField(source='closed_at', allow_null=True)

    class Meta:
        model = AccountingPeriod
        fields = ['id', 'organizationId', 'code', 'name', 'startDate', 'endDate', 'status', 'closedBy', 'closedAt']


class AccountingEntryLineSerializer(serializers.ModelSerializer):
    accountCode = serializers.CharField(source='account_code')
    accountName = serializers.CharField(source='account_name')

    class Meta:
        model = AccountingEntryLine
        fields = ['accountCode', 'accountName', 'debit', 'credit']


class AccountingEntrySerializer(serializers.ModelSerializer):
    entryNumber = serializers.CharField(source='entry_number')
    organizationId = serializers.CharField(source='organization_id')
    journalCode = serializers.CharField(source='journal_code')
    totalDebit = serializers.DecimalField(source='total_debit', max_digits=16, decimal_places=2)
    totalCredit = serializers.DecimalField(source='total_credit', max_digits=16, decimal_places=2)
    postedAt = serializers.DateTimeField(source='posted_at')
    postedBy = serializers.CharField(source='posted_by')
    lines = AccountingEntryLineSerializer(many=True, read_only=True)

    class Meta:
        model = AccountingEntry
        fields = [
            'id', 'entryNumber', 'organizationId', 'journalCode', 'reference',
            'description', 'currency', 'totalDebit', 'totalCredit', 'status',
            'postedAt', 'postedBy', 'lines',
        ]


class PaymentRecordSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    saleId = serializers.CharField(source='sale_id', allow_null=True)
    receiptNumber = serializers.CharField(source='receipt_number', allow_null=True)
    customerId = serializers.CharField(source='customer_id', allow_null=True)
    customerName = serializers.CharField(source='customer_name', allow_null=True)
    baseAmount = serializers.DecimalField(source='base_amount', max_digits=14, decimal_places=2)
    baseCurrency = serializers.CharField(source='base_currency')
    reconciledAt = serializers.DateTimeField(source='reconciled_at', allow_null=True)
    paidAt = serializers.DateTimeField(source='paid_at')

    class Meta:
        model = PaymentRecord
        fields = [
            'id', 'organizationId', 'saleId', 'receiptNumber', 'customerId', 'customerName',
            'method', 'currency', 'amount', 'baseAmount', 'baseCurrency', 'reference',
            'status', 'reconciledAt', 'notes', 'paidAt',
        ]


class PaymentMethodConfigSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    isEnabled = serializers.BooleanField(source='is_enabled')
    requiresReference = serializers.BooleanField(source='requires_reference')
    feePercent = serializers.DecimalField(source='fee_percent', max_digits=6, decimal_places=2)
    supportedCurrencies = serializers.JSONField(source='supported_currencies')

    class Meta:
        model = PaymentMethodConfig
        fields = [
            'id', 'organizationId', 'method', 'label', 'isEnabled',
            'requiresReference', 'feePercent', 'supportedCurrencies',
        ]


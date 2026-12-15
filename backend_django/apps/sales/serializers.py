from rest_framework import serializers

from apps.sales.models import Customer, CustomerPayment, PaymentEntry, RefundRecord, Sale, SaleItem


class CustomerSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    taxId = serializers.CharField(source='tax_id', allow_null=True)
    creditLimit = serializers.DecimalField(source='credit_limit', max_digits=14, decimal_places=2)
    currentBalance = serializers.DecimalField(source='current_balance', max_digits=14, decimal_places=2)
    loyaltyPoints = serializers.IntegerField(source='loyalty_points')
    lastPurchaseAt = serializers.DateTimeField(source='last_purchase_at', allow_null=True)
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Customer
        fields = [
            'id', 'organizationId', 'code', 'name', 'type', 'phone', 'email',
            'address', 'taxId', 'creditLimit', 'currentBalance', 'currency',
            'loyaltyPoints', 'lastPurchaseAt', 'notes', 'isActive',
        ]


class CustomerPaymentSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    customerId = serializers.CharField(source='customer_id')
    customerName = serializers.CharField(source='customer_name')
    paymentNumber = serializers.CharField(source='payment_number')
    amountInCustomerCurrency = serializers.DecimalField(source='amount_in_customer_currency', max_digits=14, decimal_places=2)
    recordedBy = serializers.CharField(source='recorded_by')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = CustomerPayment
        fields = [
            'id', 'organizationId', 'customerId', 'customerName', 'paymentNumber',
            'amount', 'currency', 'amountInCustomerCurrency', 'method',
            'reference', 'notes', 'recordedBy', 'createdAt',
        ]


class SaleItemSerializer(serializers.ModelSerializer):
    productId = serializers.CharField(source='product_id')
    variantId = serializers.CharField(source='variant_id', allow_null=True)
    unitPrice = serializers.DecimalField(source='unit_price', max_digits=14, decimal_places=2)
    discountPercent = serializers.DecimalField(source='discount_percent', max_digits=6, decimal_places=2)
    discountAmount = serializers.DecimalField(source='discount_amount', max_digits=14, decimal_places=2)
    taxRate = serializers.DecimalField(source='tax_rate', max_digits=6, decimal_places=2)
    taxAmount = serializers.DecimalField(source='tax_amount', max_digits=14, decimal_places=2)
    lineTotal = serializers.DecimalField(source='line_total', max_digits=14, decimal_places=2)

    class Meta:
        model = SaleItem
        fields = [
            'id', 'productId', 'variantId', 'sku', 'name', 'quantity',
            'unitPrice', 'discountPercent', 'discountAmount', 'taxRate',
            'taxAmount', 'lineTotal',
        ]


class PaymentEntrySerializer(serializers.ModelSerializer):
    exchangeRateToBase = serializers.DecimalField(source='exchange_rate_to_base', max_digits=14, decimal_places=6)
    baseAmount = serializers.DecimalField(source='base_amount', max_digits=14, decimal_places=2)
    paidAt = serializers.DateTimeField(source='paid_at')

    class Meta:
        model = PaymentEntry
        fields = ['id', 'method', 'currency', 'amount', 'exchangeRateToBase', 'baseAmount', 'reference', 'paidAt']


class SaleSerializer(serializers.ModelSerializer):
    idempotencyKey = serializers.CharField(source='idempotency_key')
    receiptNumber = serializers.CharField(source='receipt_number')
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    branchName = serializers.CharField(source='branch_name')
    registerId = serializers.CharField(source='register_id')
    registerName = serializers.CharField(source='register_name')
    cashierId = serializers.CharField(source='cashier_id')
    cashierName = serializers.CharField(source='cashier_name')
    customerId = serializers.CharField(source='customer_id', allow_null=True)
    customerName = serializers.CharField(source='customer_name')
    baseCurrency = serializers.CharField(source='base_currency')
    exchangeRate = serializers.DecimalField(source='exchange_rate', max_digits=14, decimal_places=6)
    totalDiscount = serializers.DecimalField(source='total_discount', max_digits=14, decimal_places=2)
    totalTax = serializers.DecimalField(source='total_tax', max_digits=14, decimal_places=2)
    grandTotal = serializers.DecimalField(source='grand_total', max_digits=14, decimal_places=2)
    baseGrandTotal = serializers.DecimalField(source='base_grand_total', max_digits=14, decimal_places=2)
    paidAmount = serializers.DecimalField(source='paid_amount', max_digits=14, decimal_places=2)
    changeDue = serializers.DecimalField(source='change_due', max_digits=14, decimal_places=2)
    syncStatus = serializers.CharField(source='sync_status')
    createdAt = serializers.DateTimeField(source='created_at')
    items = SaleItemSerializer(many=True, read_only=True)
    payments = PaymentEntrySerializer(many=True, read_only=True)

    class Meta:
        model = Sale
        fields = [
            'id', 'idempotencyKey', 'receiptNumber', 'organizationId', 'branchId',
            'branchName', 'registerId', 'registerName', 'cashierId', 'cashierName',
            'customerId', 'customerName', 'currency', 'baseCurrency', 'exchangeRate',
            'subtotal', 'totalDiscount', 'totalTax', 'grandTotal', 'baseGrandTotal',
            'paidAmount', 'changeDue', 'status', 'syncStatus', 'items', 'payments', 'createdAt',
        ]


class RefundRecordSerializer(serializers.ModelSerializer):
    refundNumber = serializers.CharField(source='refund_number')
    saleId = serializers.CharField(source='sale_id')
    receiptNumber = serializers.CharField(source='receipt_number')
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    customerName = serializers.CharField(source='customer_name')
    refundAmount = serializers.DecimalField(source='refund_amount', max_digits=14, decimal_places=2)
    processedBy = serializers.CharField(source='processed_by')
    syncStatus = serializers.CharField(source='sync_status')
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = RefundRecord
        fields = [
            'id', 'refundNumber', 'saleId', 'receiptNumber', 'organizationId',
            'branchId', 'customerName', 'currency', 'refundAmount', 'reason',
            'processedBy', 'syncStatus', 'createdAt',
        ]

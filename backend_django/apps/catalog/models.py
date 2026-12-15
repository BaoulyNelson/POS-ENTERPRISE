from django.db import models

from apps.core.models import Organization


class Category(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='categories')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    parent_id = models.CharField(max_length=64, blank=True, null=True)
    description = models.TextField(blank=True)
    image_url = models.TextField(blank=True, null=True)
    product_count = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


class Brand(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='brands')
    name = models.CharField(max_length=120)
    country = models.CharField(max_length=80, blank=True)
    description = models.TextField(blank=True)
    product_count = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)


class Product(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='products')
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name='products')
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name='products')
    unit_name = models.CharField(max_length=40, default='Unité')
    base_price = models.DecimalField(max_digits=14, decimal_places=2)
    cost_price = models.DecimalField(max_digits=14, decimal_places=2)
    tax_rate = models.DecimalField(max_digits=6, decimal_places=2, default='10.00')
    currency = models.CharField(max_length=8, default='HTG')
    min_stock = models.IntegerField(default=0)
    max_stock = models.IntegerField(default=100)
    track_batches = models.BooleanField(default=False)
    track_serials = models.BooleanField(default=False)
    image_url = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    version = models.IntegerField(default=1)

    class Meta:
        unique_together = ('organization', 'sku')


class ProductVariant(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='variants')
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True)
    label = models.CharField(max_length=120)
    price_delta = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    cost_price = models.DecimalField(max_digits=14, decimal_places=2)


class PriceList(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='price_lists')
    name = models.CharField(max_length=120)
    currency = models.CharField(max_length=8, default='HTG')
    target_segment = models.CharField(max_length=24, default='RETAIL')
    discount_rule = models.CharField(max_length=255)
    item_count = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)


class Promotion(models.Model):
    PROMO_TYPES = [
        ('PERCENTAGE', 'Percentage'),
        ('FIXED_AMOUNT', 'Fixed Amount'),
    ]
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='promotions')
    code = models.CharField(max_length=40)
    name = models.CharField(max_length=160)
    type = models.CharField(max_length=20, choices=PROMO_TYPES)
    value = models.DecimalField(max_digits=14, decimal_places=2)
    min_subtotal = models.DecimalField(max_digits=14, decimal_places=2, default='0.00')
    currency = models.CharField(max_length=8, default='HTG')
    valid_from = models.DateField()
    valid_to = models.DateField()
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')

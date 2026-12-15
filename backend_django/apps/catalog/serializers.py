from rest_framework import serializers

from apps.catalog.models import (
    Brand,
    Category,
    PriceList,
    Product,
    ProductVariant,
    Promotion,
)


class CategorySerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    parentId = serializers.CharField(source='parent_id', allow_null=True)
    imageUrl = serializers.CharField(source='image_url', allow_null=True)
    productCount = serializers.IntegerField(source='product_count')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Category
        fields = [
            'id', 'organizationId', 'code', 'name', 'parentId',
            'description', 'imageUrl', 'productCount', 'isActive',
        ]


class BrandSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    productCount = serializers.IntegerField(source='product_count')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Brand
        fields = ['id', 'organizationId', 'name', 'country', 'description', 'productCount', 'isActive']


class ProductVariantSerializer(serializers.ModelSerializer):
    priceDelta = serializers.DecimalField(source='price_delta', max_digits=14, decimal_places=2)
    costPrice = serializers.DecimalField(source='cost_price', max_digits=14, decimal_places=2)

    class Meta:
        model = ProductVariant
        fields = ['id', 'sku', 'barcode', 'label', 'priceDelta', 'costPrice']


class ProductSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    categoryId = serializers.CharField(source='category_id')
    categoryName = serializers.CharField(source='category.name', read_only=True)
    brandId = serializers.CharField(source='brand_id')
    brandName = serializers.CharField(source='brand.name', read_only=True)
    unitName = serializers.CharField(source='unit_name')
    basePrice = serializers.DecimalField(source='base_price', max_digits=14, decimal_places=2)
    costPrice = serializers.DecimalField(source='cost_price', max_digits=14, decimal_places=2)
    taxRate = serializers.DecimalField(source='tax_rate', max_digits=6, decimal_places=2)
    minStock = serializers.IntegerField(source='min_stock')
    maxStock = serializers.IntegerField(source='max_stock')
    trackBatches = serializers.BooleanField(source='track_batches')
    trackSerials = serializers.BooleanField(source='track_serials')
    imageUrl = serializers.CharField(source='image_url', allow_null=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Product
        fields = [
            'id', 'organizationId', 'sku', 'barcode', 'name', 'description',
            'categoryId', 'categoryName', 'brandId', 'brandName', 'unitName',
            'basePrice', 'costPrice', 'taxRate', 'currency', 'minStock', 'maxStock',
            'trackBatches', 'trackSerials', 'imageUrl', 'variants', 'isActive', 'version',
        ]


class PriceListSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    targetSegment = serializers.CharField(source='target_segment')
    discountRule = serializers.CharField(source='discount_rule')
    itemCount = serializers.IntegerField(source='item_count')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = PriceList
        fields = ['id', 'organizationId', 'name', 'currency', 'targetSegment', 'discountRule', 'itemCount', 'isActive']


class PromotionSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    minSubtotal = serializers.DecimalField(source='min_subtotal', max_digits=14, decimal_places=2)
    validFrom = serializers.DateField(source='valid_from')
    validTo = serializers.DateField(source='valid_to')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Promotion
        fields = [
            'id', 'organizationId', 'code', 'name', 'type', 'value',
            'minSubtotal', 'currency', 'validFrom', 'validTo', 'isActive',
        ]

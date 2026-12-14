from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.catalog.models import Brand, Category, PriceList, Product, Promotion
from apps.catalog.serializers import (
    BrandSerializer,
    CategorySerializer,
    PriceListSerializer,
    ProductSerializer,
    PromotionSerializer,
)
from apps.core.models import AuditLog, Warehouse, gen_id
from apps.core.money import fmt2, to_decimal
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.inventory.models import StockBalance


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def products_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = Product.objects.filter(organization=org).select_related('category', 'brand').prefetch_related('variants')
        return Response(ProductSerializer(qs, many=True).data)

    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))

    sku = str(data.get('sku', '')).strip()
    name = str(data.get('name', '')).strip()
    if not sku or not name:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'SKU et désignation requis.'}, status=status.HTTP_400_BAD_REQUEST)

    base_price = to_decimal(data.get('basePrice', '0'))
    cost_price = to_decimal(data.get('costPrice', '0'))
    tax_rate = to_decimal(data.get('taxRate', '0'))
    if base_price <= 0 or cost_price <= 0 or tax_rate < 0:
        return Response({'code': 'INVALID_PRICING', 'detail': 'Prix, coût ou taxe invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        min_stock = int(data.get('minStock', 0))
        max_stock = int(data.get('maxStock', 0))
        initial_stock = int(data.get('initialStock', 0))
    except (TypeError, ValueError):
        return Response({'code': 'INVALID_STOCK_RULES', 'detail': 'Quantités de stock invalides.'}, status=status.HTTP_400_BAD_REQUEST)

    if min_stock < 0 or max_stock < min_stock or initial_stock < 0:
        return Response({'code': 'INVALID_STOCK_RULES', 'detail': 'Seuils de stock incohérents.'}, status=status.HTTP_400_BAD_REQUEST)

    if Product.objects.filter(organization=org, sku__iexact=sku).exists():
        return Response({'code': 'DUPLICATE_SKU', 'detail': f'Le SKU "{sku}" existe déjà.'}, status=status.HTTP_409_CONFLICT)

    category = Category.objects.filter(id=data.get('categoryId'), organization=org).first()
    brand = Brand.objects.filter(id=data.get('brandId'), organization=org).first()
    if not category or not brand:
        return Response({'code': 'TENANT_ERROR', 'detail': 'Catégorie ou marque invalide dans cette société.'}, status=status.HTTP_400_BAD_REQUEST)

    warehouse = Warehouse.objects.filter(id=data.get('warehouseId'), organization=org).first() or Warehouse.objects.filter(organization=org).first()

    with transaction.atomic():
        product = Product.objects.create(
            id=gen_id('prod'),
            organization=org,
            sku=sku,
            barcode=str(data.get('barcode', '')).strip(),
            name=name,
            description=str(data.get('description', '')).strip(),
            category=category,
            brand=brand,
            unit_name=str(data.get('unitName', 'Unité')).strip(),
            base_price=fmt2(base_price),
            cost_price=fmt2(cost_price),
            tax_rate=fmt2(tax_rate),
            currency=org.base_currency,
            min_stock=min_stock,
            max_stock=max_stock,
        )
        if warehouse:
            StockBalance.objects.create(
                id=gen_id('sb'),
                organization=org,
                branch=warehouse.branch,
                warehouse=warehouse,
                product=product,
                quantity_on_hand=initial_stock,
                quantity_reserved=0,
                quantity_available=initial_stock,
            )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{product.id[:12]}',
            organization=org,
            branch_id=request.headers.get('X-Branch-ID') or '',
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='PRODUCT_CREATED',
            entity='Product',
            entity_id=product.sku,
            new_state=f'{product.name} ({product.base_price} {product.currency})',
        )

    return Response(ProductSerializer(product).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def categories_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(CategorySerializer(Category.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    cat = Category.objects.create(
        id=gen_id('cat'),
        organization=org,
        code=str(request.data.get('code', '')).strip().upper(),
        name=str(request.data.get('name', '')).strip(),
        parent_id=request.data.get('parentId'),
    )
    return Response(CategorySerializer(cat).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def brands_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(BrandSerializer(Brand.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    brand = Brand.objects.create(
        id=gen_id('brd'),
        organization=org,
        name=str(request.data.get('name', '')).strip(),
        country=str(request.data.get('country', '')).strip(),
    )
    return Response(BrandSerializer(brand).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([require_permission('catalog.view')])
def list_price_lists(request):
    org = get_scoped_organization(request)
    return Response(PriceListSerializer(PriceList.objects.filter(organization=org), many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def promotions_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(PromotionSerializer(Promotion.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'pricing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission pricing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    promo = Promotion.objects.create(
        id=gen_id('prm'),
        organization=org,
        code=str(request.data.get('code', '')).strip().upper(),
        name=str(request.data.get('name', '')).strip(),
        type=request.data.get('type', 'PERCENTAGE'),
        value=fmt2(request.data.get('value', '0')),
        min_subtotal=fmt2(request.data.get('minSubtotal', '0')),
        currency=request.data.get('currency', org.base_currency),
        valid_from=request.data['validFrom'],
        valid_to=request.data['validTo'],
        is_active=bool(request.data.get('isActive', True)),
    )
    return Response(PromotionSerializer(promo).data, status=status.HTTP_201_CREATED)

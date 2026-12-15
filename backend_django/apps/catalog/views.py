import re
from decimal import Decimal
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.catalog.models import Brand, Category, PriceList, Product, ProductVariant, Promotion
from apps.catalog.serializers import (
    BrandSerializer,
    CategorySerializer,
    PriceListSerializer,
    ProductSerializer,
    ProductVariantSerializer,
    PromotionSerializer,
)
from apps.core.models import AuditLog, Warehouse, gen_id
from apps.core.money import fmt2, to_decimal
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.inventory.models import StockBalance
from apps.sales.models import SaleItem

_SAFE_DATA_URL_RE = re.compile(r'^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$')


def _is_valid_image_url(raw: str | None) -> bool:
    if not raw or not str(raw).strip():
        return True
    val = str(raw).strip()
    if val.startswith('/') or val.startswith('http://') or val.startswith('https://'):
        return len(val) <= 1024
    if _SAFE_DATA_URL_RE.match(val):
        return len(val) <= 2_000_000
    return False


def _recompute_counts(org) -> None:
    for cat in Category.objects.filter(organization=org):
        cat.product_count = Product.objects.filter(organization=org, category=cat, is_active=True).count()
        cat.save(update_fields=['product_count'])
    for brd in Brand.objects.filter(organization=org):
        brd.product_count = Product.objects.filter(organization=org, brand=brd, is_active=True).count()
        brd.save(update_fields=['product_count'])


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

    image_url = data.get('imageUrl')
    if not _is_valid_image_url(image_url):
        return Response({'code': 'INVALID_IMAGE', 'detail': 'Image produit invalide.'}, status=status.HTTP_400_BAD_REQUEST)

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
            image_url=str(image_url).strip() if image_url else None,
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
        _recompute_counts(org)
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


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([require_permission('catalog.view')])
def product_detail(request, pk: str):
    org = get_scoped_organization(request)
    product = Product.objects.filter(id=pk, organization=org).select_related('category', 'brand').prefetch_related('variants').first()
    if not product:
        return Response({'code': 'NOT_FOUND', 'detail': 'Produit introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        return Response(ProductSerializer(product).data)

    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    if request.method == 'DELETE':
        has_sales = SaleItem.objects.filter(product_id=product.id).exists()
        with transaction.atomic():
            if has_sales:
                product.is_active = False
                product.version += 1
                product.save(update_fields=['is_active', 'version'])
                _recompute_counts(org)
                AuditLog.objects.create(
                    id=gen_id('aud'),
                    correlation_id=f'corr-{product.id[:12]}',
                    organization=org,
                    branch_id=request.headers.get('X-Branch-ID') or '',
                    device_id='BO-ADMIN',
                    user_id=request.user.id,
                    user_name=request.user.full_name,
                    action='PRODUCT_ARCHIVED',
                    entity='Product',
                    entity_id=product.sku,
                    new_state='is_active=False',
                )
                return Response(ProductSerializer(product).data)
            sku_code = product.sku
            product.delete()
            _recompute_counts(org)
            AuditLog.objects.create(
                id=gen_id('aud'),
                correlation_id=f'corr-{pk[:12]}',
                organization=org,
                branch_id=request.headers.get('X-Branch-ID') or '',
                device_id='BO-ADMIN',
                user_id=request.user.id,
                user_name=request.user.full_name,
                action='PRODUCT_DELETED',
                entity='Product',
                entity_id=sku_code,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    data = request.data
    next_sku = str(data.get('sku', product.sku)).strip()
    next_name = str(data.get('name', product.name)).strip()
    if len(next_sku) < 2 or len(next_name) < 2:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'SKU et désignation requis.'}, status=status.HTTP_400_BAD_REQUEST)

    if Product.objects.filter(organization=org, sku__iexact=next_sku).exclude(id=product.id).exists():
        return Response({'code': 'DUPLICATE_SKU', 'detail': f'Le SKU "{next_sku}" est déjà utilisé.'}, status=status.HTTP_409_CONFLICT)

    base_price = to_decimal(data.get('basePrice', product.base_price))
    cost_price = to_decimal(data.get('costPrice', product.cost_price))
    tax_rate = to_decimal(data.get('taxRate', product.tax_rate))
    if base_price <= 0 or cost_price <= 0 or tax_rate < 0:
        return Response({'code': 'INVALID_PRICING', 'detail': 'Prix, coût ou taxe invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        min_stock = int(data.get('minStock', product.min_stock))
        max_stock = int(data.get('maxStock', product.max_stock))
    except (TypeError, ValueError):
        return Response({'code': 'INVALID_STOCK_RULES', 'detail': 'Seuils de stock invalides.'}, status=status.HTTP_400_BAD_REQUEST)
    if min_stock < 0 or max_stock < min_stock:
        return Response({'code': 'INVALID_STOCK_RULES', 'detail': 'Seuils de stock incohérents.'}, status=status.HTTP_400_BAD_REQUEST)

    if 'imageUrl' in data and not _is_valid_image_url(data.get('imageUrl')):
        return Response({'code': 'INVALID_IMAGE', 'detail': 'Image produit invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    cat = Category.objects.filter(id=data.get('categoryId', product.category_id), organization=org).first()
    brand = Brand.objects.filter(id=data.get('brandId', product.brand_id), organization=org).first()
    if not cat or not brand:
        return Response({'code': 'TENANT_ERROR', 'detail': 'Catégorie ou marque invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    prev = f'{product.name} · {product.base_price} {product.currency} · active={product.is_active}'
    with transaction.atomic():
        product.sku = next_sku
        product.barcode = str(data.get('barcode', product.barcode)).strip()
        product.name = next_name
        product.description = str(data.get('description', product.description)).strip()
        product.category = cat
        product.brand = brand
        product.unit_name = str(data.get('unitName', product.unit_name)).strip() or 'Unité'
        product.base_price = fmt2(base_price)
        product.cost_price = fmt2(cost_price)
        product.tax_rate = fmt2(tax_rate)
        product.min_stock = min_stock
        product.max_stock = max_stock
        if 'imageUrl' in data:
            product.image_url = str(data.get('imageUrl') or '').strip() or None
        if 'isActive' in data:
            product.is_active = bool(data.get('isActive'))
        product.version += 1
        product.save()
        _recompute_counts(org)
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{product.id[:12]}',
            organization=org,
            branch_id=request.headers.get('X-Branch-ID') or '',
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='PRODUCT_UPDATED',
            entity='Product',
            entity_id=product.sku,
            previous_state=prev,
            new_state=f'{product.name} · {product.base_price} {product.currency} · active={product.is_active}',
        )

    return Response(ProductSerializer(product).data)


@api_view(['POST'])
@permission_classes([require_permission('catalog.manage')])
def product_duplicate(request, pk: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    source = Product.objects.filter(id=pk, organization=org).select_related('category', 'brand').first()
    if not source:
        return Response({'code': 'NOT_FOUND', 'detail': 'Produit source introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    suffix = 1
    candidate_sku = f'{source.sku}-CPY'
    while Product.objects.filter(organization=org, sku__iexact=candidate_sku).exists():
        suffix += 1
        candidate_sku = f'{source.sku}-CPY{suffix}'

    wh = Warehouse.objects.filter(organization=org).first()
    with transaction.atomic():
        copy = Product.objects.create(
            id=gen_id('prod'),
            organization=org,
            sku=candidate_sku,
            barcode='',
            name=f'{source.name} (Copie)',
            description=source.description,
            category=source.category,
            brand=source.brand,
            unit_name=source.unit_name,
            base_price=source.base_price,
            cost_price=source.cost_price,
            tax_rate=source.tax_rate,
            currency=source.currency,
            min_stock=source.min_stock,
            max_stock=source.max_stock,
            image_url=source.image_url,
            is_active=True,
            version=1,
        )
        if wh:
            StockBalance.objects.create(
                id=gen_id('sb'),
                organization=org,
                branch=wh.branch,
                warehouse=wh,
                product=copy,
                quantity_on_hand=0,
                quantity_reserved=0,
                quantity_available=0,
            )
        _recompute_counts(org)
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{copy.id[:12]}',
            organization=org,
            branch_id=request.headers.get('X-Branch-ID') or '',
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='PRODUCT_DUPLICATED',
            entity='Product',
            entity_id=copy.sku,
            previous_state=source.sku,
            new_state=copy.name,
        )
    return Response(ProductSerializer(copy).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('catalog.manage')])
def product_variants(request, pk: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    product = Product.objects.filter(id=pk, organization=org).first()
    if not product:
        return Response({'code': 'NOT_FOUND', 'detail': 'Produit parent introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    sku = str(request.data.get('sku', '')).strip()
    label = str(request.data.get('label', '')).strip()
    if not sku or not label:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'SKU et libellé variante requis.'}, status=status.HTTP_400_BAD_REQUEST)

    price_delta = to_decimal(request.data.get('priceDelta', '0'))
    cost_price = to_decimal(request.data.get('costPrice', '0'))
    if cost_price <= 0:
        return Response({'code': 'INVALID_PRICING', 'detail': 'Coût d’achat variante invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    if ProductVariant.objects.filter(product__organization=org, sku__iexact=sku).exists():
        return Response({'code': 'DUPLICATE_SKU', 'detail': f'SKU variante "{sku}" déjà utilisé.'}, status=status.HTTP_409_CONFLICT)

    with transaction.atomic():
        variant = ProductVariant.objects.create(
            id=gen_id('var'),
            product=product,
            sku=sku,
            barcode=str(request.data.get('barcode', '')).strip(),
            label=label,
            price_delta=fmt2(price_delta),
            cost_price=fmt2(cost_price),
        )
        product.version += 1
        product.save(update_fields=['version'])
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-{variant.id[:12]}',
            organization=org,
            branch_id=request.headers.get('X-Branch-ID') or '',
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='VARIANT_CREATED',
            entity='ProductVariant',
            entity_id=variant.sku,
            new_state=f'{product.name} · {variant.label}',
        )
    return Response(ProductVariantSerializer(variant).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([require_permission('catalog.manage')])
def product_variant_detail(request, pk: str, variant_pk: str):
    org = get_scoped_organization(request)
    product = Product.objects.filter(id=pk, organization=org).first()
    if not product:
        return Response({'code': 'NOT_FOUND', 'detail': 'Produit introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    variant = ProductVariant.objects.filter(id=variant_pk, product=product).first()
    if not variant:
        return Response({'code': 'NOT_FOUND', 'detail': 'Variante introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        if SaleItem.objects.filter(variant_id=variant.id).exists():
            return Response(
                {'code': 'DEPENDENCY_EXISTS', 'detail': 'Variante utilisée dans des ventes historiques.'},
                status=status.HTTP_409_CONFLICT,
            )
        sku = variant.sku
        with transaction.atomic():
            variant.delete()
            product.version += 1
            product.save(update_fields=['version'])
            AuditLog.objects.create(
                id=gen_id('aud'),
                correlation_id=f'corr-{variant_pk[:12]}',
                organization=org,
                branch_id=request.headers.get('X-Branch-ID') or '',
                device_id='BO-ADMIN',
                user_id=request.user.id,
                user_name=request.user.full_name,
                action='VARIANT_DELETED',
                entity='ProductVariant',
                entity_id=sku,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    sku = str(request.data.get('sku', variant.sku)).strip()
    label = str(request.data.get('label', variant.label)).strip()
    if not sku or not label:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'SKU et libellé requis.'}, status=status.HTTP_400_BAD_REQUEST)
    cost_price = to_decimal(request.data.get('costPrice', variant.cost_price))
    if cost_price <= 0:
        return Response({'code': 'INVALID_PRICING', 'detail': 'Coût invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        variant.sku = sku
        variant.barcode = str(request.data.get('barcode', variant.barcode)).strip()
        variant.label = label
        variant.price_delta = fmt2(request.data.get('priceDelta', variant.price_delta))
        variant.cost_price = fmt2(cost_price)
        variant.save()
        product.version += 1
        product.save(update_fields=['version'])
    return Response(ProductVariantSerializer(variant).data)


@api_view(['POST'])
@permission_classes([require_permission('catalog.manage')])
def products_bulk(request):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    ids = request.data.get('productIds') or []
    action = request.data.get('action')
    if not ids:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Aucun produit sélectionné.'}, status=status.HTTP_400_BAD_REQUEST)

    qs = Product.objects.filter(organization=org, id__in=ids)
    updated_count = 0
    with transaction.atomic():
        if action == 'ACTIVATE':
            updated_count = qs.update(is_active=True)
        elif action == 'ARCHIVE':
            updated_count = qs.update(is_active=False)
        elif action == 'SET_CATEGORY':
            cat = Category.objects.filter(id=request.data.get('categoryId'), organization=org).first()
            if not cat:
                return Response({'code': 'NOT_FOUND', 'detail': 'Catégorie introuvable.'}, status=status.HTTP_404_NOT_FOUND)
            updated_count = qs.update(category=cat)
        elif action == 'ADJUST_PRICE_PCT':
            pct = to_decimal(request.data.get('pricePercent', '0'))
            if pct <= Decimal('-90') or pct > Decimal('500'):
                return Response({'code': 'INVALID_PRICING', 'detail': 'Variation tarifaire hors plage (-89% à +500%).'}, status=status.HTTP_400_BAD_REQUEST)
            mult = Decimal('1') + (pct / Decimal('100'))
            for p in qs:
                p.base_price = fmt2(to_decimal(p.base_price) * mult)
                p.version += 1
                p.save(update_fields=['base_price', 'version'])
                updated_count += 1
        else:
            return Response({'code': 'INVALID_ACTION', 'detail': 'Action groupée inconnue.'}, status=status.HTTP_400_BAD_REQUEST)
        _recompute_counts(org)
    return Response({'updatedCount': updated_count})


@api_view(['POST'])
@permission_classes([require_permission('catalog.manage')])
def products_import(request):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    rows = request.data.get('rows') or []
    default_cat = Category.objects.filter(organization=org).first()
    default_brand = Brand.objects.filter(organization=org).first()
    default_wh = Warehouse.objects.filter(organization=org).first()
    if not default_cat or not default_brand:
        return Response({'code': 'CONFIG_ERROR', 'detail': 'Catégorie et marque requises avant import.'}, status=status.HTTP_400_BAD_REQUEST)

    imported = 0
    errors = []
    with transaction.atomic():
        for idx, raw in enumerate(rows):
            row_num = idx + 2
            sku = str(raw.get('sku', '')).strip()
            name = str(raw.get('name', '')).strip()
            if not sku or not name:
                errors.append({'row': row_num, 'reason': 'SKU et nom requis.'})
                continue
            bp = to_decimal(raw.get('basePrice', '0'))
            cp = to_decimal(raw.get('costPrice', '0'))
            if bp <= 0 or cp <= 0:
                errors.append({'row': row_num, 'reason': f'Prix ou coût invalide pour {sku}.'})
                continue
            if Product.objects.filter(organization=org, sku__iexact=sku).exists():
                errors.append({'row': row_num, 'reason': f'SKU en doublon : {sku}.'})
                continue
            cat = Category.objects.filter(organization=org, code__iexact=str(raw.get('categoryCode', '')).strip()).first() or default_cat
            brd = Brand.objects.filter(organization=org, name__iexact=str(raw.get('brandName', '')).strip()).first() or default_brand
            prod = Product.objects.create(
                id=gen_id('prod'),
                organization=org,
                sku=sku,
                barcode=str(raw.get('barcode', '')).strip(),
                name=name,
                description=str(raw.get('description', '')).strip(),
                category=cat,
                brand=brd,
                unit_name=str(raw.get('unitName', 'Unité')).strip() or 'Unité',
                base_price=fmt2(bp),
                cost_price=fmt2(cp),
                tax_rate=fmt2(raw.get('taxRate', org.default_tax_rate)),
                currency=org.base_currency,
                min_stock=max(0, int(raw.get('minStock') or 5)),
                max_stock=max(5, int(raw.get('maxStock') or 100)),
            )
            if default_wh:
                init_qty = max(0, int(raw.get('initialStock') or 0))
                StockBalance.objects.create(
                    id=gen_id('sb'),
                    organization=org,
                    branch=default_wh.branch,
                    warehouse=default_wh,
                    product=prod,
                    quantity_on_hand=init_qty,
                    quantity_reserved=0,
                    quantity_available=init_qty,
                )
            imported += 1
        _recompute_counts(org)
    return Response({'totalRows': len(rows), 'importedCount': imported, 'errors': errors})


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def categories_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(CategorySerializer(Category.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    code = str(request.data.get('code', '')).strip().upper()
    name = str(request.data.get('name', '')).strip()
    if not code or not name:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code et nom de catégorie requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if Category.objects.filter(organization=org, code__iexact=code).exists():
        return Response({'code': 'DUPLICATE_CATEGORY', 'detail': f'Catégorie {code} déjà existante.'}, status=status.HTTP_409_CONFLICT)
    image_url = request.data.get('imageUrl')
    if not _is_valid_image_url(image_url):
        return Response({'code': 'INVALID_IMAGE', 'detail': 'Image catégorie invalide.'}, status=status.HTTP_400_BAD_REQUEST)
    cat = Category.objects.create(
        id=gen_id('cat'),
        organization=org,
        code=code,
        name=name,
        parent_id=request.data.get('parentId') or None,
        description=str(request.data.get('description', '')).strip(),
        image_url=str(image_url).strip() if image_url else None,
        is_active=True,
    )
    return Response(CategorySerializer(cat).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([require_permission('catalog.manage')])
def category_detail(request, pk: str):
    org = get_scoped_organization(request)
    cat = Category.objects.filter(id=pk, organization=org).first()
    if not cat:
        return Response({'code': 'NOT_FOUND', 'detail': 'Catégorie introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        archive_only = request.query_params.get('archive') == '1'
        if archive_only:
            cat.is_active = not cat.is_active
            cat.save(update_fields=['is_active'])
            return Response(CategorySerializer(cat).data)
        if Product.objects.filter(organization=org, category=cat).exists() or Category.objects.filter(organization=org, parent_id=cat.id).exists():
            return Response(
                {'code': 'DEPENDENCY_EXISTS', 'detail': 'Catégorie utilisée par des produits ou sous-catégories.'},
                status=status.HTTP_409_CONFLICT,
            )
        cat.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    code = str(request.data.get('code', cat.code)).strip().upper()
    name = str(request.data.get('name', cat.name)).strip()
    if not code or not name:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code et nom requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if request.data.get('parentId') == cat.id:
        return Response({'code': 'INVALID_HIERARCHY', 'detail': 'Hiérarchie circulaire interdite.'}, status=status.HTTP_400_BAD_REQUEST)
    if 'imageUrl' in request.data and not _is_valid_image_url(request.data.get('imageUrl')):
        return Response({'code': 'INVALID_IMAGE', 'detail': 'Image invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    cat.code = code
    cat.name = name
    if 'parentId' in request.data:
        cat.parent_id = request.data.get('parentId') or None
    if 'description' in request.data:
        cat.description = str(request.data.get('description') or '').strip()
    if 'imageUrl' in request.data:
        cat.image_url = str(request.data.get('imageUrl') or '').strip() or None
    if 'isActive' in request.data:
        cat.is_active = bool(request.data.get('isActive'))
    cat.save()
    return Response(CategorySerializer(cat).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('catalog.view')])
def brands_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(BrandSerializer(Brand.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'catalog.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission catalog.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    name = str(request.data.get('name', '')).strip()
    country = str(request.data.get('country', '')).strip()
    if not name or not country:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom et pays requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if Brand.objects.filter(organization=org, name__iexact=name).exists():
        return Response({'code': 'DUPLICATE_BRAND', 'detail': f'Marque "{name}" déjà existante.'}, status=status.HTTP_409_CONFLICT)
    brand = Brand.objects.create(
        id=gen_id('brd'),
        organization=org,
        name=name,
        country=country,
        description=str(request.data.get('description', '')).strip(),
        is_active=True,
    )
    return Response(BrandSerializer(brand).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes([require_permission('catalog.manage')])
def brand_detail(request, pk: str):
    org = get_scoped_organization(request)
    brand = Brand.objects.filter(id=pk, organization=org).first()
    if not brand:
        return Response({'code': 'NOT_FOUND', 'detail': 'Marque introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        archive_only = request.query_params.get('archive') == '1'
        if archive_only:
            brand.is_active = not brand.is_active
            brand.save(update_fields=['is_active'])
            return Response(BrandSerializer(brand).data)
        if Product.objects.filter(organization=org, brand=brand).exists():
            return Response({'code': 'DEPENDENCY_EXISTS', 'detail': 'Marque rattachée à des produits.'}, status=status.HTTP_409_CONFLICT)
        brand.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    name = str(request.data.get('name', brand.name)).strip()
    country = str(request.data.get('country', brand.country)).strip()
    if not name or not country:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom et pays requis.'}, status=status.HTTP_400_BAD_REQUEST)
    brand.name = name
    brand.country = country
    if 'description' in request.data:
        brand.description = str(request.data.get('description') or '').strip()
    if 'isActive' in request.data:
        brand.is_active = bool(request.data.get('isActive'))
    brand.save()
    return Response(BrandSerializer(brand).data)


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
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    promo_type = str(data.get('type', 'PERCENTAGE')).strip().upper()
    val = to_decimal(data.get('value', '0'))
    min_sub = to_decimal(data.get('minSubtotal', '0'))
    valid_from = str(data.get('validFrom') or '').strip()
    valid_to = str(data.get('validTo') or '').strip()
    if not code or not name or val <= 0 or min_sub < 0 or not valid_from or not valid_to:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code, nom, valeur positive et dates requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if promo_type not in ('PERCENTAGE', 'FIXED_AMOUNT'):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Type de promotion invalide.'}, status=status.HTTP_400_BAD_REQUEST)
    if promo_type == 'PERCENTAGE' and val > Decimal('90'):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Une remise en pourcentage ne peut dépasser 90%.'}, status=status.HTTP_400_BAD_REQUEST)
    if valid_to < valid_from:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'La date de fin doit être postérieure à la date de début.'}, status=status.HTTP_400_BAD_REQUEST)
    if Promotion.objects.filter(organization=org, code__iexact=code).exists():
        return Response({'code': 'DUPLICATE_PROMO', 'detail': f'Le code promo "{code}" existe déjà.'}, status=status.HTTP_409_CONFLICT)

    promo = Promotion.objects.create(
        id=gen_id('prm'),
        organization=org,
        code=code,
        name=name,
        type=promo_type,
        value=fmt2(val),
        min_subtotal=fmt2(min_sub),
        currency=str(data.get('currency') or org.base_currency).strip().upper(),
        valid_from=valid_from,
        valid_to=valid_to,
        is_active=bool(data.get('isActive', True)),
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-prm-{promo.id[:8]}',
        organization=org,
        branch_id=request.headers.get('X-Branch-ID') or '',
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='PROMOTION_CREATED',
        entity='Promotion',
        entity_id=promo.code,
        new_state=f'{promo.name} ({promo.value})',
    )
    return Response(PromotionSerializer(promo).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([require_permission('catalog.view')])
def promotion_detail(request, pk: str):
    org = get_scoped_organization(request)
    promo = Promotion.objects.filter(id=pk, organization=org).first()
    if not promo:
        return Response({'code': 'NOT_FOUND', 'detail': 'Promotion introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(PromotionSerializer(promo).data)
    if not has_app_permission(request.user, 'pricing.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission pricing.manage requise.'}, status=status.HTTP_403_FORBIDDEN)

    if request.method == 'DELETE':
        promo.is_active = False
        promo.save(update_fields=['is_active'])
        return Response(PromotionSerializer(promo).data)

    data = request.data
    if 'code' in data:
        next_code = str(data['code']).strip().upper()
        if not next_code:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code promo requis.'}, status=status.HTTP_400_BAD_REQUEST)
        if Promotion.objects.filter(organization=org, code__iexact=next_code).exclude(id=promo.id).exists():
            return Response({'code': 'DUPLICATE_PROMO', 'detail': f'Le code promo "{next_code}" existe déjà.'}, status=status.HTTP_409_CONFLICT)
        promo.code = next_code
    if 'name' in data:
        next_name = str(data['name']).strip()
        if not next_name:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom de campagne requis.'}, status=status.HTTP_400_BAD_REQUEST)
        promo.name = next_name
    if 'type' in data:
        p_type = str(data['type']).strip().upper()
        if p_type not in ('PERCENTAGE', 'FIXED_AMOUNT'):
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Type invalide.'}, status=status.HTTP_400_BAD_REQUEST)
        promo.type = p_type
    if 'value' in data:
        val = to_decimal(data['value'])
        if val <= 0 or (promo.type == 'PERCENTAGE' and val > Decimal('90')):
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Valeur de promotion invalide.'}, status=status.HTTP_400_BAD_REQUEST)
        promo.value = fmt2(val)
    if 'minSubtotal' in data:
        ms = to_decimal(data['minSubtotal'])
        if ms < 0:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Sous-total minimum invalide.'}, status=status.HTTP_400_BAD_REQUEST)
        promo.min_subtotal = fmt2(ms)
    if 'validFrom' in data:
        promo.valid_from = str(data['validFrom']).strip()
    if 'validTo' in data:
        promo.valid_to = str(data['validTo']).strip()
    if str(promo.valid_to) < str(promo.valid_from):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'La date de fin doit être postérieure à la date de début.'}, status=status.HTTP_400_BAD_REQUEST)
    if 'isActive' in data:
        promo.is_active = bool(data['isActive'])
    promo.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-prm-{promo.id[:8]}',
        organization=org,
        branch_id=request.headers.get('X-Branch-ID') or '',
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='PROMOTION_UPDATED',
        entity='Promotion',
        entity_id=promo.code,
        new_state=f'{promo.name} · active={promo.is_active}',
    )
    return Response(PromotionSerializer(promo).data)


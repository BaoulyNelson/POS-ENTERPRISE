from decimal import Decimal
from django.db import models, transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.models import (
    AppNotification,
    AuditLog,
    Branch,
    CashRegister,
    Device,
    Organization,
    Warehouse,
    gen_id,
)
from apps.core.permissions import has_app_permission, require_permission
from apps.core.serializers import (
    AppNotificationSerializer,
    AuditLogSerializer,
    BranchSerializer,
    CashRegisterSerializer,
    DeviceSerializer,
    OrganizationSerializer,
    WarehouseSerializer,
)
from apps.catalog.models import Brand, Category
from apps.core.tenancy import get_scoped_organization
from apps.finance.models import AccountingAccount, ExchangeRate


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def list_organizations(request):
    if request.method == 'GET':
        if getattr(request.user, 'role_code', '') == 'SUPER_ADMIN':
            qs = Organization.objects.filter(is_active=True)
        else:
            qs = Organization.objects.filter(id=request.user.organization_id, is_active=True)
        return Response(OrganizationSerializer(qs, many=True).data)

    if not (
        getattr(request.user, 'role_code', '') == 'SUPER_ADMIN'
        or has_app_permission(request.user, 'settings.manage')
    ):
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Permission settings.manage requise pour créer une entreprise.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    data = request.data
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    legal_name = str(data.get('legalName') or name).strip()
    base_currency = str(data.get('baseCurrency') or 'HTG').strip().upper()
    if not code or not name:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Code et nom de l’entreprise requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if base_currency not in ('HTG', 'USD', 'EUR', 'DOP'):
        return Response(
            {'code': 'INVALID_CURRENCY', 'detail': 'Devise de base invalide.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if Organization.objects.filter(code__iexact=code).exists():
        return Response(
            {'code': 'DUPLICATE_CODE', 'detail': f'Le code entreprise "{code}" existe déjà.'},
            status=status.HTTP_409_CONFLICT,
        )

    try:
        default_tax_rate = Decimal(str(data.get('defaultTaxRate', '10.00')))
    except Exception:
        return Response({'code': 'INVALID_TAX', 'detail': 'Taux de taxe invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        org = Organization.objects.create(
            id=gen_id('org'),
            code=code,
            name=name,
            legal_name=legal_name,
            tax_id=str(data.get('taxId', '')).strip(),
            base_currency=base_currency,
            supported_currencies=data.get('supportedCurrencies') or ['HTG', 'USD', 'EUR', 'DOP'],
            timezone=str(data.get('timezone') or 'America/Port-au-Prince'),
            country=str(data.get('country') or 'HT').strip().upper()[:8],
            default_tax_rate=default_tax_rate,
            address=str(data.get('address', '')).strip(),
            phone=str(data.get('phone', '')).strip(),
            email=str(data.get('email', '')).strip(),
            is_active=True,
        )
        branch = Branch.objects.create(
            id=gen_id('br'),
            organization=org,
            code=f'{code[:4]}-HQ',
            name=str(data.get('initialBranchName') or f'{name} — Siège').strip(),
            city=str(data.get('initialBranchCity') or 'Port-au-Prince').strip(),
            address=org.address,
            phone=org.phone,
            manager_name=request.user.full_name,
            is_main=True,
            is_active=True,
        )
        Warehouse.objects.create(
            id=gen_id('wh'),
            organization=org,
            branch=branch,
            code=f'{code[:4]}-WH1',
            name=f'Surface de vente — {branch.city}',
            type='RETAIL_FLOOR',
            is_active=True,
        )
        reg = CashRegister.objects.create(
            id=gen_id('reg'),
            organization=org,
            branch=branch,
            code=f'{code[:4]}-C01',
            name='Caisse 01 — Comptoir Principal',
            status='CLOSED',
            device_id=f'POS-{code[:4]}-01',
        )
        Device.objects.create(
            id=gen_id('dev'),
            organization=org,
            branch=branch,
            code=f'POS-{code[:4]}-01',
            name='Terminal Principal #1',
            type='POS_TERMINAL',
            os_version='Android 14 POS',
            last_heartbeat_at=timezone.now(),
            sync_cursor=1,
            status='ONLINE',
        )
        Category.objects.create(
            id=gen_id('cat'),
            organization=org,
            code='GEN',
            name='Général',
            product_count=0,
        )
        Brand.objects.create(
            id=gen_id('brd'),
            organization=org,
            name=org.name,
            country=org.country,
            product_count=0,
        )
        now_dt = timezone.now()
        for from_cur, rate_val in [('USD', '132.500000'), ('EUR', '141.800000'), ('DOP', '2.210000')]:
            ExchangeRate.objects.create(
                id=gen_id('fx'),
                organization=org,
                from_currency=from_cur,
                to_currency='HTG',
                rate=Decimal(rate_val),
                effective_from=now_dt,
                source='BRH_REFERENCE',
                updated_by=request.user.full_name,
                is_active=True,
            )
        for acc_code, acc_name, acc_cls in [
            ('5711', 'Caisse Principale', 'ASSET'),
            ('4110', 'Clients & Créances', 'ASSET'),
            ('7010', 'Ventes de Marchandises', 'REVENUE'),
            ('4457', 'Taxes Collectées', 'LIABILITY'),
            ('6010', 'Achats & Frais Généraux', 'EXPENSE'),
        ]:
            AccountingAccount.objects.create(
                id=gen_id('acc'),
                organization=org,
                code=acc_code,
                name=acc_name,
                account_class=acc_cls,
                currency=base_currency,
                balance=Decimal('0.00'),
            )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-org-{org.id[:8]}',
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='ORGANIZATION_CREATED',
            entity='Organization',
            entity_id=org.code,
            new_state=f'{org.name} ({org.base_currency})',
        )

    payload = OrganizationSerializer(org).data
    payload['defaultBranchId'] = branch.id
    payload['defaultRegisterId'] = reg.id
    return Response(payload, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([require_permission('settings.manage')])
def organization_detail(request, pk: str):
    if getattr(request.user, 'role_code', '') != 'SUPER_ADMIN' and request.user.organization_id != pk:
        return Response({'code': 'TENANT_ERROR', 'detail': 'Accès inter-société refusé.'}, status=status.HTTP_403_FORBIDDEN)
    org = Organization.objects.filter(id=pk).first()
    if not org:
        return Response({'code': 'NOT_FOUND', 'detail': 'Société introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    data = request.data
    if 'supportedCurrencies' in data:
        raw_curs = [str(c).strip().upper() for c in (data.get('supportedCurrencies') or []) if str(c).strip()]
        valid_curs = [c for c in raw_curs if c in ('HTG', 'USD', 'EUR', 'DOP')]
        if org.base_currency not in valid_curs:
            return Response({'code': 'BASE_CURRENCY_REQUIRED', 'detail': f'La devise de base {org.base_currency} doit rester active.'}, status=status.HTTP_400_BAD_REQUEST)
        org.supported_currencies = list(dict.fromkeys(valid_curs))
    if 'name' in data:
        n = str(data['name']).strip()
        if not n:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom requis.'}, status=status.HTTP_400_BAD_REQUEST)
        org.name = n
    if 'legalName' in data:
        org.legal_name = str(data['legalName']).strip() or org.name
    if 'taxId' in data:
        org.tax_id = str(data['taxId']).strip()
    if 'address' in data:
        org.address = str(data['address']).strip()
    if 'phone' in data:
        org.phone = str(data['phone']).strip()
    if 'email' in data:
        org.email = str(data['email']).strip()
    if 'defaultTaxRate' in data:
        try:
            org.default_tax_rate = Decimal(str(data['defaultTaxRate']))
        except Exception:
            return Response({'code': 'INVALID_TAX', 'detail': 'Taux de taxe invalide.'}, status=status.HTTP_400_BAD_REQUEST)
    if 'isActive' in data:
        org.is_active = bool(data['isActive'])
    org.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-org-{org.id[:8]}',
        organization=org,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='ORGANIZATION_UPDATED',
        entity='Organization',
        entity_id=org.code,
        new_state=f'{org.name} (devises: {",".join(org.supported_currencies)})',
    )
    return Response(OrganizationSerializer(org).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def list_branches(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = Branch.objects.filter(organization=org)
        return Response(BranchSerializer(qs, many=True).data)

    if not has_app_permission(request.user, 'admin.branches'):
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Permission admin.branches requise.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    city = str(data.get('city', '')).strip()
    if not code or not name or not city:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Code, nom et ville requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if Branch.objects.filter(organization=org, code__iexact=code).exists():
        return Response(
            {'code': 'DUPLICATE_CODE', 'detail': f'Le code succursale "{code}" existe déjà.'},
            status=status.HTTP_409_CONFLICT,
        )

    with transaction.atomic():
        branch = Branch.objects.create(
            id=gen_id('br'),
            organization=org,
            code=code,
            name=name,
            city=city,
            address=str(data.get('address', '')).strip(),
            phone=str(data.get('phone', '')).strip(),
            manager_name=str(data.get('managerName', '')).strip() or request.user.full_name,
            is_main=bool(data.get('isMain', False)),
            is_active=True,
        )
        Warehouse.objects.create(
            id=gen_id('wh'),
            organization=org,
            branch=branch,
            code=f'{code[:6]}-WH',
            name=f'Surface de vente — {name}',
            type='RETAIL_FLOOR',
            is_active=True,
        )
        CashRegister.objects.create(
            id=gen_id('reg'),
            organization=org,
            branch=branch,
            code=f'{code[:6]}-C01',
            name=f'Caisse 01 — {name}',
            status='CLOSED',
            device_id=f'POS-{code[:6]}-01',
        )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-br-{branch.id[:8]}',
            organization=org,
            branch_id=branch.id,
            branch_name=branch.name,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='BRANCH_CREATED',
            entity='Branch',
            entity_id=branch.code,
            new_state=f'{branch.name} ({branch.city})',
        )
    return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def branch_detail(request, pk: str):
    org = get_scoped_organization(request)
    branch = Branch.objects.filter(id=pk, organization=org).first()
    if not branch:
        return Response({'code': 'NOT_FOUND', 'detail': 'Succursale introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(BranchSerializer(branch).data)
    if not has_app_permission(request.user, 'admin.branches'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission admin.branches requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    if data.get('isActive') is False:
        if branch.is_main:
            return Response({'code': 'MAIN_BRANCH_LOCKED', 'detail': 'Impossible d’archiver la succursale principale.'}, status=status.HTTP_409_CONFLICT)
        from apps.finance.models import CashSession
        if CashSession.objects.filter(organization=org, branch_id=branch.id, status='OPEN').exists():
            return Response({'code': 'OPEN_SESSION_PRESENT', 'detail': 'Clôturez les sessions de caisse ouvertes avant archivage.'}, status=status.HTTP_409_CONFLICT)
        from apps.inventory.models import StockBalance
        wh_ids = list(Warehouse.objects.filter(organization=org, branch=branch).values_list('id', flat=True))
        if StockBalance.objects.filter(organization=org, warehouse_id__in=wh_ids, quantity_on_hand__gt=0).exists():
            return Response({'code': 'STOCK_PRESENT', 'detail': 'Transférez le stock de cette succursale avant archivage.'}, status=status.HTTP_409_CONFLICT)

    prev = f'{branch.name} (active={branch.is_active})'
    if 'name' in data:
        n = str(data['name']).strip()
        if not n:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom requis.'}, status=status.HTTP_400_BAD_REQUEST)
        branch.name = n
    if 'city' in data:
        c = str(data['city']).strip()
        if not c:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Ville requise.'}, status=status.HTTP_400_BAD_REQUEST)
        branch.city = c
    if 'address' in data:
        branch.address = str(data['address']).strip()
    if 'phone' in data:
        branch.phone = str(data['phone']).strip()
    if 'managerName' in data:
        branch.manager_name = str(data['managerName']).strip()
    if 'isActive' in data:
        branch.is_active = bool(data['isActive'])
    branch.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-br-{branch.id[:8]}',
        organization=org,
        branch_id=branch.id,
        branch_name=branch.name,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='BRANCH_UPDATED',
        entity='Branch',
        entity_id=branch.code,
        previous_state=prev,
        new_state=f'{branch.name} (active={branch.is_active})',
    )
    return Response(BranchSerializer(branch).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def warehouses_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = Warehouse.objects.filter(organization=org)
        return Response(WarehouseSerializer(qs, many=True).data)

    if not has_app_permission(request.user, 'admin.branches'):
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Permission admin.branches requise.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    wh_type = str(data.get('type', 'RETAIL_FLOOR')).strip().upper()
    if not code or not name:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Code et nom d’entrepôt requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if wh_type not in ('RETAIL_FLOOR', 'BACKROOM', 'CENTRAL_DEPOT'):
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Type d’entrepôt invalide.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    branch = Branch.objects.filter(id=data.get('branchId'), organization=org).first()
    if not branch:
        return Response({'code': 'NOT_FOUND', 'detail': 'Succursale introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if Warehouse.objects.filter(organization=org, code__iexact=code).exists():
        return Response(
            {'code': 'DUPLICATE_CODE', 'detail': f'Le code entrepôt "{code}" existe déjà.'},
            status=status.HTTP_409_CONFLICT,
        )
    wh = Warehouse.objects.create(
        id=gen_id('wh'),
        organization=org,
        branch=branch,
        code=code,
        name=name,
        type=wh_type,
        is_active=True,
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-wh-{wh.id[:8]}',
        organization=org,
        branch_id=branch.id,
        branch_name=branch.name,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='WAREHOUSE_CREATED',
        entity='Warehouse',
        entity_id=wh.code,
        new_state=f'{wh.name} ({wh.type})',
    )
    return Response(WarehouseSerializer(wh).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def warehouse_detail(request, pk: str):
    org = get_scoped_organization(request)
    wh = Warehouse.objects.filter(id=pk, organization=org).first()
    if not wh:
        return Response({'code': 'NOT_FOUND', 'detail': 'Entrepôt introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(WarehouseSerializer(wh).data)

    if not has_app_permission(request.user, 'admin.branches'):
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Permission admin.branches requise.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    data = request.data
    if data.get('isActive') is False:
        from apps.inventory.models import StockBalance
        has_stock = StockBalance.objects.filter(organization=org, warehouse=wh, quantity_on_hand__gt=0).exists()
        if has_stock:
            return Response(
                {
                    'code': 'STOCK_PRESENT',
                    'detail': 'Impossible d’archiver un entrepôt contenant encore du stock physique.',
                },
                status=status.HTTP_409_CONFLICT,
            )
    if 'name' in data:
        trimmed = str(data.get('name') or '').strip()
        if not trimmed:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom d’entrepôt requis.'}, status=status.HTTP_400_BAD_REQUEST)
        wh.name = trimmed
    if 'type' in data:
        wh_type = str(data.get('type') or '').strip().upper()
        if wh_type not in ('RETAIL_FLOOR', 'BACKROOM', 'CENTRAL_DEPOT'):
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Type d’entrepôt invalide.'}, status=status.HTTP_400_BAD_REQUEST)
        wh.type = wh_type
    if 'isActive' in data:
        wh.is_active = bool(data.get('isActive'))
    wh.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-wh-{wh.id[:8]}',
        organization=org,
        branch_id=wh.branch_id,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='WAREHOUSE_UPDATED',
        entity='Warehouse',
        entity_id=wh.code,
        new_state=f'{wh.name} · {wh.type} · active={wh.is_active}',
    )
    return Response(WarehouseSerializer(wh).data)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def registers_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = CashRegister.objects.filter(organization=org)
        return Response(CashRegisterSerializer(qs, many=True).data)

    if not has_app_permission(request.user, 'admin.branches'):
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Permission admin.branches requise.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    device_id = str(data.get('deviceId', '')).strip().upper()
    if not code or not name:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Code et nom de caisse requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    branch = Branch.objects.filter(id=data.get('branchId'), organization=org).first()
    if not branch:
        return Response({'code': 'NOT_FOUND', 'detail': 'Succursale introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if CashRegister.objects.filter(organization=org, code__iexact=code).exists():
        return Response(
            {'code': 'DUPLICATE_CODE', 'detail': f'Le code caisse "{code}" existe déjà.'},
            status=status.HTTP_409_CONFLICT,
        )
    reg = CashRegister.objects.create(
        id=gen_id('reg'),
        organization=org,
        branch=branch,
        code=code,
        name=name,
        status='CLOSED',
        device_id=device_id or f'POS-{code}',
        is_active=True,
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-reg-{reg.id[:8]}',
        organization=org,
        branch_id=branch.id,
        branch_name=branch.name,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='REGISTER_CREATED',
        entity='CashRegister',
        entity_id=reg.code,
        new_state=f'{reg.name} ({reg.device_id})',
    )
    return Response(CashRegisterSerializer(reg).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([require_permission('admin.branches')])
def register_detail(request, pk: str):
    org = get_scoped_organization(request)
    reg = CashRegister.objects.filter(id=pk, organization=org).first()
    if not reg:
        return Response({'code': 'NOT_FOUND', 'detail': 'Caisse introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    data = request.data
    from apps.finance.models import CashSession
    has_open = reg.status == 'OPEN' or CashSession.objects.filter(organization=org, register_id=reg.id, status='OPEN').exists()
    if has_open and (data.get('isActive') is False or data.get('status') in ('LOCKED', 'CLOSED')):
        return Response(
            {'code': 'OPEN_SESSION_EXISTS', 'detail': 'Impossible de verrouiller ou archiver une caisse ayant une session ouverte.'},
            status=status.HTTP_409_CONFLICT,
        )
    if 'name' in data:
        trimmed = str(data.get('name') or '').strip()
        if not trimmed:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Nom de caisse requis.'}, status=status.HTTP_400_BAD_REQUEST)
        reg.name = trimmed
    if 'deviceId' in data:
        reg.device_id = str(data.get('deviceId') or '').strip().upper()
    if 'status' in data and not has_open:
        next_status = str(data.get('status') or '').strip().upper()
        if next_status not in ('CLOSED', 'LOCKED'):
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Statut caisse invalide.'}, status=status.HTTP_400_BAD_REQUEST)
        reg.status = next_status
    if 'isActive' in data:
        reg.is_active = bool(data.get('isActive'))
    reg.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-reg-{reg.id[:8]}',
        organization=org,
        branch_id=reg.branch_id,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='REGISTER_UPDATED',
        entity='CashRegister',
        entity_id=reg.code,
        new_state=f'{reg.name} · {reg.status} · active={reg.is_active}',
    )
    return Response(CashRegisterSerializer(reg).data)


@api_view(['GET'])
@permission_classes([require_permission('admin.branches')])
def list_devices(request):
    org = get_scoped_organization(request)
    qs = Device.objects.filter(organization=org)
    return Response(DeviceSerializer(qs, many=True).data)


@api_view(['GET'])
@permission_classes([require_permission('admin.audit')])
def list_audit_logs(request):
    org = get_scoped_organization(request)
    qs = AuditLog.objects.filter(organization=org)[:250]
    return Response(AuditLogSerializer(qs, many=True).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_notifications(request):
    org = get_scoped_organization(request)
    qs = AppNotification.objects.filter(organization=org)[:100]
    return Response(AppNotificationSerializer(qs, many=True).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mark_notification_read(request, pk: str):
    org = get_scoped_organization(request)
    AppNotification.objects.filter(id=pk, organization=org).update(read=True)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def mark_all_notifications_read(request):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    updated = AppNotification.objects.filter(organization=org, read=False).update(read=True)
    return Response({'markedCount': updated})


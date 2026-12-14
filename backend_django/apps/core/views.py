from decimal import Decimal
from django.db import transaction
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
        if base_currency == 'HTG':
            ExchangeRate.objects.create(
                id=gen_id('fx'),
                organization=org,
                from_currency='USD',
                to_currency='HTG',
                rate=Decimal('132.5000'),
                effective_date=timezone.now().date(),
                source='BRH',
                is_active=True,
            )
        elif base_currency == 'USD':
            ExchangeRate.objects.create(
                id=gen_id('fx'),
                organization=org,
                from_currency='USD',
                to_currency='HTG',
                rate=Decimal('132.5000'),
                effective_date=timezone.now().date(),
                source='BRH',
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


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_warehouses(request):
    org = get_scoped_organization(request)
    qs = Warehouse.objects.filter(organization=org)
    return Response(WarehouseSerializer(qs, many=True).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_registers(request):
    org = get_scoped_organization(request)
    qs = CashRegister.objects.filter(organization=org)
    return Response(CashRegisterSerializer(qs, many=True).data)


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

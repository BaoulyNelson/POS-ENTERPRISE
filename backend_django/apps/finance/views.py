from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.models import AuditLog, Branch, CashRegister, gen_id
from apps.core.money import convert_currency, fmt2, to_decimal
from apps.core.permissions import has_app_permission, require_permission
from apps.core.tenancy import get_scoped_organization
from apps.finance.models import (
    AccountingAccount,
    AccountingEntry,
    CashMovement,
    CashSession,
    ExchangeRate,
    ExpenseRecord,
)
from apps.finance.serializers import (
    AccountingAccountSerializer,
    AccountingEntrySerializer,
    CashMovementSerializer,
    CashSessionSerializer,
    ExchangeRateSerializer,
    ExpenseRecordSerializer,
)


def _is_valid_non_negative(raw) -> bool:
    s = str(raw if raw is not None else '').strip()
    if not s:
        return False
    d = to_decimal(s)
    # Distinguish malformed strings from explicit '0'
    try:
        Decimal(s)
    except Exception:
        return False
    return d.is_finite() and d >= 0


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_exchange_rates(request):
    org = get_scoped_organization(request)
    return Response(ExchangeRateSerializer(ExchangeRate.objects.filter(organization=org), many=True).data)


@api_view(['GET'])
@permission_classes([require_permission('cash.view')])
def list_cash_sessions(request):
    org = get_scoped_organization(request)
    return Response(CashSessionSerializer(CashSession.objects.filter(organization=org), many=True).data)


@api_view(['GET'])
@permission_classes([require_permission('cash.view')])
def list_cash_movements(request):
    org = get_scoped_organization(request)
    return Response(CashMovementSerializer(CashMovement.objects.filter(organization=org)[:250], many=True).data)


@api_view(['POST'])
@permission_classes([require_permission('cash.open_close')])
def open_cash_session(request):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))

    raw_htg = str(data.get('openingHTG', '0') or '0').strip()
    raw_usd = str(data.get('openingUSD', '0') or '0').strip()
    if not _is_valid_non_negative(raw_htg) or not _is_valid_non_negative(raw_usd):
        return Response(
            {'code': 'INVALID_AMOUNT', 'detail': 'Les fonds initiaux doivent être positifs ou nuls.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        try:
            reg = CashRegister.objects.select_for_update().get(id=data.get('registerId'), organization=org)
        except CashRegister.DoesNotExist:
            return Response({'code': 'NOT_FOUND', 'detail': 'Caisse introuvable dans cette société.'}, status=status.HTTP_404_NOT_FOUND)

        if reg.status == 'OPEN':
            return Response({'code': 'ALREADY_OPEN', 'detail': 'Cette caisse dispose déjà d’une session ouverte.'}, status=status.HTTP_409_CONFLICT)

        branch = Branch.objects.filter(id=reg.branch_id).first()
        htg = fmt2(raw_htg)
        usd = fmt2(raw_usd)
        now = timezone.now()

        session = CashSession.objects.create(
            id=gen_id('cs'),
            organization=org,
            branch_id=reg.branch_id,
            branch_name=branch.name if branch else 'Succursale',
            register_id=reg.id,
            register_name=reg.name,
            cashier_name=request.user.full_name,
            status='OPEN',
            opened_at=now,
            opening_balances={'HTG': htg, 'USD': usd, 'EUR': '0.00', 'DOP': '0.00'},
            expected_balances={'HTG': htg, 'USD': usd, 'EUR': '0.00', 'DOP': '0.00'},
            notes=data.get('notes'),
        )
        reg.status = 'OPEN'
        reg.active_session_id = session.id
        reg.save(update_fields=['status', 'active_session_id'])

        if to_decimal(htg) > 0:
            CashMovement.objects.create(
                id=gen_id('cm'),
                organization=org,
                branch_id=reg.branch_id,
                session=session,
                register_name=reg.name,
                type='OPENING',
                currency='HTG',
                amount=htg,
                reason=data.get('notes') or 'Fonds de caisse initial HTG',
                performed_by=request.user.full_name,
            )
        if to_decimal(usd) > 0:
            CashMovement.objects.create(
                id=gen_id('cm'),
                organization=org,
                branch_id=reg.branch_id,
                session=session,
                register_name=reg.name,
                type='OPENING',
                currency='USD',
                amount=usd,
                reason=data.get('notes') or 'Fonds de caisse initial USD',
                performed_by=request.user.full_name,
            )

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-open-{session.id[:8]}',
            organization=org,
            branch_id=reg.branch_id,
            branch_name=session.branch_name,
            device_id=reg.device_id or 'POS-WEB',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='CASH_SESSION_OPENED',
            entity='CashSession',
            entity_id=reg.code,
            new_state=f'HTG {htg} / USD {usd}',
        )

    return Response(CashSessionSerializer(session).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('cash.open_close')])
def close_cash_session(request, pk: str):
    data = request.data
    org = get_scoped_organization(request)

    raw_htg = str(data.get('countedHTG', '')).strip()
    raw_usd = str(data.get('countedUSD', '')).strip()
    if not _is_valid_non_negative(raw_htg) or not _is_valid_non_negative(raw_usd):
        return Response(
            {'code': 'INVALID_AMOUNT', 'detail': 'Le comptage physique ne peut pas être négatif ou invalide.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        try:
            session = CashSession.objects.select_for_update().get(id=pk, organization=org)
        except CashSession.DoesNotExist:
            return Response({'code': 'NOT_FOUND', 'detail': 'Session introuvable dans cette société.'}, status=status.HTTP_404_NOT_FOUND)

        if session.status == 'CLOSED':
            return Response({'code': 'ALREADY_CLOSED', 'detail': 'Cette session de caisse est déjà clôturée.'}, status=status.HTTP_409_CONFLICT)

        counted_htg = fmt2(raw_htg)
        counted_usd = fmt2(raw_usd)
        exp_htg = to_decimal(session.expected_balances.get('HTG', '0.00'))
        exp_usd = to_decimal(session.expected_balances.get('USD', '0.00'))

        session.status = 'CLOSED'
        session.closed_at = timezone.now()
        session.counted_balances = {
            'HTG': counted_htg,
            'USD': counted_usd,
            'EUR': session.expected_balances.get('EUR', '0.00'),
            'DOP': session.expected_balances.get('DOP', '0.00'),
        }
        session.variance = {
            'HTG': fmt2(to_decimal(counted_htg) - exp_htg),
            'USD': fmt2(to_decimal(counted_usd) - exp_usd),
            'EUR': '0.00',
            'DOP': '0.00',
        }
        session.notes = data.get('notes')
        session.save()

        CashRegister.objects.filter(id=session.register_id, organization=org).update(
            status='CLOSED',
            active_session_id=None,
        )

        CashMovement.objects.create(
            id=gen_id('cm'),
            organization=org,
            branch_id=session.branch_id,
            session=session,
            register_name=session.register_name,
            type='CLOSING',
            currency='HTG',
            amount=counted_htg,
            reason=data.get('notes') or 'Clôture et comptage physique Z-Report',
            performed_by=request.user.full_name,
        )

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-close-{session.id[:8]}',
            organization=org,
            branch_id=session.branch_id,
            branch_name=session.branch_name,
            device_id='POS-WEB',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='CASH_SESSION_CLOSED',
            entity='CashSession',
            entity_id=session.register_name,
            new_state=f"HTG {counted_htg} (écart {session.variance['HTG']}) / USD {counted_usd}",
        )

    return Response(CashSessionSerializer(session).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('cash.view')])
def expenses_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(ExpenseRecordSerializer(ExpenseRecord.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'cash.open_close'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission requise pour enregistrer une dépense.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    currency = request.data.get('currency', org.base_currency)
    amt = to_decimal(request.data.get('amount', '0'))
    base_amt, _ = convert_currency(amt, currency, org.base_currency, rates)
    exp = ExpenseRecord.objects.create(
        id=gen_id('exp'),
        organization=org,
        branch_id=request.data.get('branchId', ''),
        branch_name=request.data.get('branchName', ''),
        reference=f"DEP-{timezone.now().strftime('%Y-%m%d%H%M')}",
        category=str(request.data.get('category', 'Exploitation')),
        description=str(request.data.get('description', '')),
        supplier_name=request.data.get('supplierName'),
        currency=currency,
        amount=fmt2(amt),
        base_amount=fmt2(base_amt),
        status='APPROVED',
        recorded_by=request.user.full_name,
        expense_date=request.data.get('expenseDate', timezone.now().date().isoformat()),
    )
    return Response(ExpenseRecordSerializer(exp).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([require_permission('accounting.view')])
def list_accounts(request):
    org = get_scoped_organization(request)
    return Response(AccountingAccountSerializer(AccountingAccount.objects.filter(organization=org), many=True).data)


@api_view(['GET'])
@permission_classes([require_permission('accounting.view')])
def list_accounting_entries(request):
    org = get_scoped_organization(request)
    qs = AccountingEntry.objects.filter(organization=org).prefetch_related('lines')
    return Response(AccountingEntrySerializer(qs, many=True).data)

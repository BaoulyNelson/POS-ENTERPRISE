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
    AccountingEntryLine,
    AccountingPeriod,
    CashMovement,
    CashSession,
    ExchangeRate,
    ExpenseRecord,
    PaymentMethodConfig,
    PaymentRecord,
)
from apps.finance.serializers import (
    AccountingAccountSerializer,
    AccountingEntrySerializer,
    AccountingPeriodSerializer,
    CashMovementSerializer,
    CashSessionSerializer,
    ExchangeRateSerializer,
    ExpenseRecordSerializer,
    PaymentMethodConfigSerializer,
    PaymentRecordSerializer,
)
from apps.sales.models import Customer, Sale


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


def _apply_account_line_balance(account: AccountingAccount, debit: Decimal, credit: Decimal) -> None:
    is_debit_normal = account.account_class in ('ASSET', 'EXPENSE')
    delta = (debit - credit) if is_debit_normal else (credit - debit)
    account.balance = to_decimal(account.balance) + delta
    account.save(update_fields=['balance'])


def _ensure_period_open(org, date_str: str):
    dkey = str(date_str or '')[:10]
    closed = AccountingPeriod.objects.filter(
        organization=org,
        status='CLOSED',
        start_date__lte=dkey,
        end_date__gte=dkey,
    ).first()
    if closed:
        return closed
    return None


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def exchange_rates_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(ExchangeRateSerializer(ExchangeRate.objects.filter(organization=org).order_by('-effective_from'), many=True).data)

    if not (has_app_permission(request.user, 'accounting.post') or has_app_permission(request.user, 'settings.manage')):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission comptabilité ou administration requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    from_cur = str(data.get('fromCurrency', '')).strip().upper()
    to_cur = str(data.get('toCurrency', '')).strip().upper()
    source = str(data.get('source', 'BRH_REFERENCE')).strip().upper()
    if from_cur not in ('HTG', 'USD', 'EUR', 'DOP') or to_cur not in ('HTG', 'USD', 'EUR', 'DOP') or from_cur == to_cur:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Paire de devises invalide ou identique.'}, status=status.HTTP_400_BAD_REQUEST)
    rate_val = to_decimal(data.get('rate', '0'))
    if rate_val <= 0:
        return Response({'code': 'INVALID_RATE', 'detail': 'Le taux de change doit être strictement positif.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        prev = ExchangeRate.objects.filter(
            organization=org, from_currency=from_cur, to_currency=to_cur, is_active=True
        ).first()
        ExchangeRate.objects.filter(
            organization=org, from_currency=from_cur, to_currency=to_cur, is_active=True
        ).update(is_active=False)
        created = ExchangeRate.objects.create(
            id=gen_id('fx'),
            organization=org,
            from_currency=from_cur,
            to_currency=to_cur,
            rate=rate_val.quantize(Decimal('0.0001')),
            effective_from=timezone.now(),
            source=source,
            updated_by=request.user.full_name,
            is_active=True,
        )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-fx-{created.id[:8]}',
            organization=org,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='EXCHANGE_RATE_PUBLISHED',
            entity='ExchangeRate',
            entity_id=f'{from_cur}->{to_cur}',
            previous_state=str(prev.rate) if prev else None,
            new_state=f'{created.rate} ({source})',
        )
    return Response(ExchangeRateSerializer(created).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def deactivate_exchange_rate(request, pk: str):
    if not (has_app_permission(request.user, 'accounting.post') or has_app_permission(request.user, 'settings.manage')):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission comptabilité ou administration requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    rate_obj = ExchangeRate.objects.filter(id=pk, organization=org).first()
    if not rate_obj:
        return Response({'code': 'NOT_FOUND', 'detail': 'Taux de change introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if not rate_obj.is_active:
        return Response({'code': 'ALREADY_ARCHIVED', 'detail': 'Ce taux est déjà archivé.'}, status=status.HTTP_409_CONFLICT)
    rate_obj.is_active = False
    rate_obj.save(update_fields=['is_active'])
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-fx-{rate_obj.id[:8]}',
        organization=org,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='EXCHANGE_RATE_ARCHIVED',
        entity='ExchangeRate',
        entity_id=f'{rate_obj.from_currency}->{rate_obj.to_currency}',
        previous_state=f'{rate_obj.rate} (Actif)',
        new_state='Archivé',
    )
    return Response(ExchangeRateSerializer(rate_obj).data)


@api_view(['GET'])
@permission_classes([require_permission('cash.view')])
def list_cash_sessions(request):
    org = get_scoped_organization(request)
    return Response(CashSessionSerializer(CashSession.objects.filter(organization=org), many=True).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('cash.view')])
def cash_movements_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(CashMovementSerializer(CashMovement.objects.filter(organization=org)[:250], many=True).data)

    if not has_app_permission(request.user, 'cash.open_close'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission cash.open_close requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    mov_type = str(data.get('type', '')).strip().upper()
    if mov_type not in ('CASH_IN', 'CASH_OUT', 'TRANSFER'):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Type de mouvement invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    amt = to_decimal(data.get('amount', '0'))
    if amt <= 0:
        return Response({'code': 'INVALID_AMOUNT', 'detail': 'Le montant doit être strictement positif.'}, status=status.HTTP_400_BAD_REQUEST)
    reason = str(data.get('reason', '')).strip()
    if len(reason) < 3:
        return Response({'code': 'REASON_REQUIRED', 'detail': 'Motif d’au moins 3 caractères requis.'}, status=status.HTTP_400_BAD_REQUEST)

    currency = str(data.get('currency') or org.base_currency).strip().upper()
    fixed_amt = fmt2(amt)

    with transaction.atomic():
        session = CashSession.objects.select_for_update().filter(id=data.get('sessionId'), organization=org).first()
        if not session:
            return Response({'code': 'NOT_FOUND', 'detail': 'Session de caisse introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if session.status != 'OPEN':
            return Response({'code': 'SESSION_CLOSED', 'detail': 'La session sélectionnée est clôturée.'}, status=status.HTTP_409_CONFLICT)

        balances = dict(session.expected_balances or {})
        curr_expected = to_decimal(balances.get(currency, '0.00'))
        if mov_type in ('CASH_OUT', 'TRANSFER') and amt > curr_expected:
            return Response(
                {'code': 'INSUFFICIENT_CASH', 'detail': f'Solde attendu insuffisant en {currency} ({fmt2(curr_expected)}).'},
                status=status.HTTP_409_CONFLICT,
            )

        mov_reason = reason
        if mov_type == 'TRANSFER':
            target_id = data.get('targetSessionId')
            if not target_id or target_id == session.id:
                return Response({'code': 'INVALID_TARGET', 'detail': 'Sélectionnez une caisse de destination ouverte distincte.'}, status=status.HTTP_400_BAD_REQUEST)
            target_session = CashSession.objects.select_for_update().filter(id=target_id, organization=org, status='OPEN').first()
            if not target_session:
                return Response({'code': 'TARGET_NOT_OPEN', 'detail': 'La session cible doit être ouverte.'}, status=status.HTTP_404_NOT_FOUND)
            balances[currency] = fmt2(curr_expected - amt)
            session.expected_balances = balances
            session.save(update_fields=['expected_balances'])

            t_balances = dict(target_session.expected_balances or {})
            t_balances[currency] = fmt2(to_decimal(t_balances.get(currency, '0.00')) + amt)
            target_session.expected_balances = t_balances
            target_session.save(update_fields=['expected_balances'])

            mov_reason = f'Transfert vers {target_session.register_name} — {reason}'
            CashMovement.objects.create(
                id=gen_id('cm'),
                organization=org,
                branch_id=target_session.branch_id,
                session=target_session,
                register_name=target_session.register_name,
                type='CASH_IN',
                currency=currency,
                amount=fixed_amt,
                reason=f'Transfert reçu de {session.register_name} — {reason}',
                performed_by=request.user.full_name,
            )
        elif mov_type == 'CASH_IN':
            balances[currency] = fmt2(curr_expected + amt)
            session.expected_balances = balances
            session.save(update_fields=['expected_balances'])
        else:
            balances[currency] = fmt2(curr_expected - amt)
            session.expected_balances = balances
            session.save(update_fields=['expected_balances'])

        movement = CashMovement.objects.create(
            id=gen_id('cm'),
            organization=org,
            branch_id=session.branch_id,
            session=session,
            register_name=session.register_name,
            type=mov_type,
            currency=currency,
            amount=fixed_amt,
            reason=mov_reason,
            performed_by=request.user.full_name,
        )

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-cm-{movement.id[:8]}',
            organization=org,
            branch_id=session.branch_id,
            branch_name=session.branch_name,
            device_id='POS-WEB',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action=f'CASH_{mov_type}',
            entity='CashMovement',
            entity_id=session.register_name,
            new_state=f'{fixed_amt} {currency}',
            reason=mov_reason,
        )

    return Response(CashMovementSerializer(movement).data, status=status.HTTP_201_CREATED)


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
        return Response(ExpenseRecordSerializer(ExpenseRecord.objects.filter(organization=org).order_by('-expense_date'), many=True).data)
    if not has_app_permission(request.user, 'cash.open_close'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission requise pour enregistrer une dépense.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    desc = str(data.get('description', '')).strip()
    amt = to_decimal(data.get('amount', '0'))
    if not desc or amt <= 0:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Description et montant positif requis.'}, status=status.HTTP_400_BAD_REQUEST)
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    currency = data.get('currency', org.base_currency)
    base_amt, _ = convert_currency(amt, currency, org.base_currency, rates)
    init_status = 'DRAFT' if str(data.get('initialStatus', '')).upper() == 'DRAFT' else 'PENDING'
    exp = ExpenseRecord.objects.create(
        id=gen_id('exp'),
        organization=org,
        branch_id=data.get('branchId', ''),
        branch_name=data.get('branchName', ''),
        reference=f"DEP-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('d')[-4:].upper()}",
        category=str(data.get('category', 'Exploitation')).strip(),
        description=desc,
        supplier_name=str(data.get('supplierName') or '').strip() or None,
        document_ref=str(data.get('documentRef') or '').strip() or None,
        currency=currency,
        amount=fmt2(amt),
        base_amount=fmt2(base_amt),
        status=init_status,
        recorded_by=request.user.full_name,
        expense_date=data.get('expenseDate', timezone.now().date().isoformat()),
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-exp-{exp.id[:8]}',
        organization=org,
        branch_id=exp.branch_id,
        branch_name=exp.branch_name,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='EXPENSE_DRAFT_CREATED' if init_status == 'DRAFT' else 'EXPENSE_SUBMITTED',
        entity='ExpenseRecord',
        entity_id=exp.reference,
        new_state=f'{exp.description} ({exp.amount} {exp.currency})',
    )
    return Response(ExpenseRecordSerializer(exp).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([require_permission('cash.open_close')])
def expense_detail(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    exp = ExpenseRecord.objects.filter(id=pk, organization=org).first()
    if not exp:
        return Response({'code': 'NOT_FOUND', 'detail': 'Dépense introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if exp.status not in ('DRAFT', 'REJECTED'):
        return Response({'code': 'IMMUTABLE_EXPENSE', 'detail': 'Seul un brouillon ou rejet peut être modifié.'}, status=status.HTTP_409_CONFLICT)

    if 'amount' in data:
        amt = to_decimal(data.get('amount', '0'))
        if amt <= 0:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Montant positif requis.'}, status=status.HTTP_400_BAD_REQUEST)
        exp.amount = fmt2(amt)
    if 'currency' in data:
        exp.currency = str(data['currency']).strip().upper()
    if 'category' in data:
        exp.category = str(data['category']).strip()
    if 'description' in data:
        desc = str(data['description']).strip()
        if not desc:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Description requise.'}, status=status.HTTP_400_BAD_REQUEST)
        exp.description = desc
    if 'supplierName' in data:
        exp.supplier_name = str(data['supplierName'] or '').strip() or None
    if 'documentRef' in data:
        exp.document_ref = str(data['documentRef'] or '').strip() or None
    if 'expenseDate' in data:
        exp.expense_date = str(data['expenseDate'])
    if 'branchId' in data:
        exp.branch_id = str(data['branchId'])
    if 'branchName' in data:
        exp.branch_name = str(data['branchName'])

    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    base_amt, _ = convert_currency(exp.amount, exp.currency, org.base_currency, rates)
    exp.base_amount = fmt2(base_amt)
    exp.save()
    return Response(ExpenseRecordSerializer(exp).data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def transition_expense(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    action = str(data.get('action', '')).strip().upper()
    if action in ('APPROVE', 'REJECT'):
        if not (
            has_app_permission(request.user, 'purchasing.approve')
            or has_app_permission(request.user, 'accounting.post')
            or has_app_permission(request.user, 'cash.open_close')
        ):
            return Response({'code': 'FORBIDDEN', 'detail': 'Permission insuffisante.'}, status=status.HTTP_403_FORBIDDEN)
    elif action == 'PAY':
        if not (has_app_permission(request.user, 'cash.open_close') or has_app_permission(request.user, 'accounting.post')):
            return Response({'code': 'FORBIDDEN', 'detail': 'Permission caisse ou comptabilité requise.'}, status=status.HTTP_403_FORBIDDEN)
    elif action == 'SUBMIT':
        if not has_app_permission(request.user, 'cash.open_close'):
            return Response({'code': 'FORBIDDEN', 'detail': 'Permission requise.'}, status=status.HTTP_403_FORBIDDEN)
    else:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Action invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        exp = ExpenseRecord.objects.select_for_update().filter(id=pk, organization=org).first()
        if not exp:
            return Response({'code': 'NOT_FOUND', 'detail': 'Dépense introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        prev_status = exp.status
        reason = str(data.get('reason') or '').strip()

        if action == 'SUBMIT':
            if exp.status not in ('DRAFT', 'REJECTED'):
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'Statut incompatible.'}, status=status.HTTP_409_CONFLICT)
            exp.status = 'PENDING'
            exp.rejection_reason = None
        elif action == 'APPROVE':
            if exp.status != 'PENDING':
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'La dépense doit être en attente.'}, status=status.HTTP_409_CONFLICT)
            exp.status = 'APPROVED'
            exp.rejection_reason = None
        elif action == 'REJECT':
            if exp.status != 'PENDING':
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'La dépense doit être en attente.'}, status=status.HTTP_409_CONFLICT)
            if len(reason) < 3:
                return Response({'code': 'REASON_REQUIRED', 'detail': 'Motif de rejet requis.'}, status=status.HTTP_400_BAD_REQUEST)
            exp.status = 'REJECTED'
            exp.rejection_reason = reason
        elif action == 'PAY':
            if exp.status != 'APPROVED':
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'La dépense doit être approuvée avant paiement.'}, status=status.HTTP_409_CONFLICT)
            closed = _ensure_period_open(org, timezone.now().date().isoformat())
            if closed:
                return Response({'code': 'PERIOD_CLOSED', 'detail': f'Période {closed.code} clôturée.'}, status=status.HTTP_409_CONFLICT)
            session_id = data.get('sessionId')
            if session_id:
                session = CashSession.objects.select_for_update().filter(id=session_id, organization=org, status='OPEN').first()
                if not session:
                    return Response({'code': 'SESSION_NOT_OPEN', 'detail': 'Session de caisse non ouverte.'}, status=status.HTTP_409_CONFLICT)
                balances = dict(session.expected_balances or {})
                curr_bal = to_decimal(balances.get(exp.currency, '0.00'))
                if to_decimal(exp.amount) > curr_bal:
                    return Response({'code': 'INSUFFICIENT_CASH', 'detail': f'Solde insuffisant en {exp.currency}.'}, status=status.HTTP_409_CONFLICT)
                balances[exp.currency] = fmt2(curr_bal - to_decimal(exp.amount))
                session.expected_balances = balances
                session.save(update_fields=['expected_balances'])
                CashMovement.objects.create(
                    id=gen_id('cm'),
                    organization=org,
                    branch_id=session.branch_id,
                    session=session,
                    register_name=session.register_name,
                    type='CASH_OUT',
                    currency=exp.currency,
                    amount=exp.amount,
                    reason=f'Règlement dépense {exp.reference} — {exp.description}',
                    performed_by=request.user.full_name,
                )
            exp.status = 'PAID'

            org_accs = list(AccountingAccount.objects.filter(organization=org, is_active=True))
            exp_acc = next((a for a in org_accs if a.code.startswith('601')), None) or next((a for a in org_accs if a.account_class == 'EXPENSE'), None)
            cash_acc = next((a for a in org_accs if a.code.startswith('101') or a.code.startswith('571') or a.code.startswith('111')), None) or next((a for a in org_accs if a.account_class == 'ASSET'), None)
            entry_amt = to_decimal(exp.base_amount or exp.amount)
            if exp_acc:
                _apply_account_line_balance(exp_acc, entry_amt, Decimal('0'))
            if cash_acc:
                _apply_account_line_balance(cash_acc, Decimal('0'), entry_amt)
            entry = AccountingEntry.objects.create(
                id=gen_id('ae'),
                entry_number=f"ECR-DEP-{timezone.now().strftime('%y%m%d%H%M%S')}-{gen_id('e')[-4:].upper()}",
                organization=org,
                journal_code='J-ACH',
                reference=exp.reference,
                description=f'Décaissement dépense — {exp.description}',
                currency=org.base_currency,
                total_debit=entry_amt,
                total_credit=entry_amt,
                status='POSTED',
                posted_at=timezone.now(),
                posted_by=request.user.full_name,
            )
            AccountingEntryLine.objects.create(
                entry=entry,
                account_code=exp_acc.code if exp_acc else '601000',
                account_name=exp_acc.name if exp_acc else 'Charges d’exploitation',
                debit=entry_amt,
                credit=Decimal('0.00'),
            )
            AccountingEntryLine.objects.create(
                entry=entry,
                account_code=cash_acc.code if cash_acc else '101100',
                account_name=cash_acc.name if cash_acc else 'Caisse / Trésorerie',
                debit=Decimal('0.00'),
                credit=entry_amt,
            )

        exp.save()
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-exp-{exp.id[:8]}',
            organization=org,
            branch_id=exp.branch_id,
            branch_name=exp.branch_name,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action=f'EXPENSE_{action}',
            entity='ExpenseRecord',
            entity_id=exp.reference,
            previous_state=prev_status,
            new_state=exp.status,
            reason=reason or None,
        )
    return Response(ExpenseRecordSerializer(exp).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('accounting.view')])
def accounting_accounts_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(AccountingAccountSerializer(AccountingAccount.objects.filter(organization=org).order_by('code'), many=True).data)
    if not has_app_permission(request.user, 'accounting.post'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission accounting.post requise.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    acc_cls = str(data.get('accountClass', 'EXPENSE')).strip().upper()
    if not code or not name or acc_cls not in ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Code, intitulé et classe comptable requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if AccountingAccount.objects.filter(organization=org, code__iexact=code).exists():
        return Response({'code': 'DUPLICATE_ACCOUNT', 'detail': f'Le compte "{code}" existe déjà.'}, status=status.HTTP_409_CONFLICT)
    acc = AccountingAccount.objects.create(
        id=gen_id('acc'),
        organization=org,
        code=code,
        name=name,
        account_class=acc_cls,
        currency=str(data.get('currency') or org.base_currency).strip().upper(),
        balance=Decimal('0.00'),
        is_active=True,
    )
    return Response(AccountingAccountSerializer(acc).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([require_permission('accounting.post')])
def accounting_account_detail(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    acc = AccountingAccount.objects.filter(id=pk, organization=org).first()
    if not acc:
        return Response({'code': 'NOT_FOUND', 'detail': 'Compte introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if data.get('isActive') is False and abs(to_decimal(acc.balance)) > 0:
        return Response({'code': 'ACCOUNT_HAS_BALANCE', 'detail': 'Solde non nul : archivage impossible.'}, status=status.HTTP_409_CONFLICT)
    if 'name' in data:
        name = str(data['name']).strip()
        if not name:
            return Response({'code': 'VALIDATION_ERROR', 'detail': 'Intitulé requis.'}, status=status.HTTP_400_BAD_REQUEST)
        acc.name = name
    if 'accountClass' in data and str(data['accountClass']).upper() in ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'):
        acc.account_class = str(data['accountClass']).upper()
    if 'isActive' in data:
        acc.is_active = bool(data['isActive'])
    acc.save()
    return Response(AccountingAccountSerializer(acc).data)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('accounting.view')])
def accounting_entries_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = AccountingEntry.objects.filter(organization=org).prefetch_related('lines').order_by('-posted_at')
        return Response(AccountingEntrySerializer(qs, many=True).data)
    if not has_app_permission(request.user, 'accounting.post'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission accounting.post requise.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    journal_code = str(data.get('journalCode') or 'J-OD').strip().upper()
    reference = str(data.get('reference') or '').strip()
    description = str(data.get('description') or '').strip()
    currency = str(data.get('currency') or org.base_currency).strip().upper()
    raw_lines = data.get('lines') or []
    save_draft = bool(data.get('saveAsDraft'))

    if not reference or not description or not isinstance(raw_lines, list) or len(raw_lines) < 2:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Référence, description et au moins 2 lignes requis.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        org_accs = {a.code: a for a in AccountingAccount.objects.select_for_update().filter(organization=org, is_active=True)}
        total_d = Decimal('0.00')
        total_c = Decimal('0.00')
        parsed_lines = []
        for l in raw_lines:
            acc = org_accs.get(str(l.get('accountCode', '')).strip())
            if not acc:
                return Response({'code': 'INVALID_ACCOUNT', 'detail': 'Compte comptable introuvable ou inactif.'}, status=status.HTTP_400_BAD_REQUEST)
            d = to_decimal(l.get('debit', '0'))
            c = to_decimal(l.get('credit', '0'))
            if d < 0 or c < 0 or (d > 0 and c > 0) or (d == 0 and c == 0):
                return Response({'code': 'INVALID_LINE', 'detail': f'Ligne {acc.code} invalide.'}, status=status.HTTP_400_BAD_REQUEST)
            total_d += d
            total_c += c
            parsed_lines.append((acc, d, c))

        if total_d <= 0 or total_d != total_c:
            return Response({'code': 'UNBALANCED_ENTRY', 'detail': 'Écriture déséquilibrée (Débit ≠ Crédit).'}, status=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        if not save_draft:
            closed = _ensure_period_open(org, now.date().isoformat())
            if closed:
                return Response({'code': 'PERIOD_CLOSED', 'detail': f'Période {closed.code} clôturée.'}, status=status.HTTP_409_CONFLICT)
            for acc, d, c in parsed_lines:
                _apply_account_line_balance(acc, d, c)

        entry = AccountingEntry.objects.create(
            id=gen_id('ae'),
            entry_number=f"ECR-{journal_code.replace('J-', '')[:3]}-{now.strftime('%y%m%d%H%M%S')}-{gen_id('e')[-4:].upper()}",
            organization=org,
            journal_code=journal_code,
            reference=reference,
            description=description,
            currency=currency,
            total_debit=total_d,
            total_credit=total_c,
            status='DRAFT' if save_draft else 'POSTED',
            posted_at=now,
            posted_by=request.user.full_name,
        )
        for acc, d, c in parsed_lines:
            AccountingEntryLine.objects.create(
                entry=entry,
                account_code=acc.code,
                account_name=acc.name,
                debit=d,
                credit=c,
            )
    return Response(AccountingEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('accounting.post')])
def transition_accounting_entry(request, pk: str):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    action = str(data.get('action', '')).strip().upper()
    reason = str(data.get('reason') or '').strip()

    with transaction.atomic():
        entry = AccountingEntry.objects.select_for_update().prefetch_related('lines').filter(id=pk, organization=org).first()
        if not entry:
            return Response({'code': 'NOT_FOUND', 'detail': 'Écriture introuvable.'}, status=status.HTTP_404_NOT_FOUND)

        if action == 'VALIDATE':
            if entry.status != 'DRAFT':
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'Seul un brouillon peut être validé.'}, status=status.HTTP_409_CONFLICT)
            entry.status = 'VALIDATED'
            entry.save(update_fields=['status'])
            return Response(AccountingEntrySerializer(entry).data)

        if action == 'POST':
            if entry.status not in ('DRAFT', 'VALIDATED'):
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'Transition invalide.'}, status=status.HTTP_409_CONFLICT)
            now = timezone.now()
            closed = _ensure_period_open(org, now.date().isoformat())
            if closed:
                return Response({'code': 'PERIOD_CLOSED', 'detail': f'Période {closed.code} clôturée.'}, status=status.HTTP_409_CONFLICT)
            org_accs = {a.code: a for a in AccountingAccount.objects.select_for_update().filter(organization=org)}
            for l in entry.lines.all():
                acc = org_accs.get(l.account_code)
                if acc:
                    _apply_account_line_balance(acc, to_decimal(l.debit), to_decimal(l.credit))
            entry.status = 'POSTED'
            entry.posted_at = now
            entry.posted_by = request.user.full_name
            entry.save()
            return Response(AccountingEntrySerializer(entry).data)

        if action == 'REVERSE':
            if entry.status != 'POSTED':
                return Response({'code': 'INVALID_TRANSITION', 'detail': 'Seule une écriture comptabilisée peut être contre-passée.'}, status=status.HTTP_409_CONFLICT)
            if len(reason) < 3:
                return Response({'code': 'REASON_REQUIRED', 'detail': 'Motif de contre-passation requis.'}, status=status.HTTP_400_BAD_REQUEST)
            now = timezone.now()
            closed = _ensure_period_open(org, now.date().isoformat())
            if closed:
                return Response({'code': 'PERIOD_CLOSED', 'detail': f'Période {closed.code} clôturée.'}, status=status.HTTP_409_CONFLICT)
            org_accs = {a.code: a for a in AccountingAccount.objects.select_for_update().filter(organization=org)}
            entry.status = 'REVERSED'
            entry.save(update_fields=['status'])
            counter = AccountingEntry.objects.create(
                id=gen_id('ae'),
                entry_number=f"ECR-REV-{now.strftime('%y%m%d%H%M%S')}-{gen_id('e')[-4:].upper()}",
                organization=org,
                journal_code=entry.journal_code,
                reference=f'EXT-{entry.entry_number}',
                description=f'Contre-passation {entry.entry_number} — {reason}',
                currency=entry.currency,
                total_debit=entry.total_credit,
                total_credit=entry.total_debit,
                status='POSTED',
                posted_at=now,
                posted_by=request.user.full_name,
            )
            for l in entry.lines.all():
                AccountingEntryLine.objects.create(
                    entry=counter,
                    account_code=l.account_code,
                    account_name=l.account_name,
                    debit=l.credit,
                    credit=l.debit,
                )
                acc = org_accs.get(l.account_code)
                if acc:
                    _apply_account_line_balance(acc, to_decimal(l.credit), to_decimal(l.debit))
            return Response(AccountingEntrySerializer(counter).data, status=status.HTTP_201_CREATED)

    return Response({'code': 'VALIDATION_ERROR', 'detail': 'Action comptable inconnue.'}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('accounting.view')])
def accounting_periods_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        return Response(AccountingPeriodSerializer(AccountingPeriod.objects.filter(organization=org), many=True).data)
    if not has_app_permission(request.user, 'accounting.post'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission accounting.post requise.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    code = str(data.get('code', '')).strip().upper()
    name = str(data.get('name', '')).strip()
    start_date = str(data.get('startDate', '')).strip()
    end_date = str(data.get('endDate', '')).strip()
    if not code or not name or not start_date or not end_date or end_date < start_date:
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Paramètres de période invalides.'}, status=status.HTTP_400_BAD_REQUEST)
    if AccountingPeriod.objects.filter(organization=org, code__iexact=code).exists():
        return Response({'code': 'DUPLICATE_PERIOD', 'detail': f'La période "{code}" existe déjà.'}, status=status.HTTP_409_CONFLICT)
    period = AccountingPeriod.objects.create(
        id=gen_id('per'),
        organization=org,
        code=code,
        name=name,
        start_date=start_date,
        end_date=end_date,
        status='OPEN',
    )
    return Response(AccountingPeriodSerializer(period).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('accounting.post')])
def close_accounting_period(request, pk: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    period = AccountingPeriod.objects.filter(id=pk, organization=org).first()
    if not period:
        return Response({'code': 'NOT_FOUND', 'detail': 'Période introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if period.status == 'CLOSED':
        return Response({'code': 'ALREADY_CLOSED', 'detail': 'Période déjà clôturée.'}, status=status.HTTP_409_CONFLICT)
    period.status = 'CLOSED'
    period.closed_by = request.user.full_name
    period.closed_at = timezone.now()
    period.save(update_fields=['status', 'closed_by', 'closed_at'])
    return Response(AccountingPeriodSerializer(period).data)


@api_view(['POST'])
@permission_classes([require_permission('cash.open_close')])
def reconcile_cash_session(request, pk: str):
    org = get_scoped_organization(request, request.data.get('organizationId'))
    notes = str(request.data.get('notes') or '').strip()
    with transaction.atomic():
        session = CashSession.objects.select_for_update().filter(id=pk, organization=org).first()
        if not session:
            return Response({'code': 'NOT_FOUND', 'detail': 'Session introuvable.'}, status=status.HTTP_404_NOT_FOUND)
        if session.status != 'CLOSED':
            return Response({'code': 'NOT_CLOSED', 'detail': 'La session doit être clôturée avant réconciliation.'}, status=status.HTTP_409_CONFLICT)
        if session.reconciled_at:
            return Response({'code': 'ALREADY_RECONCILED', 'detail': 'Cette session est déjà réconciliée.'}, status=status.HTTP_409_CONFLICT)
        session.reconciled_at = timezone.now()
        session.reconciled_by = request.user.full_name
        if notes:
            session.notes = f'{session.notes} | Réconcilié : {notes}' if session.notes else notes
        session.save()
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-rec-{session.id[:8]}',
            organization=org,
            branch_id=session.branch_id,
            branch_name=session.branch_name,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='CASH_SESSION_RECONCILED',
            entity='CashSession',
            entity_id=session.register_name,
            new_state=f'Réconcilié par {request.user.full_name}',
            reason=notes or 'Écart validé et réconcilié',
        )
    return Response(CashSessionSerializer(session).data)


def _ensure_payment_methods_for_org(org):
    existing = list(PaymentMethodConfig.objects.filter(organization=org))
    if existing:
        return existing
    defaults = [
        ('CASH', 'Espèces (Tiroir-caisse)', '0.00', False),
        ('CARD', 'Carte Bancaire (TPE)', '2.25', True),
        ('MONCASH', 'MonCash (Digicel)', '1.50', True),
        ('NATCASH', 'NatCash (Natcom)', '1.50', True),
        ('BANK_TRANSFER', 'Virement Bancaire', '0.00', True),
        ('CUSTOMER_CREDIT', 'Compte Crédit Client', '0.00', False),
    ]
    created = []
    for method, label, fee, req_ref in defaults:
        created.append(PaymentMethodConfig.objects.create(
            id=f'pmc-{org.id}-{method.lower()}',
            organization=org,
            method=method,
            label=label,
            is_enabled=True,
            requires_reference=req_ref,
            fee_percent=Decimal(fee),
            supported_currencies=org.supported_currencies or ['HTG', 'USD', 'EUR', 'DOP'],
        ))
    return created


@api_view(['GET', 'POST'])
@permission_classes([require_permission('sales.view')])
def payment_records_collection(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        explicit = list(PaymentRecord.objects.filter(organization=org))
        by_id = {p.id: p for p in explicit}
        results = [PaymentRecordSerializer(p).data for p in explicit]
        for sale in Sale.objects.filter(organization=org).prefetch_related('payments'):
            for p in sale.payments.all():
                if p.id not in by_id:
                    results.append({
                        'id': p.id,
                        'organizationId': org.id,
                        'saleId': sale.id,
                        'receiptNumber': sale.receipt_number,
                        'customerId': sale.customer_id,
                        'customerName': sale.customer_name,
                        'method': p.method,
                        'currency': p.currency,
                        'amount': str(p.amount),
                        'baseAmount': str(p.base_amount),
                        'baseCurrency': sale.base_currency,
                        'reference': p.reference or '-',
                        'status': 'REFUNDED' if sale.status in ('VOIDED', 'REFUNDED') else 'COMPLETED',
                        'reconciledAt': None,
                        'notes': None,
                        'paidAt': p.paid_at.isoformat(),
                    })
        results.sort(key=lambda r: r['paidAt'], reverse=True)
        return Response(results)

    if not (
        has_app_permission(request.user, 'cash.open_close')
        or has_app_permission(request.user, 'accounting.post')
        or has_app_permission(request.user, 'customers.credit')
    ):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission insuffisante.'}, status=status.HTTP_403_FORBIDDEN)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    amt = to_decimal(data.get('amount', '0'))
    if amt <= 0:
        return Response({'code': 'INVALID_AMOUNT', 'detail': 'Le montant doit être strictement positif.'}, status=status.HTTP_400_BAD_REQUEST)

    method = str(data.get('method', 'CASH')).strip().upper()
    currency = str(data.get('currency') or org.base_currency).strip().upper()
    ref = str(data.get('reference') or '').strip()
    configs = _ensure_payment_methods_for_org(org)
    cfg = next((c for c in configs if c.method == method), None)
    if cfg and not cfg.is_enabled:
        return Response({'code': 'METHOD_DISABLED', 'detail': f'Le mode {cfg.label} est désactivé.'}, status=status.HTTP_409_CONFLICT)
    if cfg and cfg.requires_reference and not ref:
        return Response({'code': 'REFERENCE_REQUIRED', 'detail': f'Référence obligatoire pour {cfg.label}.'}, status=status.HTTP_400_BAD_REQUEST)

    cust = Customer.objects.filter(id=data.get('customerId'), organization=org).first() if data.get('customerId') else None
    rates = list(ExchangeRate.objects.filter(organization=org, is_active=True))
    base_amt, _ = convert_currency(amt, currency, org.base_currency, rates)
    now = timezone.now()

    rec = PaymentRecord.objects.create(
        id=gen_id('prec'),
        organization=org,
        customer_id=cust.id if cust else None,
        customer_name=cust.name if cust else 'Encaissement divers',
        method=method,
        currency=currency,
        amount=fmt2(amt),
        base_amount=fmt2(base_amt),
        base_currency=org.base_currency,
        reference=ref or '-',
        status='COMPLETED',
        notes=str(data.get('notes') or '').strip() or None,
        paid_at=now,
    )
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-prec-{rec.id[:8]}',
        organization=org,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='PAYMENT_RECORDED',
        entity='PaymentRecord',
        entity_id=rec.reference or rec.id[:8],
        new_state=f'{rec.amount} {rec.currency} ({rec.method})',
    )
    return Response(PaymentRecordSerializer(rec).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([require_permission('sales.view')])
def reconcile_payment_record(request, pk: str):
    if not (has_app_permission(request.user, 'cash.open_close') or has_app_permission(request.user, 'accounting.post')):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission caisse ou comptabilité requise.'}, status=status.HTTP_403_FORBIDDEN)
    org = get_scoped_organization(request, request.data.get('organizationId'))
    next_status = str(request.data.get('status', 'RECONCILED')).strip().upper()
    if next_status not in ('RECONCILED', 'REFUNDED'):
        return Response({'code': 'VALIDATION_ERROR', 'detail': 'Statut cible invalide.'}, status=status.HTTP_400_BAD_REQUEST)
    notes = str(request.data.get('notes') or '').strip()

    with transaction.atomic():
        rec = PaymentRecord.objects.select_for_update().filter(id=pk, organization=org).first()
        if not rec:
            from apps.sales.models import PaymentEntry
            entry = PaymentEntry.objects.select_related('sale').filter(id=pk, sale__organization=org).first()
            if not entry:
                return Response({'code': 'NOT_FOUND', 'detail': 'Règlement introuvable.'}, status=status.HTTP_404_NOT_FOUND)
            rec = PaymentRecord.objects.create(
                id=entry.id,
                organization=org,
                sale_id=entry.sale_id,
                receipt_number=entry.sale.receipt_number,
                customer_id=entry.sale.customer_id,
                customer_name=entry.sale.customer_name,
                method=entry.method,
                currency=entry.currency,
                amount=entry.amount,
                base_amount=entry.base_amount,
                base_currency=entry.sale.base_currency,
                reference=entry.reference or '-',
                status='COMPLETED',
                paid_at=entry.paid_at,
            )
        prev_status = rec.status
        rec.status = next_status
        rec.reconciled_at = timezone.now()
        if notes:
            rec.notes = notes
        rec.save()
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-prec-{rec.id[:8]}',
            organization=org,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='PAYMENT_RECONCILED',
            entity='PaymentRecord',
            entity_id=rec.receipt_number or rec.id[:8],
            previous_state=prev_status,
            new_state=rec.status,
            reason=notes or None,
        )
    return Response(PaymentRecordSerializer(rec).data)


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def payment_methods_config(request):
    org = get_scoped_organization(request, request.data.get('organizationId') if request.method == 'PATCH' else None)
    configs = _ensure_payment_methods_for_org(org)
    if request.method == 'GET':
        return Response(PaymentMethodConfigSerializer(configs, many=True).data)
    if not has_app_permission(request.user, 'settings.manage'):
        return Response({'code': 'FORBIDDEN', 'detail': 'Permission settings.manage requise.'}, status=status.HTTP_403_FORBIDDEN)
    data = request.data
    method = str(data.get('method', '')).strip().upper()
    target = next((c for c in configs if c.method == method), None)
    if not target:
        return Response({'code': 'NOT_FOUND', 'detail': 'Mode de paiement introuvable.'}, status=status.HTTP_404_NOT_FOUND)
    if data.get('isEnabled') is False and not any(c.is_enabled and c.method != method for c in configs):
        return Response({'code': 'LAST_METHOD', 'detail': 'Au moins un mode de paiement doit rester actif.'}, status=status.HTTP_409_CONFLICT)
    if 'isEnabled' in data:
        target.is_enabled = bool(data['isEnabled'])
    if 'requiresReference' in data:
        target.requires_reference = bool(data['requiresReference'])
    if 'feePercent' in data:
        fee = to_decimal(data['feePercent'])
        if fee < 0 or fee > 25:
            return Response({'code': 'INVALID_FEE', 'detail': 'Frais invalides (0% à 25%).'}, status=status.HTTP_400_BAD_REQUEST)
        target.fee_percent = fmt2(fee)
    target.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-pmc-{target.id[:8]}',
        organization=org,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='PAYMENT_METHOD_UPDATED',
        entity='PaymentMethodConfig',
        entity_id=target.method,
        new_state=f'active={target.is_enabled}, ref={target.requires_reference}',
    )
    return Response(PaymentMethodConfigSerializer(target).data)


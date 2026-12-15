from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.catalog.models import Product, Promotion
from apps.catalog.serializers import ProductSerializer, PromotionSerializer
from apps.core.models import AuditLog, gen_id
from apps.core.permissions import require_permission
from apps.core.tenancy import get_scoped_organization
from apps.finance.models import ExchangeRate
from apps.finance.serializers import ExchangeRateSerializer
from apps.sales.models import RefundRecord, Sale
from apps.sync_engine.models import SyncConflict, SyncOutboxEvent
from apps.sync_engine.serializers import SyncConflictSerializer


from apps.sales.views import SaleDomainError, create_refund_atomic, create_sale_atomic
from apps.finance.services import AccountingDomainError


@api_view(['POST'])
@permission_classes([require_permission('sync.manage')])
def sync_push(request):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    events = data.get('events') or []
    if not isinstance(events, list):
        return Response({'code': 'INVALID_PAYLOAD', 'detail': 'Liste d’événements requise.'}, status=status.HTTP_400_BAD_REQUEST)

    synced_count = 0
    conflict_count = 0
    results = []
    now = timezone.now()

    sorted_events = sorted(events, key=lambda e: int(e.get('sequenceNumber') or 0))
    for evt in sorted_events:
        evt_uuid = str(evt.get('eventUuid') or evt.get('id') or '').strip()
        if not evt_uuid:
            continue
        event_org_id = evt.get('organizationId') or org.id
        if event_org_id != org.id:
            continue

        existing_evt = SyncOutboxEvent.objects.filter(event_uuid=evt_uuid, organization=org).first()
        if existing_evt and existing_evt.status == 'SYNCHRONIZED':
            synced_count += 1
            results.append({'eventUuid': evt_uuid, 'status': 'SYNCHRONIZED', 'entityId': existing_evt.entity_id, 'deduplicated': True})
            continue

        entity_type = str(evt.get('entityType') or 'SALE').strip().upper()
        entity_id = str(evt.get('entityId') or '').strip()
        payload = evt.get('payload') if isinstance(evt.get('payload'), dict) else {}
        final_status = 'SYNCHRONIZED'
        conflict_reason = None

        try:
            with transaction.atomic():
                if entity_type == 'SALE' and isinstance(payload.get('items'), list) and len(payload.get('items') or []) > 0:
                    idem = str(payload.get('idempotencyKey') or evt_uuid).strip()
                    sale_payload = {
                        **payload,
                        'organizationId': org.id,
                        'id': entity_id or payload.get('id'),
                    }
                    sale_obj, _created = create_sale_atomic(org, request.user, sale_payload, idem, from_offline_sync=True)
                    entity_id = sale_obj.id
                elif entity_type == 'REFUND' and payload.get('saleId') and (payload.get('amount') is not None or payload.get('refundAmount') is not None):
                    refund_obj = create_refund_atomic(org, request.user, payload, refund_id=entity_id or None)
                    entity_id = refund_obj.id
                else:
                    if entity_type == 'SALE' and entity_id:
                        Sale.objects.filter(id=entity_id, organization=org).update(sync_status='SYNCHRONIZED')
                    elif entity_type == 'REFUND' and entity_id:
                        RefundRecord.objects.filter(id=entity_id, organization=org).update(sync_status='SYNCHRONIZED')
        except (SaleDomainError, AccountingDomainError) as exc:
            final_status = 'CONFLICT'
            conflict_reason = f'{exc.code}: {exc.detail}'
            SyncConflict.objects.create(
                id=gen_id('conf'),
                organization=org,
                entity_type=entity_type,
                entity_id=entity_id or evt_uuid,
                entity_label=str(evt.get('summary') or entity_type),
                edge_value=str(evt.get('amountLabel') or payload.get('idempotencyKey') or evt_uuid),
                central_value=exc.detail,
                detected_at=now,
                status='OPEN',
            )

        SyncOutboxEvent.objects.update_or_create(
            event_uuid=evt_uuid,
            defaults={
                'id': str(evt.get('id') or gen_id('out')),
                'sequence_number': int(evt.get('sequenceNumber') or 1),
                'organization': org,
                'branch_id': str(evt.get('branchId') or ''),
                'entity_type': entity_type,
                'entity_id': entity_id,
                'summary': str(evt.get('summary') or 'Synchronisation événement'),
                'amount_label': evt.get('amountLabel'),
                'status': final_status,
                'retry_count': int(evt.get('retryCount') or 0) + (1 if final_status == 'CONFLICT' else 0),
                'payload': payload,
                'last_attempt_at': now,
            },
        )
        if final_status == 'SYNCHRONIZED':
            synced_count += 1
        else:
            conflict_count += 1
        results.append({
            'eventUuid': evt_uuid,
            'status': final_status,
            'entityId': entity_id,
            **({'error': conflict_reason} if conflict_reason else {}),
        })

    return Response({
        'syncedCount': synced_count,
        'conflictCount': conflict_count,
        'results': results,
        'serverTime': now.isoformat(),
    })


@api_view(['GET'])
@permission_classes([require_permission('pos.operate')])
def sync_pull(request):
    org = get_scoped_organization(request)
    products = Product.objects.filter(organization=org).select_related('category', 'brand').prefetch_related('variants')
    rates = ExchangeRate.objects.filter(organization=org, is_active=True)
    promotions = Promotion.objects.filter(organization=org, is_active=True)
    latest_seq = SyncOutboxEvent.objects.filter(organization=org).count()

    return Response({
        'cursor': latest_seq,
        'serverTime': timezone.now().isoformat(),
        'products': ProductSerializer(products, many=True).data,
        'exchangeRates': ExchangeRateSerializer(rates, many=True).data,
        'promotions': PromotionSerializer(promotions, many=True).data,
    })


@api_view(['GET'])
@permission_classes([require_permission('sync.manage')])
def list_conflicts(request):
    org = get_scoped_organization(request)
    qs = SyncConflict.objects.filter(organization=org)
    return Response(SyncConflictSerializer(qs, many=True).data)


@api_view(['POST'])
@permission_classes([require_permission('sync.manage')])
def resolve_conflict(request, pk: str):
    org = get_scoped_organization(request)
    resolution = request.data.get('resolution')
    if resolution not in ('RESOLVED_CENTRAL', 'RESOLVED_EDGE'):
        return Response({'code': 'INVALID_RESOLUTION', 'detail': 'Résolution invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        conflict = SyncConflict.objects.select_for_update().filter(id=pk, organization=org).first()
        if not conflict:
            return Response({'code': 'NOT_FOUND', 'detail': 'Conflit introuvable dans cette société.'}, status=status.HTTP_404_NOT_FOUND)
        conflict.status = resolution
        conflict.save(update_fields=['status'])

        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-conf-{conflict.id[:8]}',
            organization=org,
            device_id='SYNC-ENGINE',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='CONFLICT_RESOLVED',
            entity=conflict.entity_type,
            entity_id=conflict.entity_id,
            new_state=resolution,
        )

    return Response(status=status.HTTP_204_NO_CONTENT)

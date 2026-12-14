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


@api_view(['POST'])
@permission_classes([require_permission('sync.manage')])
def sync_push(request):
    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    events = data.get('events') or []
    if not isinstance(events, list):
        return Response({'code': 'INVALID_PAYLOAD', 'detail': 'Liste d’événements requise.'}, status=status.HTTP_400_BAD_REQUEST)

    synced_count = 0
    now = timezone.now()

    with transaction.atomic():
        for evt in events:
            evt_uuid = str(evt.get('eventUuid') or evt.get('id') or '').strip()
            if not evt_uuid:
                continue
            event_org_id = evt.get('organizationId') or org.id
            if event_org_id != org.id:
                continue

            obj, _created = SyncOutboxEvent.objects.update_or_create(
                event_uuid=evt_uuid,
                defaults={
                    'id': str(evt.get('id') or gen_id('out')),
                    'sequence_number': int(evt.get('sequenceNumber') or 1),
                    'organization': org,
                    'branch_id': str(evt.get('branchId') or ''),
                    'entity_type': str(evt.get('entityType') or 'SALE'),
                    'entity_id': str(evt.get('entityId') or ''),
                    'summary': str(evt.get('summary') or 'Synchronisation événement'),
                    'amount_label': evt.get('amountLabel'),
                    'status': 'SYNCHRONIZED',
                    'retry_count': int(evt.get('retryCount') or 0),
                    'payload': evt.get('payload') or {},
                    'last_attempt_at': now,
                },
            )
            if obj.entity_type == 'SALE':
                Sale.objects.filter(id=obj.entity_id, organization=org).update(sync_status='SYNCHRONIZED')
            elif obj.entity_type == 'REFUND':
                RefundRecord.objects.filter(id=obj.entity_id, organization=org).update(sync_status='SYNCHRONIZED')
            synced_count += 1

    return Response({'syncedCount': synced_count, 'serverTime': now.isoformat()})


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

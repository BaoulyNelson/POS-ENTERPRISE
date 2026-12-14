from rest_framework import serializers

from apps.sync_engine.models import SyncConflict, SyncOutboxEvent


class SyncOutboxEventSerializer(serializers.ModelSerializer):
    eventUuid = serializers.CharField(source='event_uuid')
    sequenceNumber = serializers.IntegerField(source='sequence_number')
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    entityType = serializers.CharField(source='entity_type')
    entityId = serializers.CharField(source='entity_id')
    amountLabel = serializers.CharField(source='amount_label', allow_null=True)
    retryCount = serializers.IntegerField(source='retry_count')
    createdAt = serializers.DateTimeField(source='created_at')
    lastAttemptAt = serializers.DateTimeField(source='last_attempt_at', allow_null=True)
    errorMessage = serializers.CharField(source='error_message', allow_null=True)

    class Meta:
        model = SyncOutboxEvent
        fields = [
            'id', 'eventUuid', 'sequenceNumber', 'organizationId', 'branchId',
            'entityType', 'entityId', 'summary', 'amountLabel', 'status',
            'retryCount', 'payload', 'createdAt', 'lastAttemptAt', 'errorMessage',
        ]


class SyncConflictSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    entityType = serializers.CharField(source='entity_type')
    entityId = serializers.CharField(source='entity_id')
    entityLabel = serializers.CharField(source='entity_label')
    edgeValue = serializers.CharField(source='edge_value')
    centralValue = serializers.CharField(source='central_value')
    detectedAt = serializers.DateTimeField(source='detected_at')

    class Meta:
        model = SyncConflict
        fields = [
            'id', 'organizationId', 'entityType', 'entityId', 'entityLabel',
            'edgeValue', 'centralValue', 'detectedAt', 'status',
        ]

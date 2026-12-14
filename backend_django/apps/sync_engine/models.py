from django.db import models

from apps.core.models import Organization


class SyncOutboxEvent(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    event_uuid = models.CharField(max_length=64, unique=True)
    sequence_number = models.BigIntegerField()
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='outbox_events')
    branch_id = models.CharField(max_length=64)
    entity_type = models.CharField(max_length=32)
    entity_id = models.CharField(max_length=64)
    summary = models.CharField(max_length=255)
    amount_label = models.CharField(max_length=64, blank=True, null=True)
    status = models.CharField(max_length=24, default='SYNCHRONIZED')
    retry_count = models.IntegerField(default=0)
    payload = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    last_attempt_at = models.DateTimeField(blank=True, null=True)
    error_message = models.TextField(blank=True, null=True)


class SyncConflict(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='sync_conflicts')
    entity_type = models.CharField(max_length=32)
    entity_id = models.CharField(max_length=64)
    entity_label = models.CharField(max_length=255)
    edge_value = models.CharField(max_length=255)
    central_value = models.CharField(max_length=255)
    detected_at = models.DateTimeField()
    status = models.CharField(max_length=24, default='OPEN')

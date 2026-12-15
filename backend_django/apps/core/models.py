import uuid
from django.db import models


def gen_id(prefix: str) -> str:
    return f'{prefix}-{uuid.uuid4().hex[:12]}'


class Organization(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=255)
    legal_name = models.CharField(max_length=255)
    tax_id = models.CharField(max_length=64, blank=True)
    base_currency = models.CharField(max_length=8, default='HTG')
    supported_currencies = models.JSONField(default=list)
    timezone = models.CharField(max_length=64, default='America/Port-au-Prince')
    country = models.CharField(max_length=8, default='HT')
    default_tax_rate = models.DecimalField(max_digits=6, decimal_places=2, default='10.00')
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=64, blank=True)
    email = models.EmailField(blank=True)
    logo_url = models.TextField(blank=True, default='')
    is_active = models.BooleanField(default=True)

    def __str__(self) -> str:
        return f'{self.code} — {self.name}'


class Branch(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='branches')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    city = models.CharField(max_length=120)
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=64, blank=True)
    manager_name = models.CharField(max_length=120, blank=True)
    is_main = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


class Warehouse(models.Model):
    WAREHOUSE_TYPES = [
        ('RETAIL_FLOOR', 'Retail Floor'),
        ('BACKROOM', 'Backroom'),
        ('CENTRAL_DEPOT', 'Central Depot'),
    ]
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='warehouses')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, related_name='warehouses')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=24, choices=WAREHOUSE_TYPES, default='RETAIL_FLOOR')
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


class CashRegister(models.Model):
    STATUS_CHOICES = [
        ('OPEN', 'Open'),
        ('CLOSED', 'Closed'),
        ('LOCKED', 'Locked'),
    ]
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='registers')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, related_name='registers')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='CLOSED')
    active_session_id = models.CharField(max_length=64, blank=True, null=True)
    device_id = models.CharField(max_length=64, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


class Device(models.Model):
    TYPE_CHOICES = [
        ('POS_TERMINAL', 'POS Terminal'),
        ('EDGE_SERVER', 'Edge Server'),
        ('TABLET_POS', 'Tablet POS'),
        ('BACKOFFICE_PC', 'Backoffice PC'),
    ]
    STATUS_CHOICES = [
        ('ONLINE', 'Online'),
        ('OFFLINE', 'Offline'),
        ('SYNC_PENDING', 'Sync Pending'),
    ]
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='devices')
    branch = models.ForeignKey(Branch, on_delete=models.CASCADE, related_name='devices')
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=24, choices=TYPE_CHOICES, default='POS_TERMINAL')
    os_version = models.CharField(max_length=120, blank=True)
    last_heartbeat_at = models.DateTimeField()
    sync_cursor = models.BigIntegerField(default=0)
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='ONLINE')


class AuditLog(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    correlation_id = models.CharField(max_length=64)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='audit_logs')
    branch_id = models.CharField(max_length=64, blank=True, null=True)
    branch_name = models.CharField(max_length=255, blank=True, null=True)
    device_id = models.CharField(max_length=64, default='API')
    user_id = models.CharField(max_length=64)
    user_name = models.CharField(max_length=255)
    action = models.CharField(max_length=64)
    entity = models.CharField(max_length=64)
    entity_id = models.CharField(max_length=128)
    previous_state = models.TextField(blank=True, null=True)
    new_state = models.TextField(blank=True, null=True)
    reason = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class AppNotification(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='notifications')
    severity = models.CharField(max_length=16, default='INFO')
    title = models.CharField(max_length=255)
    message = models.TextField()
    category = models.CharField(max_length=32, default='STOCK')
    read = models.BooleanField(default=False)
    target_route = models.CharField(max_length=128, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class RoleDefinition(models.Model):
    id = models.CharField(max_length=64, primary_key=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='role_definitions', null=True, blank=True)
    code = models.CharField(max_length=64)
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, null=True)
    permissions = models.JSONField(default=list)
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('organization', 'code')


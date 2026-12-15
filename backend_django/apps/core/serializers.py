from rest_framework import serializers

from apps.core.models import (
    AppNotification,
    AuditLog,
    Branch,
    CashRegister,
    Device,
    Organization,
    RoleDefinition,
    Warehouse,
)


class OrganizationSerializer(serializers.ModelSerializer):
    legalName = serializers.CharField(source='legal_name')
    taxId = serializers.CharField(source='tax_id')
    baseCurrency = serializers.CharField(source='base_currency')
    supportedCurrencies = serializers.JSONField(source='supported_currencies')
    defaultTaxRate = serializers.DecimalField(source='default_tax_rate', max_digits=6, decimal_places=2)
    logoUrl = serializers.CharField(source='logo_url', allow_blank=True, required=False)
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Organization
        fields = [
            'id', 'code', 'name', 'legalName', 'taxId', 'baseCurrency',
            'supportedCurrencies', 'timezone', 'country', 'defaultTaxRate',
            'address', 'phone', 'email', 'logoUrl', 'isActive',
        ]


class BranchSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    managerName = serializers.CharField(source='manager_name')
    isMain = serializers.BooleanField(source='is_main')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Branch
        fields = [
            'id', 'organizationId', 'code', 'name', 'city',
            'address', 'phone', 'managerName', 'isMain', 'isActive',
        ]


class WarehouseSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = Warehouse
        fields = ['id', 'organizationId', 'branchId', 'code', 'name', 'type', 'isActive']


class CashRegisterSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    activeSessionId = serializers.CharField(source='active_session_id', allow_null=True)
    deviceId = serializers.CharField(source='device_id')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = CashRegister
        fields = ['id', 'organizationId', 'branchId', 'code', 'name', 'status', 'activeSessionId', 'deviceId', 'isActive']


class DeviceSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id')
    osVersion = serializers.CharField(source='os_version')
    lastHeartbeatAt = serializers.DateTimeField(source='last_heartbeat_at')
    syncCursor = serializers.IntegerField(source='sync_cursor')

    class Meta:
        model = Device
        fields = ['id', 'organizationId', 'branchId', 'code', 'name', 'type', 'osVersion', 'lastHeartbeatAt', 'syncCursor', 'status']


class AuditLogSerializer(serializers.ModelSerializer):
    correlationId = serializers.CharField(source='correlation_id')
    organizationId = serializers.CharField(source='organization_id')
    branchId = serializers.CharField(source='branch_id', allow_null=True)
    branchName = serializers.CharField(source='branch_name', allow_null=True)
    deviceId = serializers.CharField(source='device_id')
    userId = serializers.CharField(source='user_id')
    userName = serializers.CharField(source='user_name')
    entityId = serializers.CharField(source='entity_id')
    previousState = serializers.CharField(source='previous_state', allow_null=True)
    newState = serializers.CharField(source='new_state', allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = AuditLog
        fields = [
            'id', 'correlationId', 'organizationId', 'branchId', 'branchName',
            'deviceId', 'userId', 'userName', 'action', 'entity', 'entityId',
            'previousState', 'newState', 'reason', 'createdAt',
        ]


class AppNotificationSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id')
    targetRoute = serializers.CharField(source='target_route', allow_null=True)
    createdAt = serializers.DateTimeField(source='created_at')

    class Meta:
        model = AppNotification
        fields = ['id', 'organizationId', 'severity', 'title', 'message', 'category', 'read', 'createdAt', 'targetRoute']


class RoleDefinitionSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id', allow_null=True)
    isSystem = serializers.BooleanField(source='is_system')
    isActive = serializers.BooleanField(source='is_active')

    class Meta:
        model = RoleDefinition
        fields = ['id', 'organizationId', 'code', 'name', 'description', 'permissions', 'isSystem', 'isActive']


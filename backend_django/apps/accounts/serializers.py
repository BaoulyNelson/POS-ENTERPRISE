from rest_framework import serializers

from apps.accounts.models import User
from apps.core.permissions import user_permissions


class UserSerializer(serializers.ModelSerializer):
    organizationId = serializers.CharField(source='organization_id', allow_null=True)
    branchIds = serializers.JSONField(source='branch_ids')
    defaultBranchId = serializers.CharField(source='default_branch_id')
    fullName = serializers.CharField(source='full_name')
    roleCode = serializers.CharField(source='role_code')
    roleName = serializers.CharField(source='role_name')
    permissions = serializers.SerializerMethodField()
    mfaEnabled = serializers.BooleanField(source='mfa_enabled')
    avatarUrl = serializers.CharField(source='avatar_url', allow_null=True)
    isActive = serializers.BooleanField(source='is_active')
    lastLoginAt = serializers.DateTimeField(source='last_login_at', allow_null=True)

    class Meta:
        model = User
        fields = [
            'id', 'organizationId', 'branchIds', 'defaultBranchId', 'fullName',
            'email', 'roleCode', 'roleName', 'permissions', 'mfaEnabled',
            'avatarUrl', 'isActive', 'lastLoginAt',
        ]

    def get_permissions(self, obj: User) -> list[str]:
        return user_permissions(obj)

from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.core.models import Organization


def get_scoped_organization(request, explicit_org_id: str | None = None) -> Organization:
    user = request.user
    requested_org_id = (
        explicit_org_id
        or request.query_params.get('organization')
        or request.headers.get('X-Organization-ID')
        or getattr(user, 'organization_id', None)
    )
    if not requested_org_id:
        raise ValidationError({'code': 'ORG_REQUIRED', 'detail': 'Identifiant société requis.'})

    if getattr(user, 'role_code', '') != 'SUPER_ADMIN' and requested_org_id != getattr(user, 'organization_id', None):
        raise PermissionDenied({'code': 'TENANT_ERROR', 'detail': 'Isolation multi-société violée.'})

    try:
        return Organization.objects.get(id=requested_org_id, is_active=True)
    except Organization.DoesNotExist as exc:
        raise PermissionDenied({'code': 'TENANT_ERROR', 'detail': 'Société introuvable ou inactive.'}) from exc

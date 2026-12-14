from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from apps.accounts.serializers import UserSerializer
from apps.core.models import AuditLog, Branch, Organization, gen_id
from apps.core.permissions import ROLE_PERMISSION_MAP, require_permission
from apps.core.tenancy import get_scoped_organization

ROLE_LABELS: dict[str, str] = {
    'SUPER_ADMIN': 'Super Administrateur',
    'COMPANY_ADMIN': 'Administrateur Société',
    'BRANCH_MANAGER': 'Directeur de Succursale',
    'SALES_MANAGER': 'Responsable Ventes',
    'CASHIER': 'Caissier',
    'INVENTORY_MANAGER': 'Gestionnaire Stock',
    'PURCHASING_MANAGER': 'Responsable Achats',
    'ACCOUNTANT': 'Comptable',
    'AUDITOR': 'Auditeur',
}


@api_view(['POST'])
@permission_classes([AllowAny])
def issue_token(request):
    email = str(request.data.get('email', '')).strip().lower()
    password = str(request.data.get('password', ''))

    if not email or not password:
        return Response(
            {'code': 'INVALID_CREDENTIALS', 'detail': 'Adresse e-mail et mot de passe requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user = User.objects.get(email__iexact=email)
    except User.DoesNotExist:
        return Response(
            {'code': 'INVALID_CREDENTIALS', 'detail': 'Identifiants invalides.'},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if not user.is_active or not user.check_password(password):
        return Response(
            {'code': 'INVALID_CREDENTIALS', 'detail': 'Identifiants invalides ou compte désactivé.'},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    user.last_login_at = timezone.now()
    user.save(update_fields=['last_login_at'])

    token = AccessToken.for_user(user)
    token['organization_id'] = user.organization_id
    token['role_code'] = user.role_code

    return Response({'token': str(token), 'user': UserSerializer(user).data})


@api_view(['POST'])
@permission_classes([AllowAny])
def bootstrap_admin(request):
    """One-time initial admin claim when no users exist yet."""
    email = str(request.data.get('email', '')).strip().lower()
    password = str(request.data.get('password', ''))
    full_name = str(request.data.get('fullName', 'Administrateur Principal')).strip()
    org_name = str(request.data.get('organizationName', 'Organisation Principale')).strip()

    if not email or len(password) < 8:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'E-mail valide et mot de passe (>= 8 caractères) requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        if User.objects.select_for_update().exists():
            return Response(
                {'code': 'ALREADY_INITIALIZED', 'detail': 'La plateforme dispose déjà d’un administrateur.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        org = Organization.objects.first()
        if not org:
            org = Organization.objects.create(
                id=gen_id('org'),
                code='ORG-01',
                name=org_name,
                legal_name=org_name,
                base_currency='HTG',
                supported_currencies=['HTG', 'USD', 'EUR', 'DOP'],
            )
        user = User.objects.create_superuser(
            email=email,
            password=password,
            full_name=full_name,
            organization=org,
            permissions=ROLE_PERMISSION_MAP['SUPER_ADMIN'],
        )
        token = AccessToken.for_user(user)
        return Response({'token': str(token), 'user': UserSerializer(user).data}, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([require_permission('admin.users')])
def list_users(request):
    if request.method == 'GET':
        org = get_scoped_organization(request)
        qs = User.objects.filter(organization=org)
        return Response(UserSerializer(qs, many=True).data)

    data = request.data
    org = get_scoped_organization(request, data.get('organizationId'))
    full_name = str(data.get('fullName', '')).strip()
    email = str(data.get('email', '')).strip().lower()
    role_code = str(data.get('roleCode', 'CASHIER')).strip().upper()
    invitation_mode = str(data.get('invitationMode', 'INVITE')).strip().upper()
    password = str(data.get('password', ''))
    mfa_enabled = bool(data.get('mfaEnabled', False))

    if not full_name or not email:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Nom complet et adresse e-mail requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        validate_email(email)
    except DjangoValidationError:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Adresse e-mail invalide.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if role_code not in ROLE_PERMISSION_MAP:
        return Response(
            {'code': 'INVALID_ROLE', 'detail': 'Rôle RBAC inconnu.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if role_code == 'SUPER_ADMIN' and getattr(request.user, 'role_code', '') != 'SUPER_ADMIN':
        return Response(
            {'code': 'FORBIDDEN', 'detail': 'Seul un Super Administrateur peut créer un compte Super Administrateur.'},
            status=status.HTTP_403_FORBIDDEN,
        )
    if User.objects.filter(email__iexact=email).exists():
        return Response(
            {'code': 'DUPLICATE_EMAIL', 'detail': f'Un compte avec l’adresse "{email}" existe déjà.'},
            status=status.HTTP_409_CONFLICT,
        )
    if invitation_mode == 'PASSWORD' and len(password) < 8:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Le mot de passe initial doit contenir au moins 8 caractères.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    raw_branch_ids = data.get('branchIds') or []
    valid_branches = list(Branch.objects.filter(organization=org, id__in=raw_branch_ids).values_list('id', flat=True))
    if not valid_branches:
        fallback_branch = Branch.objects.filter(organization=org).order_by('-is_main', 'code').first()
        if fallback_branch:
            valid_branches = [fallback_branch.id]

    default_branch_id = str(data.get('defaultBranchId', '')).strip()
    if default_branch_id not in valid_branches:
        default_branch_id = valid_branches[0] if valid_branches else ''

    with transaction.atomic():
        user = User.objects.create_user(
            email=email,
            password=password if invitation_mode == 'PASSWORD' else None,
            full_name=full_name,
            organization=org,
            branch_ids=valid_branches,
            default_branch_id=default_branch_id,
            role_code=role_code,
            role_name=ROLE_LABELS.get(role_code, role_code),
            permissions=ROLE_PERMISSION_MAP[role_code],
            mfa_enabled=mfa_enabled,
            is_active=True,
        )
        AuditLog.objects.create(
            id=gen_id('aud'),
            correlation_id=f'corr-usr-{user.id[:8]}',
            organization=org,
            branch_id=default_branch_id or None,
            device_id='BO-ADMIN',
            user_id=request.user.id,
            user_name=request.user.full_name,
            action='USER_INVITED' if invitation_mode == 'INVITE' else 'USER_CREATED',
            entity='User',
            entity_id=user.email,
            new_state=f'{user.full_name} ({user.role_code})',
        )

    payload = UserSerializer(user).data
    if invitation_mode == 'INVITE':
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        payload['invitationStatus'] = 'INVITED'
        payload['inviteToken'] = f'{uid}.{token}'
    else:
        payload['invitationStatus'] = 'ACTIVE'
    return Response(payload, status=status.HTTP_201_CREATED)


@api_view(['PATCH'])
@permission_classes([require_permission('admin.users')])
def update_user(request, pk: str):
    org = get_scoped_organization(request)
    try:
        target = User.objects.get(id=pk, organization=org)
    except User.DoesNotExist:
        return Response({'code': 'NOT_FOUND', 'detail': 'Utilisateur introuvable.'}, status=status.HTTP_404_NOT_FOUND)

    data = request.data
    if 'isActive' in data:
        next_active = bool(data.get('isActive'))
        if not next_active and target.id == request.user.id:
            return Response(
                {'code': 'SELF_LOCKOUT', 'detail': 'Vous ne pouvez pas désactiver votre propre compte.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target.is_active = next_active

    if 'roleCode' in data:
        role_code = str(data.get('roleCode', '')).strip().upper()
        if role_code not in ROLE_PERMISSION_MAP:
            return Response({'code': 'INVALID_ROLE', 'detail': 'Rôle RBAC inconnu.'}, status=status.HTTP_400_BAD_REQUEST)
        if role_code == 'SUPER_ADMIN' and getattr(request.user, 'role_code', '') != 'SUPER_ADMIN':
            return Response(
                {'code': 'FORBIDDEN', 'detail': 'Élévation vers Super Administrateur refusée.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        target.role_code = role_code
        target.role_name = ROLE_LABELS.get(role_code, role_code)
        target.permissions = ROLE_PERMISSION_MAP[role_code]

    if 'mfaEnabled' in data:
        target.mfa_enabled = bool(data.get('mfaEnabled'))

    target.save()
    AuditLog.objects.create(
        id=gen_id('aud'),
        correlation_id=f'corr-usr-{target.id[:8]}',
        organization=org,
        device_id='BO-ADMIN',
        user_id=request.user.id,
        user_name=request.user.full_name,
        action='USER_UPDATED',
        entity='User',
        entity_id=target.email,
        new_state=f'role={target.role_code} active={target.is_active}',
    )
    return Response(UserSerializer(target).data)


@api_view(['POST'])
@permission_classes([AllowAny])
def accept_invite(request):
    raw_token = str(request.data.get('inviteToken', '')).strip()
    password = str(request.data.get('password', ''))
    if '.' not in raw_token or len(password) < 8:
        return Response(
            {'code': 'VALIDATION_ERROR', 'detail': 'Jeton d’invitation valide et mot de passe (>= 8 caractères) requis.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    uid_b64, token = raw_token.split('.', 1)
    try:
        uid = force_str(urlsafe_base64_decode(uid_b64))
        user = User.objects.get(pk=uid)
    except Exception:
        return Response({'code': 'INVALID_TOKEN', 'detail': 'Lien d’invitation invalide.'}, status=status.HTTP_400_BAD_REQUEST)

    if not default_token_generator.check_token(user, token):
        return Response({'code': 'EXPIRED_TOKEN', 'detail': 'Lien d’invitation expiré ou déjà utilisé.'}, status=status.HTTP_400_BAD_REQUEST)

    user.set_password(password)
    user.is_active = True
    user.last_login_at = timezone.now()
    user.save(update_fields=['password', 'is_active', 'last_login_at'])

    access = AccessToken.for_user(user)
    access['organization_id'] = user.organization_id
    access['role_code'] = user.role_code
    return Response({'token': str(access), 'user': UserSerializer(user).data})

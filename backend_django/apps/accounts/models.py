from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models

from apps.core.models import Organization, gen_id
from apps.core.permissions import ROLE_PERMISSION_MAP


class UserManager(BaseUserManager):
    def create_user(self, email: str, password: str | None = None, **extra_fields):
        if not email:
            raise ValueError('Une adresse e-mail valide est requise.')
        email = self.normalize_email(email)
        role_code = extra_fields.get('role_code', 'CASHIER')
        if not extra_fields.get('permissions'):
            extra_fields['permissions'] = ROLE_PERMISSION_MAP.get(role_code, [])
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('role_code', 'SUPER_ADMIN')
        extra_fields.setdefault('role_name', 'Super Administrateur')
        extra_fields.setdefault('full_name', email.split('@')[0])
        return self.create_user(email, password, **extra_fields)


def default_user_id() -> str:
    return gen_id('usr')


class User(AbstractBaseUser, PermissionsMixin):
    id = models.CharField(max_length=64, primary_key=True, default=default_user_id)
    organization = models.ForeignKey(
        Organization,
        on_delete=models.CASCADE,
        related_name='users',
        null=True,
        blank=True,
    )
    branch_ids = models.JSONField(default=list)
    default_branch_id = models.CharField(max_length=64, blank=True)
    full_name = models.CharField(max_length=255)
    email = models.EmailField(unique=True)
    role_code = models.CharField(max_length=32, default='CASHIER')
    role_name = models.CharField(max_length=64, default='Caissier')
    permissions = models.JSONField(default=list)
    mfa_enabled = models.BooleanField(default=False)
    avatar_url = models.CharField(max_length=512, blank=True, null=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    last_login_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    def __str__(self) -> str:
        return f'{self.full_name} ({self.email})'

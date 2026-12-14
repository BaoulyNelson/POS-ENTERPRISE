from rest_framework.permissions import BasePermission

ROLE_PERMISSION_MAP: dict[str, list[str]] = {
    'SUPER_ADMIN': [
        'dashboard.view', 'pos.operate', 'pos.discount', 'pos.price_override',
        'sales.view', 'sales.refund', 'sales.export', 'catalog.view', 'catalog.manage',
        'pricing.manage', 'inventory.view', 'inventory.adjust', 'inventory.transfer',
        'purchasing.view', 'purchasing.manage', 'purchasing.approve',
        'customers.view', 'customers.credit', 'cash.view', 'cash.open_close',
        'accounting.view', 'accounting.post', 'reports.view', 'reports.export',
        'admin.users', 'admin.branches', 'admin.audit', 'sync.manage', 'settings.manage',
    ],
    'COMPANY_ADMIN': [
        'dashboard.view', 'pos.operate', 'pos.discount', 'pos.price_override',
        'sales.view', 'sales.refund', 'sales.export', 'catalog.view', 'catalog.manage',
        'pricing.manage', 'inventory.view', 'inventory.adjust', 'inventory.transfer',
        'purchasing.view', 'purchasing.manage', 'purchasing.approve',
        'customers.view', 'customers.credit', 'cash.view', 'cash.open_close',
        'accounting.view', 'accounting.post', 'reports.view', 'reports.export',
        'admin.users', 'admin.branches', 'admin.audit', 'sync.manage',
    ],
    'BRANCH_MANAGER': [
        'dashboard.view', 'pos.operate', 'pos.discount', 'pos.price_override',
        'sales.view', 'sales.refund', 'sales.export', 'catalog.view',
        'inventory.view', 'inventory.adjust', 'inventory.transfer',
        'purchasing.view', 'purchasing.manage', 'customers.view', 'customers.credit',
        'cash.view', 'cash.open_close', 'reports.view', 'sync.manage',
    ],
    'SALES_MANAGER': [
        'dashboard.view', 'pos.operate', 'pos.discount', 'pos.price_override',
        'sales.view', 'sales.refund', 'sales.export', 'catalog.view', 'pricing.manage',
        'customers.view', 'customers.credit', 'reports.view',
    ],
    'CASHIER': [
        'dashboard.view', 'pos.operate', 'sales.view', 'catalog.view',
        'customers.view', 'cash.view', 'cash.open_close',
    ],
    'INVENTORY_MANAGER': [
        'dashboard.view', 'catalog.view', 'catalog.manage', 'inventory.view',
        'inventory.adjust', 'inventory.transfer', 'purchasing.view', 'purchasing.manage',
        'reports.view',
    ],
    'PURCHASING_MANAGER': [
        'dashboard.view', 'catalog.view', 'inventory.view',
        'purchasing.view', 'purchasing.manage', 'purchasing.approve', 'reports.view',
    ],
    'ACCOUNTANT': [
        'dashboard.view', 'sales.view', 'sales.export', 'purchasing.view',
        'customers.view', 'cash.view', 'accounting.view', 'accounting.post',
        'reports.view', 'reports.export',
    ],
    'AUDITOR': [
        'dashboard.view', 'sales.view', 'catalog.view', 'inventory.view',
        'purchasing.view', 'customers.view', 'cash.view', 'accounting.view',
        'reports.view', 'admin.audit',
    ],
}


def user_permissions(user) -> list[str]:
    if not user or not getattr(user, 'is_authenticated', False):
        return []
    custom = getattr(user, 'permissions', None) or []
    if custom:
        return list(custom)
    return ROLE_PERMISSION_MAP.get(getattr(user, 'role_code', ''), [])


def has_app_permission(user, perm: str) -> bool:
    return perm in user_permissions(user)


def require_permission(perm: str):
    class _Permission(BasePermission):
        message = f"Permission '{perm}' requise pour cette opération."

        def has_permission(self, request, view) -> bool:
            return bool(
                request.user
                and request.user.is_authenticated
                and getattr(request.user, 'is_active', False)
                and has_app_permission(request.user, perm)
            )

    return _Permission

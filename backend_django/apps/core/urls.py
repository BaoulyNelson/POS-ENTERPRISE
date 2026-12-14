from django.urls import path

from apps.core import views

urlpatterns = [
    path('organizations/', views.list_organizations, name='organizations-list'),
    path('branches/', views.list_branches, name='branches-list'),
    path('warehouses/', views.list_warehouses, name='warehouses-list'),
    path('registers/', views.list_registers, name='registers-list'),
    path('devices/', views.list_devices, name='devices-list'),
    path('audit-logs/', views.list_audit_logs, name='audit-logs-list'),
    path('notifications/', views.list_notifications, name='notifications-list'),
    path('notifications/<str:pk>/read/', views.mark_notification_read, name='notification-read'),
]

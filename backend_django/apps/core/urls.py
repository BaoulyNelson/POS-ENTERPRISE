from django.urls import path

from apps.core import views

urlpatterns = [
    path('organizations/', views.list_organizations, name='organizations-list'),
    path('organizations/<str:pk>/', views.organization_detail, name='organization-detail'),
    path('branches/', views.list_branches, name='branches-list'),
    path('branches/<str:pk>/', views.branch_detail, name='branch-detail'),
    path('warehouses/', views.warehouses_collection, name='warehouses-collection'),
    path('warehouses/<str:pk>/', views.warehouse_detail, name='warehouse-detail'),
    path('registers/', views.registers_collection, name='registers-collection'),
    path('registers/<str:pk>/', views.register_detail, name='register-detail'),
    path('devices/', views.list_devices, name='devices-list'),
    path('audit-logs/', views.list_audit_logs, name='audit-logs-list'),
    path('notifications/', views.list_notifications, name='notifications-list'),
    path('notifications/read-all/', views.mark_all_notifications_read, name='notifications-read-all'),
    path('notifications/<str:pk>/read/', views.mark_notification_read, name='notification-read'),
]

from django.urls import path

from apps.accounts import views

urlpatterns = [
    path('auth/token/', views.issue_token, name='auth-token'),
    path('auth/bootstrap-admin/', views.bootstrap_admin, name='auth-bootstrap-admin'),
    path('auth/accept-invite/', views.accept_invite, name='auth-accept-invite'),
    path('auth/profile/', views.own_profile, name='auth-profile'),
    path('users/', views.list_users, name='users-list'),
    path('users/<str:pk>/', views.update_user, name='users-detail'),
    path('roles/', views.roles_collection, name='roles-collection'),
    path('roles/<str:pk>/', views.role_detail, name='role-detail'),
]

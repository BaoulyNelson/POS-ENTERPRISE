from django.urls import path

from apps.sync_engine import views

urlpatterns = [
    path('sync/push/', views.sync_push, name='sync-push'),
    path('sync/pull/', views.sync_pull, name='sync-pull'),
    path('sync/conflicts/', views.list_conflicts, name='sync-conflicts'),
    path('sync/conflicts/<str:pk>/resolve/', views.resolve_conflict, name='sync-conflict-resolve'),
]

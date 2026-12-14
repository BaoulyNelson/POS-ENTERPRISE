from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path


def health_view(_request):
    return JsonResponse({'status': 'ok', 'service': 'pos-enterprise-django'})


urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/health/', health_view, name='health'),
    path('api/v1/', include('apps.accounts.urls')),
    path('api/v1/', include('apps.core.urls')),
    path('api/v1/', include('apps.catalog.urls')),
    path('api/v1/', include('apps.inventory.urls')),
    path('api/v1/', include('apps.sales.urls')),
    path('api/v1/', include('apps.finance.urls')),
    path('api/v1/', include('apps.sync_engine.urls')),
]

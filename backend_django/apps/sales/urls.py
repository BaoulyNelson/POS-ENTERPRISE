from django.urls import path

from apps.sales import views

urlpatterns = [
    path('customers/', views.customers_collection, name='customers-collection'),
    path('sales/', views.sales_collection, name='sales-collection'),
    path('refunds/', views.refunds_collection, name='refunds-collection'),
]

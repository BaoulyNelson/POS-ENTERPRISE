from django.urls import path

from apps.sales import views

urlpatterns = [
    path('customers/', views.customers_collection, name='customers-collection'),
    path('customers/payments/', views.customer_payments_all, name='customer-payments-all'),
    path('customers/<str:pk>/', views.customer_detail, name='customer-detail'),
    path('customers/<str:pk>/payments/', views.customer_payments, name='customer-payments'),
    path('sales/', views.sales_collection, name='sales-collection'),
    path('sales/<str:pk>/void/', views.void_sale, name='sale-void'),
    path('refunds/', views.refunds_collection, name='refunds-collection'),
]

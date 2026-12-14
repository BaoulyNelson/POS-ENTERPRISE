from django.urls import path

from apps.inventory import views

urlpatterns = [
    path('stock-balances/', views.list_stock_balances, name='stock-balances-list'),
    path('stock-movements/', views.list_stock_movements, name='stock-movements-list'),
    path('stock-adjustments/', views.adjust_stock, name='stock-adjustments'),
    path('suppliers/', views.suppliers_collection, name='suppliers-collection'),
    path('purchase-orders/', views.purchase_orders_collection, name='purchase-orders-collection'),
    path('stock-transfers/', views.stock_transfers_collection, name='stock-transfers-collection'),
    path('inventory-counts/', views.inventory_counts_collection, name='inventory-counts-collection'),
]

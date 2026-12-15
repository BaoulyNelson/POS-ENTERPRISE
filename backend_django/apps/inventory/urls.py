from django.urls import path

from apps.inventory import views

urlpatterns = [
    path('stock-balances/', views.list_stock_balances, name='stock-balances-list'),
    path('stock-balances/<str:pk>/reserve/', views.reserve_stock, name='stock-balance-reserve'),
    path('stock-balances/<str:pk>/release/', views.release_stock, name='stock-balance-release'),
    path('stock-movements/', views.list_stock_movements, name='stock-movements-list'),
    path('stock-adjustments/', views.adjust_stock, name='stock-adjustments'),
    path('suppliers/', views.suppliers_collection, name='suppliers-collection'),
    path('suppliers/invoices/', views.supplier_invoices_all, name='supplier-invoices-all'),
    path('suppliers/payments/', views.supplier_payments_all, name='supplier-payments-all'),
    path('suppliers/<str:pk>/', views.supplier_detail, name='supplier-detail'),
    path('suppliers/<str:pk>/invoices/', views.supplier_invoices, name='supplier-invoices'),
    path('suppliers/<str:pk>/payments/', views.supplier_payments, name='supplier-payments'),
    path('purchase-orders/', views.purchase_orders_collection, name='purchase-orders-collection'),
    path('purchase-orders/<str:pk>/', views.purchase_order_detail, name='purchase-order-detail'),
    path('purchase-orders/<str:pk>/transition/', views.transition_purchase_order, name='purchase-order-transition'),
    path('purchase-orders/<str:pk>/receive/', views.receive_purchase_order, name='purchase-order-receive'),
    path('purchase-returns/', views.purchase_returns_collection, name='purchase-returns-collection'),
    path('stock-transfers/', views.stock_transfers_collection, name='stock-transfers-collection'),
    path('stock-transfers/<str:pk>/<str:action>/', views.stock_transfer_transition, name='stock-transfer-transition'),
    path('inventory-counts/', views.inventory_counts_collection, name='inventory-counts-collection'),
    path('inventory-counts/<str:pk>/reconcile/', views.reconcile_inventory_count, name='inventory-count-reconcile'),
]

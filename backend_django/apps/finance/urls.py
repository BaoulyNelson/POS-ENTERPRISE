from django.urls import path

from apps.finance import views

urlpatterns = [
    path('exchange-rates/', views.list_exchange_rates, name='exchange-rates-list'),
    path('cash-sessions/', views.list_cash_sessions, name='cash-sessions-list'),
    path('cash-sessions/open/', views.open_cash_session, name='cash-session-open'),
    path('cash-sessions/<str:pk>/close/', views.close_cash_session, name='cash-session-close'),
    path('cash-movements/', views.list_cash_movements, name='cash-movements-list'),
    path('expenses/', views.expenses_collection, name='expenses-collection'),
    path('accounting/accounts/', views.list_accounts, name='accounting-accounts-list'),
    path('accounting/entries/', views.list_accounting_entries, name='accounting-entries-list'),
]

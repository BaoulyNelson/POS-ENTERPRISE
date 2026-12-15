from django.urls import path

from apps.finance import views

urlpatterns = [
    path('exchange-rates/', views.exchange_rates_collection, name='exchange-rates-collection'),
    path('exchange-rates/<str:pk>/deactivate/', views.deactivate_exchange_rate, name='exchange-rate-deactivate'),
    path('cash-sessions/', views.list_cash_sessions, name='cash-sessions-list'),
    path('cash-sessions/open/', views.open_cash_session, name='cash-session-open'),
    path('cash-sessions/<str:pk>/close/', views.close_cash_session, name='cash-session-close'),
    path('cash-sessions/<str:pk>/reconcile/', views.reconcile_cash_session, name='cash-session-reconcile'),
    path('cash-movements/', views.cash_movements_collection, name='cash-movements-collection'),
    path('payment-records/', views.payment_records_collection, name='payment-records-collection'),
    path('payment-records/<str:pk>/reconcile/', views.reconcile_payment_record, name='payment-record-reconcile'),
    path('payment-methods/', views.payment_methods_config, name='payment-methods-config'),
    path('expenses/', views.expenses_collection, name='expenses-collection'),
    path('expenses/<str:pk>/', views.expense_detail, name='expense-detail'),
    path('expenses/<str:pk>/transition/', views.transition_expense, name='expense-transition'),
    path('accounting/accounts/', views.accounting_accounts_collection, name='accounting-accounts-collection'),
    path('accounting/accounts/<str:pk>/', views.accounting_account_detail, name='accounting-account-detail'),
    path('accounting/entries/', views.accounting_entries_collection, name='accounting-entries-collection'),
    path('accounting/entries/<str:pk>/transition/', views.transition_accounting_entry, name='accounting-entry-transition'),
    path('accounting/periods/', views.accounting_periods_collection, name='accounting-periods-collection'),
    path('accounting/periods/<str:pk>/close/', views.close_accounting_period, name='accounting-period-close'),
]

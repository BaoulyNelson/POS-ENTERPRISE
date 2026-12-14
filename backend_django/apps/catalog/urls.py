from django.urls import path

from apps.catalog import views

urlpatterns = [
    path('products/', views.products_collection, name='products-collection'),
    path('categories/', views.categories_collection, name='categories-collection'),
    path('brands/', views.brands_collection, name='brands-collection'),
    path('price-lists/', views.list_price_lists, name='price-lists-list'),
    path('promotions/', views.promotions_collection, name='promotions-collection'),
]

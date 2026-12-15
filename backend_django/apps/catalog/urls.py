from django.urls import path

from apps.catalog import views

urlpatterns = [
    path('products/', views.products_collection, name='products-collection'),
    path('products/bulk/', views.products_bulk, name='products-bulk'),
    path('products/import/', views.products_import, name='products-import'),
    path('products/<str:pk>/', views.product_detail, name='product-detail'),
    path('products/<str:pk>/duplicate/', views.product_duplicate, name='product-duplicate'),
    path('products/<str:pk>/variants/', views.product_variants, name='product-variants'),
    path('products/<str:pk>/variants/<str:variant_pk>/', views.product_variant_detail, name='product-variant-detail'),
    path('categories/', views.categories_collection, name='categories-collection'),
    path('categories/<str:pk>/', views.category_detail, name='category-detail'),
    path('brands/', views.brands_collection, name='brands-collection'),
    path('brands/<str:pk>/', views.brand_detail, name='brand-detail'),
    path('price-lists/', views.list_price_lists, name='price-lists-list'),
    path('promotions/', views.promotions_collection, name='promotions-collection'),
    path('promotions/<str:pk>/', views.promotion_detail, name='promotion-detail'),
]

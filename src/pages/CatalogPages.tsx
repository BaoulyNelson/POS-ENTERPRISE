import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  CurrencyDisplay,
  ErrorState,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
  PermissionGuard,
  ProductThumbnail,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import type { Brand, Category, PriceList, Product, Promotion } from '@/src/types/domain';
import { formatNumber } from '@/src/utils/money';

export function ProductsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const [catFilter, setCatFilter] = useState('ALL');

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });

  const getTotalStock = (productId: string) =>
    balances
      .filter((b) => b.productId === productId)
      .reduce((sum, b) => sum + b.quantityOnHand, 0);

  const filtered = useMemo(() => {
    if (catFilter === 'ALL') return products;
    return products.filter((p) => p.categoryId === catFilter);
  }, [products, catFilter]);

  const lowStockCount = products.filter((p) => getTotalStock(p.id) <= p.minStock).length;
  const variantsCount = products.reduce((sum, p) => sum + p.variants.length, 0);

  if (isLoading) return <LoadingState />;

  const columns: DataTableColumn<Product>[] = [
    {
      key: 'name',
      header: t('catalog.name'),
      accessor: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-3">
          <ProductThumbnail src={r.imageUrl} alt={r.name} sku={r.sku} size="sm" />
          <div className="min-w-0">
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{r.name}</div>
            <div className="text-[11px] font-mono text-slate-400">
              {r.sku} · {r.barcode}
            </div>
          </div>
        </div>
      ),
    },
    { key: 'categoryName', header: t('catalog.category'), accessor: (r) => r.categoryName },
    { key: 'brandName', header: t('catalog.brand'), accessor: (r) => r.brandName },
    {
      key: 'basePrice',
      header: t('catalog.basePrice'),
      align: 'right',
      accessor: (r) => Number(r.basePrice),
      render: (r) => <CurrencyDisplay amount={r.basePrice} currency={r.currency} className="font-semibold" />,
    },
    {
      key: 'costPrice',
      header: t('catalog.costPrice'),
      align: 'right',
      accessor: (r) => Number(r.costPrice),
      render: (r) => <CurrencyDisplay amount={r.costPrice} currency={r.currency} />,
    },
    {
      key: 'stock',
      header: t('nav.inventory'),
      align: 'right',
      accessor: (r) => getTotalStock(r.id),
      render: (r) => {
        const qty = getTotalStock(r.id);
        return (
          <span className={`font-mono font-semibold ${qty <= r.minStock ? 'text-amber-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {qty} {r.unitName}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.products')}
        subtitle="Référentiel centralisé des articles, variantes, codes-barres et tarification par société."
        actions={
          hasPermission('catalog.manage') ? (
            <button
              type="button"
              onClick={() => navigate('/products/new')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {t('catalog.newProduct')}
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Références actives" value={formatNumber(products.length, language)} />
        <KpiCard label="Variantes enregistrées" value={formatNumber(variantsCount, language)} />
        <KpiCard
          label="Sous seuil minimum"
          value={formatNumber(lowStockCount, language)}
          tone={lowStockCount > 0 ? 'warning' : 'success'}
          onClick={() => navigate('/inventory')}
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        exportFileName="catalogue_produits"
        onRowClick={(r) => navigate(`/products/${r.id}`)}
        toolbarExtra={
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="ALL">{t('pos.allCategories')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        }
      />
    </div>
  );
}

const createProductSchema = z
  .object({
    sku: z.string().min(3, 'SKU requis (min 3 car.)'),
    barcode: z.string().min(6, 'Code-barres requis (min 6 car.)'),
    name: z.string().min(3, 'Désignation requise'),
    description: z.string().optional(),
    categoryId: z.string().min(1, 'Catégorie requise'),
    brandId: z.string().min(1, 'Marque requise'),
    unitName: z.string().min(1, 'Unité requise'),
    basePrice: z.string().refine((v) => Number(v) > 0, 'Prix positif requis'),
    costPrice: z.string().refine((v) => Number(v) > 0, 'Coût positif requis'),
    taxRate: z.string().refine((v) => Number(v) >= 0, 'Taxe invalide'),
    minStock: z.coerce.number().int().min(0, 'Min >= 0'),
    maxStock: z.coerce.number().int().min(1, 'Max >= 1'),
    initialStock: z.coerce.number().int().min(0, 'Stock >= 0'),
    warehouseId: z.string().min(1, 'Entrepôt requis'),
  })
  .refine((d) => d.maxStock >= d.minStock, {
    message: 'Le stock maximum doit être supérieur ou égal au stock minimum',
    path: ['maxStock'],
  });

type CreateProductForm = z.infer<typeof createProductSchema>;

export function ProductCreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId } = useAppStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatErr, setNewCatErr] = useState<string | null>(null);
  const [creatingCat, setCreatingCat] = useState(false);

  const { data: categories = [] } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  const { data: brands = [] } = useQuery({
    queryKey: ['brands', activeOrganizationId],
    queryFn: () => apiClient.getBrands(activeOrganizationId),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses', activeOrganizationId],
    queryFn: () => apiClient.getWarehouses(activeOrganizationId),
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateProductForm>({
    resolver: zodResolver(createProductSchema) as never,
    defaultValues: {
      unitName: 'Unité',
      taxRate: '10.00',
      minStock: 10,
      maxStock: 200,
      initialStock: 25,
      categoryId: categories[0]?.id || '',
      brandId: brands[0]?.id || '',
      warehouseId: warehouses[0]?.id || '',
    },
  });

  const currentCat = watch('categoryId');
  const currentBrand = watch('brandId');
  const currentWh = watch('warehouseId');

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === currentCat)) {
      setValue('categoryId', categories[0].id);
    }
  }, [categories, currentCat, setValue]);

  useEffect(() => {
    if (brands.length > 0 && !brands.some((b) => b.id === currentBrand)) {
      setValue('brandId', brands[0].id);
    }
  }, [brands, currentBrand, setValue]);

  useEffect(() => {
    if (warehouses.length > 0 && !warehouses.some((w) => w.id === currentWh)) {
      setValue('warehouseId', warehouses[0].id);
    }
  }, [warehouses, currentWh, setValue]);

  const onSubmit = async (values: CreateProductForm) => {
    setServerError(null);
    try {
      await apiClient.createProduct({
        organizationId: activeOrganizationId,
        sku: values.sku,
        barcode: values.barcode,
        name: values.name,
        description: values.description || '',
        categoryId: values.categoryId || categories[0]?.id || 'cat-epicerie',
        brandId: values.brandId || brands[0]?.id || 'brd-kreyol',
        unitName: values.unitName,
        basePrice: values.basePrice,
        costPrice: values.costPrice,
        taxRate: values.taxRate,
        minStock: values.minStock,
        maxStock: values.maxStock,
        initialStock: values.initialStock,
        warehouseId: values.warehouseId || warehouses[0]?.id || 'wh-del-floor',
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances'] });
      navigate('/products');
    } catch (err) {
      setServerError((err as ApiError).message);
    }
  };

  const handleInlineCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewCatErr(null);
    setCreatingCat(true);
    try {
      const created = await apiClient.createCategory({
        organizationId: activeOrganizationId,
        code: newCatCode,
        name: newCatName,
      });
      queryClient.setQueryData<Category[]>(
        ['categories', activeOrganizationId],
        (prev = []) => [...prev, created]
      );
      setValue('categoryId', created.id, { shouldValidate: true });
      await queryClient.invalidateQueries({ queryKey: ['categories', activeOrganizationId] });
      setNewCatCode('');
      setNewCatName('');
      setCatModalOpen(false);
    } catch (err) {
      setNewCatErr((err as ApiError).message);
    } finally {
      setCreatingCat(false);
    }
  };

  return (
    <PermissionGuard permission="catalog.manage">
      <div className="w-full space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-xl font-display font-bold">{t('catalog.newProduct')}</h1>
            <p className="text-xs text-slate-500">Validation stricte Zod + journalisation atomique dans l’audit et le stock initial.</p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 md:p-8 space-y-6"
        >
          {serverError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded">
              {serverError}
            </div>
          )}

          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Identification & Classification
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.sku')}</label>
                <input {...register('sku')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" placeholder="CAF-NEW-01" />
                {errors.sku && <p className="text-xs text-red-600 mt-1">{errors.sku.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.barcode')}</label>
                <input {...register('barcode')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" placeholder="7450011900012" />
                {errors.barcode && <p className="text-xs text-red-600 mt-1">{errors.barcode.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.name')}</label>
                <input {...register('name')} className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" placeholder="Désignation complète du produit" />
                {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name.message}</p>}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Description commerciale</label>
              <textarea
                rows={2}
                {...register('description')}
                placeholder="Format, origine, précisions d’emballage ou notes caisse…"
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium">{t('catalog.category')}</label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCatErr(null);
                      setCatModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <Plus className="w-3 h-3" />
                    Nouvelle catégorie
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select {...register('categoryId')} className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setNewCatErr(null);
                      setCatModalOpen(true);
                    }}
                    title="Créer une catégorie"
                    aria-label="Créer une catégorie"
                    className="p-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 hover:text-blue-600 transition-colors shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                {errors.categoryId && <p className="text-xs text-red-600 mt-1">{errors.categoryId.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.brand')}</label>
                <select {...register('brandId')} className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.unit')}</label>
                <input {...register('unitName')} className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tarification & Fiscalité
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.basePrice')}</label>
                <input type="number" step="0.01" {...register('basePrice')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.basePrice && <p className="text-xs text-red-600 mt-1">{errors.basePrice.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.costPrice')}</label>
                <input type="number" step="0.01" {...register('costPrice')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.costPrice && <p className="text-xs text-red-600 mt-1">{errors.costPrice.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.taxRate')}</label>
                <input type="number" step="0.01" {...register('taxRate')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.taxRate && <p className="text-xs text-red-600 mt-1">{errors.taxRate.message}</p>}
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Seuils & Dotation Initiale
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.minStock')}</label>
                <input type="number" {...register('minStock')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.minStock && <p className="text-xs text-red-600 mt-1">{errors.minStock.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('catalog.maxStock')}</label>
                <input type="number" {...register('maxStock')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.maxStock && <p className="text-xs text-red-600 mt-1">{errors.maxStock.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Stock initial</label>
                <input type="number" {...register('initialStock')} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
                {errors.initialStock && <p className="text-xs text-red-600 mt-1">{errors.initialStock.message}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('nav.warehouses')}</label>
                <select {...register('warehouseId')} className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                {errors.warehouseId && <p className="text-xs text-red-600 mt-1">{errors.warehouseId.message}</p>}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => navigate('/products')} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={isSubmitting} className="px-5 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md">
              {t('common.save')}
            </button>
          </div>
        </form>

        <ModalShell
          open={catModalOpen}
          onClose={() => setCatModalOpen(false)}
          title="Nouvelle catégorie de produit"
          subtitle="La catégorie créée est immédiatement sélectionnée pour ce produit."
          maxWidth="max-w-md"
        >
          <form onSubmit={handleInlineCreateCategory} className="space-y-4">
            {newCatErr && (
              <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{newCatErr}</div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Code court *</label>
              <input
                type="text"
                required
                value={newCatCode}
                onChange={(e) => setNewCatCode(e.target.value.toUpperCase())}
                placeholder="EX: HYGIENE"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nom de la catégorie *</label>
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Ex: Hygiène & Entretien"
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setCatModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={creatingCat} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
                {creatingCat ? 'Création…' : 'Ajouter la catégorie'}
              </button>
            </div>
          </form>
        </ModalShell>
      </div>
    </PermissionGuard>
  );
}

export function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeOrganizationId } = useAppStore();
  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;
  const product = products.find((p) => p.id === id);
  if (!product) return <ErrorState message="Produit introuvable." onRetry={() => navigate('/products')} />;

  const productStocks = balances.filter((b) => b.productId === product.id);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <button type="button" onClick={() => navigate('/products')} className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-xl font-display font-bold">{product.name}</h1>
          <p className="text-xs font-mono text-slate-500">
            {product.sku} · {product.barcode} · {product.categoryName} · Version v{product.version}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <ProductThumbnail src={product.imageUrl} alt={product.name} sku={product.sku} />
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{product.description}</p>
          <div className="space-y-2 text-xs pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-slate-500">Prix de vente</span>
              <CurrencyDisplay amount={product.basePrice} currency={product.currency} className="font-bold" />
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Coût unitaire</span>
              <CurrencyDisplay amount={product.costPrice} currency={product.currency} />
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">TCA</span>
              <span className="font-mono">{product.taxRate}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Seuils (Min / Max)</span>
              <span className="font-mono">{product.minStock} / {product.maxStock}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold">Soldes par entrepôt</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {productStocks.map((s) => (
                <div key={s.id} className="py-3 flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{s.warehouseName}</div>
                    {s.batchNumber && <div className="font-mono text-slate-400">Lot {s.batchNumber} {s.expirationDate ? `· Exp. ${s.expirationDate}` : ''}</div>}
                  </div>
                  <div className="font-mono font-semibold text-right">
                    <div>{s.quantityAvailable} disponible(s)</div>
                    <div className="text-[11px] text-slate-400">{s.quantityOnHand} physique · {s.quantityReserved} réservé</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {product.variants.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold">Variantes associées</h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {product.variants.map((v) => (
                  <div key={v.id} className="py-2.5 flex justify-between items-center">
                    <div>
                      <div className="font-medium">{v.label}</div>
                      <div className="font-mono text-slate-400">{v.sku} · {v.barcode}</div>
                    </div>
                    <CurrencyDisplay amount={v.priceDelta} currency={product.currency} className="font-mono" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CategoriesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createCategory({
        organizationId: activeOrganizationId,
        code,
        name,
        parentId: parentId || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['categories', activeOrganizationId] });
      setCode('');
      setName('');
      setParentId('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<Category>[] = [
    { key: 'code', header: 'Code', accessor: (r) => r.code, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
    { key: 'name', header: 'Catégorie', accessor: (r) => r.name },
    { key: 'productCount', header: 'Produits', align: 'right', accessor: (r) => r.productCount },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.categories')}
        subtitle="Arborescence des familles commerciales pour le filtrage caisse et l’analytique."
        actions={
          hasPermission('catalog.manage') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvelle catégorie
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="categories" />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouvelle catégorie de produit"
        subtitle="Utilisée dans la fiche produit et les filtres du Terminal POS."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Code *</label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="EX: BOISSON"
              className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nom de la catégorie *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Boissons & Rafraîchissements"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Catégorie parente (optionnel)</label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              <option value="">Aucune (niveau racine)</option>
              {data.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function BrandsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('Haïti');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['brands', activeOrganizationId],
    queryFn: () => apiClient.getBrands(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createBrand({ organizationId: activeOrganizationId, name, country });
      await queryClient.invalidateQueries({ queryKey: ['brands', activeOrganizationId] });
      setName('');
      setCountry('Haïti');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<Brand>[] = [
    { key: 'name', header: 'Marque', accessor: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'country', header: 'Pays d’origine', accessor: (r) => r.country },
    { key: 'productCount', header: 'Références', align: 'right', accessor: (r) => r.productCount },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.brands')}
        subtitle="Marques commerciales distribuées et traçabilité d’origine."
        actions={
          hasPermission('catalog.manage') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvelle marque
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="marques" />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Ajouter une marque commerciale"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Nom de la marque *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Café Select Ayiti"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Pays d’origine *</label>
            <input
              type="text"
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function VariantsPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const rows = products.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      productName: p.name,
      sku: v.sku,
      barcode: v.barcode,
      label: v.label,
      priceDelta: v.priceDelta,
      currency: p.currency,
    }))
  );
  const cols: DataTableColumn<(typeof rows)[0]>[] = [
    { key: 'productName', header: 'Produit parent', accessor: (r) => r.productName },
    { key: 'label', header: 'Variante', accessor: (r) => r.label, render: (r) => <span className="font-semibold">{r.label}</span> },
    { key: 'sku', header: 'SKU Variante', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
    { key: 'barcode', header: 'Code-barres', accessor: (r) => r.barcode, render: (r) => <span className="font-mono">{r.barcode}</span> },
    { key: 'priceDelta', header: 'Écart prix', align: 'right', accessor: (r) => Number(r.priceDelta), render: (r) => <CurrencyDisplay amount={r.priceDelta} currency={r.currency} /> },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.variants')} subtitle="Déclinaisons de conditionnement, formats et codes-barres associés." />
      <DataTable data={rows} columns={cols} rowKey={(r) => r.id} exportFileName="variantes" />
    </div>
  );
}

export function PricingPage() {
  const { t } = useTranslation();
  const { activeOrganizationId } = useAppStore();
  const { data = [], isLoading } = useQuery({
    queryKey: ['priceLists', activeOrganizationId],
    queryFn: () => apiClient.getPriceLists(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;
  const cols: DataTableColumn<PriceList>[] = [
    { key: 'name', header: 'Grille tarifaire', accessor: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'targetSegment', header: 'Segment', accessor: (r) => r.targetSegment },
    { key: 'currency', header: 'Devise', accessor: (r) => r.currency, render: (r) => <span className="font-mono font-semibold">{r.currency}</span> },
    { key: 'discountRule', header: 'Règle appliquée', accessor: (r) => r.discountRule },
    { key: 'itemCount', header: 'Articles', align: 'right', accessor: (r) => r.itemCount },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.pricing')} subtitle="Grilles tarifaires centralisées par segment client et devise de facturation." />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="tarifs" />
    </div>
  );
}

export function PromotionsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, reportingCurrency, hasPermission } = useAppStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>('PERCENTAGE');
  const [value, setValue] = useState('10');
  const [minSubtotal, setMinSubtotal] = useState('0.00');
  const [validFrom, setValidFrom] = useState('2026-12-01');
  const [validTo, setValidTo] = useState('2027-03-31');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data = [], isLoading } = useQuery({
    queryKey: ['promotions', activeOrganizationId],
    queryFn: () => apiClient.getPromotions(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      await apiClient.createPromotion({
        organizationId: activeOrganizationId,
        code,
        name,
        type,
        value,
        minSubtotal,
        currency: reportingCurrency,
        validFrom,
        validTo,
      });
      await queryClient.invalidateQueries({ queryKey: ['promotions', activeOrganizationId] });
      setCode('');
      setName('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const cols: DataTableColumn<Promotion>[] = [
    { key: 'code', header: 'Code Promo', accessor: (r) => r.code, render: (r) => <span className="font-mono font-bold text-blue-600">{r.code}</span> },
    { key: 'name', header: 'Campagne', accessor: (r) => r.name },
    { key: 'type', header: 'Type', accessor: (r) => r.type },
    { key: 'value', header: 'Valeur', align: 'right', accessor: (r) => Number(r.value), render: (r) => <span className="font-mono">{r.type === 'PERCENTAGE' ? `${r.value}%` : `${r.value} ${r.currency}`}</span> },
    { key: 'validTo', header: 'Validité', accessor: (r) => `${r.validFrom} → ${r.validTo}` },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.promotions')}
        subtitle="Campagnes commerciales actives et codes applicables directement en caisse POS."
        actions={
          hasPermission('pricing.manage') ? (
            <button
              type="button"
              onClick={() => {
                setErr(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvelle promotion
            </button>
          ) : undefined
        }
      />
      <DataTable data={data} columns={cols} rowKey={(r) => r.id} exportFileName="promotions" />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Créer un code promotionnel"
        subtitle="Immédiatement utilisable dans la caisse POS sous réserve du montant minimum."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Code promo *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="EX: VIP2027"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Type de remise *</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT')}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                <option value="PERCENTAGE">Pourcentage (%)</option>
                <option value="FIXED_AMOUNT">Montant fixe ({reportingCurrency})</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nom de la campagne *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Offre Fidélité Fin d'Année"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Valeur *</label>
              <input
                type="number"
                step="0.01"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Sous-total minimum ({reportingCurrency})</label>
              <input
                type="number"
                step="0.01"
                value={minSubtotal}
                onChange={(e) => setMinSubtotal(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Valide du</label>
              <input
                type="date"
                required
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Au</label>
              <input
                type="date"
                required
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Création…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

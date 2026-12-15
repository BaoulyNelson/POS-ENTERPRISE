import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { CsvImportModal } from '@/src/components/ui/CsvImportModal';
import { DataTable, type DataTableColumn } from '@/src/components/ui/DataTable';
import {
  AuditTimeline,
  ConfirmDialog,
  CurrencyDisplay,
  ErrorState,
  KpiCard,
  LoadingState,
  ModalShell,
  PageHeader,
  PermissionGuard,
  ProductThumbnail,
  StatusText,
} from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import { notifyError, notifySuccess } from '@/src/store/useToastStore';
import type { Brand, Category, PriceList, Product, ProductVariant, Promotion } from '@/src/types/domain';
import { formatDateTime, formatNumber } from '@/src/utils/money';

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Format image non supporté (PNG, JPEG, WEBP, GIF uniquement).'));
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      reject(new Error('L’image dépasse la limite de 1.5 Mo.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });
}

const PRODUCT_CSV_COLUMNS = [
  'sku',
  'barcode',
  'name',
  'categoryCode',
  'brandName',
  'unitName',
  'basePrice',
  'costPrice',
  'taxRate',
  'minStock',
  'maxStock',
  'initialStock',
];

const PRODUCT_CSV_TEMPLATE = `${PRODUCT_CSV_COLUMNS.join(',')}
CAF-EX-01,7450011900111,Café Torréfié Select 250g,EPIC,Kreyol Foods,Sachet,450.00,290.00,10.00,10,150,40
JUS-MANG-500,7450011900222,Nectar Mangue 500ml,BOISS,Tropical Drinks,Bouteille,160.00,95.00,10.00,15,250,60`;

export function ProductsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const [catFilter, setCatFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ACTIVE');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);

  const [bulkCatModalOpen, setBulkCatModalOpen] = useState(false);
  const [bulkCategoryId, setBulkCategoryId] = useState('');
  const [bulkPriceModalOpen, setBulkPriceModalOpen] = useState(false);
  const [bulkPricePct, setBulkPricePct] = useState('5');
  const [confirmArchiveProduct, setConfirmArchiveProduct] = useState<Product | null>(null);
  const [bulkPendingIds, setBulkPendingIds] = useState<string[]>([]);

  const { data: products = [], isLoading, isFetching, refetch } = useQuery({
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
    return products.filter((p) => {
      if (catFilter !== 'ALL' && p.categoryId !== catFilter) return false;
      if (statusFilter === 'ACTIVE' && !p.isActive) return false;
      if (statusFilter === 'ARCHIVED' && p.isActive) return false;
      return true;
    });
  }, [products, catFilter, statusFilter]);

  const activeProducts = products.filter((p) => p.isActive);
  const lowStockCount = activeProducts.filter((p) => getTotalStock(p.id) <= p.minStock).length;
  const variantsCount = products.reduce((sum, p) => sum + p.variants.length, 0);

  const invalidateCatalog = async () => {
    await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
    await queryClient.invalidateQueries({ queryKey: ['categories', activeOrganizationId] });
    await queryClient.invalidateQueries({ queryKey: ['brands', activeOrganizationId] });
    await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
  };

  const handleDuplicate = async (p: Product) => {
    try {
      const copy = await apiClient.duplicateProduct({
        organizationId: activeOrganizationId,
        productId: p.id,
      });
      await invalidateCatalog();
      notifySuccess('Produit dupliqué', `${copy.name} (${copy.sku})`);
    } catch (err) {
      notifyError('Duplication impossible', (err as ApiError).message);
    }
  };

  const handleToggleArchive = async () => {
    if (!confirmArchiveProduct) return;
    try {
      const updated = await apiClient.archiveProduct({
        organizationId: activeOrganizationId,
        productId: confirmArchiveProduct.id,
        isActive: !confirmArchiveProduct.isActive,
      });
      await invalidateCatalog();
      notifySuccess(
        updated.isActive ? 'Produit réactivé' : 'Produit archivé',
        `${updated.name} (${updated.sku})`
      );
      setConfirmArchiveProduct(null);
    } catch (err) {
      notifyError('Opération impossible', (err as ApiError).message);
    }
  };

  const runBulkAction = async (
    action: 'ACTIVATE' | 'ARCHIVE' | 'SET_CATEGORY' | 'ADJUST_PRICE_PCT',
    ids: string[],
    extra?: { categoryId?: string; pricePercent?: string }
  ) => {
    try {
      const res = await apiClient.bulkUpdateProducts({
        organizationId: activeOrganizationId,
        productIds: ids,
        action,
        ...extra,
      });
      await invalidateCatalog();
      setSelectedIds([]);
      notifySuccess('Mise à jour groupée effectuée', `${res.updatedCount} article(s) mis à jour.`);
    } catch (err) {
      notifyError('Échec action groupée', (err as ApiError).message);
    }
  };

  if (isLoading) return <LoadingState />;

  const canManage = hasPermission('catalog.manage');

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
              {r.sku} · {r.barcode || '—'}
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
    {
      key: 'status',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => (
        <StatusText
          tone={r.isActive ? 'success' : 'neutral'}
          icon={r.isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
          label={r.isActive ? 'Actif' : 'Archivé'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            title="Ouvrir la fiche"
            onClick={() => navigate(`/products/${r.id}`)}
            className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          {canManage && (
            <>
              <button
                type="button"
                title="Dupliquer"
                onClick={() => handleDuplicate(r)}
                className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title={r.isActive ? 'Archiver' : 'Réactiver'}
                onClick={() => setConfirmArchiveProduct(r)}
                className={`p-1.5 rounded ${
                  r.isActive
                    ? 'text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800'
                    : 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-slate-800'
                }`}
              >
                {r.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.products')}
        subtitle="Référentiel centralisé des articles, variantes, codes-barres et tarification par société."
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium rounded-md transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Importer CSV
              </button>
              <button
                type="button"
                onClick={() => navigate('/products/new')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {t('catalog.newProduct')}
              </button>
            </div>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Références actives" value={formatNumber(activeProducts.length, language)} hint={`${products.length} au total`} />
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
        selectable={canManage}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        bulkActions={
          canManage
            ? [
                {
                  label: 'Activer',
                  tone: 'primary',
                  onClick: (ids) => void runBulkAction('ACTIVATE', ids),
                },
                {
                  label: 'Changer catégorie',
                  onClick: (ids) => {
                    setBulkPendingIds(ids);
                    setBulkCategoryId(categories[0]?.id || '');
                    setBulkCatModalOpen(true);
                  },
                },
                {
                  label: 'Ajuster prix (%)',
                  onClick: (ids) => {
                    setBulkPendingIds(ids);
                    setBulkPricePct('5');
                    setBulkPriceModalOpen(true);
                  },
                },
                {
                  label: 'Archiver',
                  tone: 'danger',
                  onClick: (ids) => void runBulkAction('ARCHIVE', ids),
                },
              ]
            : undefined
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
            >
              <option value="ACTIVE">Actifs uniquement</option>
              <option value="ARCHIVED">Archivés uniquement</option>
              <option value="ALL">Tous les statuts</option>
            </select>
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
          </div>
        }
      />

      <ConfirmDialog
        open={Boolean(confirmArchiveProduct)}
        title={confirmArchiveProduct?.isActive ? 'Archiver le produit' : 'Réactiver le produit'}
        message={
          confirmArchiveProduct?.isActive
            ? `Archiver « ${confirmArchiveProduct.name} » le masque de la caisse POS tout en conservant son historique de ventes et de stock.`
            : `Réactiver « ${confirmArchiveProduct?.name} » le rendra de nouveau disponible à la vente.`
        }
        confirmLabel={confirmArchiveProduct?.isActive ? 'Archiver' : 'Réactiver'}
        danger={Boolean(confirmArchiveProduct?.isActive)}
        onConfirm={() => void handleToggleArchive()}
        onCancel={() => setConfirmArchiveProduct(null)}
      />

      <ModalShell
        open={bulkCatModalOpen}
        onClose={() => setBulkCatModalOpen(false)}
        title="Réaffecter la catégorie en masse"
        subtitle={`${bulkPendingIds.length} produit(s) sélectionné(s)`}
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <select
            value={bulkCategoryId}
            onChange={(e) => setBulkCategoryId(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBulkCatModalOpen(false)} className="px-3 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={async () => {
                await runBulkAction('SET_CATEGORY', bulkPendingIds, { categoryId: bulkCategoryId });
                setBulkCatModalOpen(false);
              }}
              className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md"
            >
              Appliquer
            </button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={bulkPriceModalOpen}
        onClose={() => setBulkPriceModalOpen(false)}
        title="Ajuster les prix de vente (%)"
        subtitle={`${bulkPendingIds.length} produit(s) sélectionné(s) — ex. 10 pour +10%, -5 pour -5%`}
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <input
            type="number"
            step="0.5"
            value={bulkPricePct}
            onChange={(e) => setBulkPricePct(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBulkPriceModalOpen(false)} className="px-3 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={async () => {
                await runBulkAction('ADJUST_PRICE_PCT', bulkPendingIds, { pricePercent: bulkPricePct });
                setBulkPriceModalOpen(false);
              }}
              className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md"
            >
              Appliquer
            </button>
          </div>
        </div>
      </ModalShell>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importer des produits par CSV"
        subtitle="Les SKU en doublon ou montants invalides sont isolés dans le rapport sans bloquer les lignes valides."
        expectedColumns={['sku', 'name', 'basePrice', 'costPrice']}
        templateCsv={PRODUCT_CSV_TEMPLATE}
        templateFileName="modele_import_produits.csv"
        onImportRows={async (rows) => {
          const res = await apiClient.importProductsCsv({
            organizationId: activeOrganizationId,
            rows,
          });
          await invalidateCatalog();
          if (res.importedCount > 0) {
            notifySuccess('Import CSV terminé', `${res.importedCount} produit(s) créé(s).`);
          }
          return res;
        }}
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
  const [imageUrl, setImageUrl] = useState('');
  const [imageErr, setImageErr] = useState<string | null>(null);

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatErr, setNewCatErr] = useState<string | null>(null);
  const [creatingCat, setCreatingCat] = useState(false);

  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandCountry, setNewBrandCountry] = useState('Haïti');
  const [newBrandErr, setNewBrandErr] = useState<string | null>(null);
  const [creatingBrand, setCreatingBrand] = useState(false);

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
  const currentSku = watch('sku');
  const currentName = watch('name');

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

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageErr(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setImageUrl(dataUrl);
    } catch (err) {
      setImageErr((err as Error).message);
    }
  };

  const onSubmit = async (values: CreateProductForm) => {
    setServerError(null);
    try {
      const created = await apiClient.createProduct({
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
        imageUrl: imageUrl.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances'] });
      notifySuccess('Produit enregistré', `${created.name} (${created.sku})`);
      navigate(`/products/${created.id}`);
    } catch (err) {
      const msg = (err as ApiError).message;
      setServerError(msg);
      notifyError('Création produit refusée', msg);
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
      notifySuccess('Catégorie ajoutée', created.name);
      setNewCatCode('');
      setNewCatName('');
      setCatModalOpen(false);
    } catch (err) {
      setNewCatErr((err as ApiError).message);
    } finally {
      setCreatingCat(false);
    }
  };

  const handleInlineCreateBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewBrandErr(null);
    setCreatingBrand(true);
    try {
      const created = await apiClient.createBrand({
        organizationId: activeOrganizationId,
        name: newBrandName,
        country: newBrandCountry,
      });
      queryClient.setQueryData<Brand[]>(
        ['brands', activeOrganizationId],
        (prev = []) => [...prev, created]
      );
      setValue('brandId', created.id, { shouldValidate: true });
      await queryClient.invalidateQueries({ queryKey: ['brands', activeOrganizationId] });
      notifySuccess('Marque ajoutée', created.name);
      setNewBrandName('');
      setNewBrandCountry('Haïti');
      setBrandModalOpen(false);
    } catch (err) {
      setNewBrandErr((err as ApiError).message);
    } finally {
      setCreatingBrand(false);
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

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium mb-1">Description commerciale</label>
                <textarea
                  rows={3}
                  {...register('description')}
                  placeholder="Format, origine, précisions d’emballage ou notes caisse…"
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium">Visuel produit (URL ou fichier)</label>
                <div className="flex items-start gap-3">
                  <ProductThumbnail src={imageUrl} alt={currentName || 'Aperçu'} sku={currentSku || 'SKU'} size="lg" />
                  <div className="flex-1 space-y-2 min-w-0">
                    <input
                      type="text"
                      value={imageUrl.startsWith('data:') ? '' : imageUrl}
                      onChange={(e) => {
                        setImageErr(null);
                        setImageUrl(e.target.value);
                      }}
                      placeholder="https://... ou importer un fichier"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded cursor-pointer">
                        <Upload className="w-3 h-3" />
                        Importer PNG/JPG
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleImageFile} className="hidden" />
                      </label>
                      {imageUrl && (
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className="text-[11px] text-red-600 hover:underline"
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    {imageErr && <p className="text-[11px] text-red-600">{imageErr}</p>}
                  </div>
                </div>
              </div>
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
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium">{t('catalog.brand')}</label>
                  <button
                    type="button"
                    onClick={() => {
                      setNewBrandErr(null);
                      setBrandModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                  >
                    <Plus className="w-3 h-3" />
                    Nouvelle marque
                  </button>
                </div>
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

        <ModalShell
          open={brandModalOpen}
          onClose={() => setBrandModalOpen(false)}
          title="Nouvelle marque commerciale"
          subtitle="La marque est immédiatement associée à la fiche en cours."
          maxWidth="max-w-md"
        >
          <form onSubmit={handleInlineCreateBrand} className="space-y-4">
            {newBrandErr && (
              <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{newBrandErr}</div>
            )}
            <div>
              <label className="block text-xs font-medium mb-1">Nom de la marque *</label>
              <input
                type="text"
                required
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                placeholder="Ex: Savonnerie Ayiti"
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pays d’origine *</label>
              <input
                type="text"
                required
                value={newBrandCountry}
                onChange={(e) => setNewBrandCountry(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setBrandModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={creatingBrand} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
                {creatingBrand ? 'Création…' : 'Ajouter la marque'}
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
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission, language } = useAppStore();
  const canManage = hasPermission('catalog.manage');

  const [tab, setTab] = useState<'STOCK' | 'VARIANTS' | 'HISTORY'>('STOCK');
  const [editOpen, setEditOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  // Edit product state
  const [edSku, setEdSku] = useState('');
  const [edBarcode, setEdBarcode] = useState('');
  const [edName, setEdName] = useState('');
  const [edDesc, setEdDesc] = useState('');
  const [edCatId, setEdCatId] = useState('');
  const [edBrandId, setEdBrandId] = useState('');
  const [edUnit, setEdUnit] = useState('');
  const [edBasePrice, setEdBasePrice] = useState('');
  const [edCostPrice, setEdCostPrice] = useState('');
  const [edTaxRate, setEdTaxRate] = useState('');
  const [edMinStock, setEdMinStock] = useState('0');
  const [edMaxStock, setEdMaxStock] = useState('100');
  const [edImageUrl, setEdImageUrl] = useState('');
  const [edErr, setEdErr] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Variant modal state
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const [editingVariant, setEditingVariant] = useState<ProductVariant | null>(null);
  const [varSku, setVarSku] = useState('');
  const [varBarcode, setVarBarcode] = useState('');
  const [varLabel, setVarLabel] = useState('');
  const [varPriceDelta, setVarPriceDelta] = useState('0.00');
  const [varCostPrice, setVarCostPrice] = useState('0.00');
  const [varErr, setVarErr] = useState<string | null>(null);
  const [savingVar, setSavingVar] = useState(false);
  const [confirmDeleteVariant, setConfirmDeleteVariant] = useState<ProductVariant | null>(null);

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  const { data: brands = [] } = useQuery({
    queryKey: ['brands', activeOrganizationId],
    queryFn: () => apiClient.getBrands(activeOrganizationId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['stockBalances', activeOrganizationId],
    queryFn: () => apiClient.getStockBalances(activeOrganizationId),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ['stockMovements', activeOrganizationId],
    queryFn: () => apiClient.getStockMovements(activeOrganizationId),
  });
  const { data: auditLogs = [] } = useQuery({
    queryKey: ['auditLogs', activeOrganizationId],
    queryFn: () => apiClient.getAuditLogs(activeOrganizationId),
  });

  if (isLoading) return <LoadingState />;
  const product = products.find((p) => p.id === id);
  if (!product) return <ErrorState message="Produit introuvable." onRetry={() => navigate('/products')} />;

  const productStocks = balances.filter((b) => b.productId === product.id);
  const productMovements = movements.filter((m) => m.productId === product.id);
  const productAudit = auditLogs.filter(
    (a) => a.entityId === product.sku || a.entityId === product.id || product.variants.some((v) => v.sku === a.entityId)
  );

  const openEditModal = () => {
    setEdSku(product.sku);
    setEdBarcode(product.barcode);
    setEdName(product.name);
    setEdDesc(product.description);
    setEdCatId(product.categoryId);
    setEdBrandId(product.brandId);
    setEdUnit(product.unitName);
    setEdBasePrice(product.basePrice);
    setEdCostPrice(product.costPrice);
    setEdTaxRate(product.taxRate);
    setEdMinStock(String(product.minStock));
    setEdMaxStock(String(product.maxStock));
    setEdImageUrl(product.imageUrl || '');
    setEdErr(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEdErr(null);
    setSavingEdit(true);
    try {
      const updated = await apiClient.updateProduct({
        organizationId: activeOrganizationId,
        productId: product.id,
        sku: edSku,
        barcode: edBarcode,
        name: edName,
        description: edDesc,
        categoryId: edCatId,
        brandId: edBrandId,
        unitName: edUnit,
        basePrice: edBasePrice,
        costPrice: edCostPrice,
        taxRate: edTaxRate,
        minStock: Number(edMinStock),
        maxStock: Number(edMaxStock),
        imageUrl: edImageUrl,
      });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Fiche produit mise à jour', `${updated.name} (v${updated.version})`);
      setEditOpen(false);
    } catch (err) {
      setEdErr((err as ApiError).message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDuplicate = async () => {
    try {
      const copy = await apiClient.duplicateProduct({
        organizationId: activeOrganizationId,
        productId: product.id,
      });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['stockBalances', activeOrganizationId] });
      notifySuccess('Produit dupliqué', `${copy.name} (${copy.sku})`);
      navigate(`/products/${copy.id}`);
    } catch (err) {
      notifyError('Duplication impossible', (err as ApiError).message);
    }
  };

  const handleArchiveToggle = async () => {
    try {
      const updated = await apiClient.archiveProduct({
        organizationId: activeOrganizationId,
        productId: product.id,
        isActive: !product.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess(updated.isActive ? 'Produit réactivé' : 'Produit archivé', updated.name);
      setArchiveConfirmOpen(false);
    } catch (err) {
      notifyError('Opération impossible', (err as ApiError).message);
    }
  };

  const openVariantCreate = () => {
    setEditingVariant(null);
    setVarSku(`${product.sku}-V${product.variants.length + 1}`);
    setVarBarcode('');
    setVarLabel('');
    setVarPriceDelta('0.00');
    setVarCostPrice(product.costPrice);
    setVarErr(null);
    setVariantModalOpen(true);
  };

  const openVariantEdit = (v: ProductVariant) => {
    setEditingVariant(v);
    setVarSku(v.sku);
    setVarBarcode(v.barcode);
    setVarLabel(v.label);
    setVarPriceDelta(v.priceDelta);
    setVarCostPrice(v.costPrice);
    setVarErr(null);
    setVariantModalOpen(true);
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    setVarErr(null);
    setSavingVar(true);
    try {
      if (editingVariant) {
        await apiClient.updateProductVariant({
          organizationId: activeOrganizationId,
          productId: product.id,
          variantId: editingVariant.id,
          sku: varSku,
          barcode: varBarcode,
          label: varLabel,
          priceDelta: varPriceDelta,
          costPrice: varCostPrice,
        });
        notifySuccess('Variante mise à jour', varLabel);
      } else {
        await apiClient.addProductVariant({
          organizationId: activeOrganizationId,
          productId: product.id,
          sku: varSku,
          barcode: varBarcode,
          label: varLabel,
          priceDelta: varPriceDelta,
          costPrice: varCostPrice,
        });
        notifySuccess('Variante ajoutée', varLabel);
      }
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      setVariantModalOpen(false);
    } catch (err) {
      setVarErr((err as ApiError).message);
    } finally {
      setSavingVar(false);
    }
  };

  const handleDeleteVariant = async () => {
    if (!confirmDeleteVariant) return;
    try {
      await apiClient.deleteProductVariant({
        organizationId: activeOrganizationId,
        productId: product.id,
        variantId: confirmDeleteVariant.id,
      });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['auditLogs', activeOrganizationId] });
      notifySuccess('Variante supprimée', confirmDeleteVariant.label);
      setConfirmDeleteVariant(null);
    } catch (err) {
      notifyError('Suppression impossible', (err as ApiError).message);
      setConfirmDeleteVariant(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate('/products')} className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-display font-bold">{product.name}</h1>
              <StatusText
                tone={product.isActive ? 'success' : 'neutral'}
                label={product.isActive ? 'Actif' : 'Archivé'}
              />
            </div>
            <p className="text-xs font-mono text-slate-500">
              {product.sku} · {product.barcode || 'Sans code-barres'} · {product.categoryName} · {product.brandName} · v{product.version}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Modifier la fiche
            </button>
            <button
              type="button"
              onClick={handleDuplicate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Copy className="w-3.5 h-3.5" />
              Dupliquer
            </button>
            <button
              type="button"
              onClick={() => setArchiveConfirmOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border ${
                product.isActive
                  ? 'border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300'
                  : 'border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
              }`}
            >
              {product.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              {product.isActive ? 'Archiver' : 'Réactiver'}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <ProductThumbnail src={product.imageUrl} alt={product.name} sku={product.sku} />
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {product.description || 'Aucune description commerciale renseignée.'}
          </p>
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
              <span className="text-slate-500">TCA / Taxe</span>
              <span className="font-mono">{product.taxRate}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Unité</span>
              <span>{product.unitName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Seuils (Min / Max)</span>
              <span className="font-mono">{product.minStock} / {product.maxStock}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            {([
              { id: 'STOCK', label: `Stock & Entrepôts (${productStocks.length})` },
              { id: 'VARIANTS', label: `Variantes (${product.variants.length})` },
              { id: 'HISTORY', label: `Historique & Mouvements (${productMovements.length})` },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  tab === item.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'STOCK' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Soldes par entrepôt</h2>
                <button
                  type="button"
                  onClick={() => navigate('/inventory')}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Ajuster / Réserver en stock →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {productStocks.length === 0 && (
                  <p className="py-4 text-slate-500">Aucun stock affecté dans un entrepôt.</p>
                )}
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
          )}

          {tab === 'VARIANTS' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Déclinaisons & Conditionnements</h2>
                {canManage && (
                  <button
                    type="button"
                    onClick={openVariantCreate}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter variante
                  </button>
                )}
              </div>
              {product.variants.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">Aucune variante configurée pour ce produit.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {product.variants.map((v) => (
                    <div key={v.id} className="py-3 flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{v.label}</div>
                        <div className="font-mono text-slate-400">{v.sku} · {v.barcode || '—'} · Coût {v.costPrice} {product.currency}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold">
                          Écart <CurrencyDisplay amount={v.priceDelta} currency={product.currency} />
                        </span>
                        {canManage && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openVariantEdit(v)}
                              className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
                              title="Modifier variante"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteVariant(v)}
                              className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
                              title="Supprimer variante"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'HISTORY' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h2 className="text-sm font-semibold">Mouvements de stock récents</h2>
                {productMovements.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Aucun mouvement de stock enregistré.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {productMovements.slice(0, 20).map((m) => (
                      <div key={m.id} className="py-2.5 flex justify-between items-center gap-2">
                        <div>
                          <div className="font-medium">
                            <span className="font-mono text-blue-600">{m.movementType}</span> · {m.warehouseName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {m.referenceCode} · {m.performedBy} {m.reason ? `· ${m.reason}` : ''}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className={m.quantityDelta >= 0 ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>
                            {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Solde {m.balanceAfter} · {formatDateTime(m.createdAt, language)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
                <h2 className="text-sm font-semibold">Journal d’audit du produit</h2>
                <AuditTimeline logs={productAudit} />
              </div>
            </div>
          )}
        </div>
      </div>

      <ModalShell
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Modifier — ${product.name}`}
        subtitle="Les modifications créent une trace d’audit horodatée et incrémentent la version catalogue."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {edErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{edErr}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">SKU *</label>
              <input type="text" required value={edSku} onChange={(e) => setEdSku(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Code-barres</label>
              <input type="text" value={edBarcode} onChange={(e) => setEdBarcode(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Unité *</label>
              <input type="text" required value={edUnit} onChange={(e) => setEdUnit(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Désignation *</label>
            <input type="text" required value={edName} onChange={(e) => setEdName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <textarea rows={2} value={edDesc} onChange={(e) => setEdDesc(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Catégorie</label>
              <select value={edCatId} onChange={(e) => setEdCatId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Marque</label>
              <select value={edBrandId} onChange={(e) => setEdBrandId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950">
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Prix vente *</label>
              <input type="number" step="0.01" required value={edBasePrice} onChange={(e) => setEdBasePrice(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Coût *</label>
              <input type="number" step="0.01" required value={edCostPrice} onChange={(e) => setEdCostPrice(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Taxe %</label>
              <input type="number" step="0.01" required value={edTaxRate} onChange={(e) => setEdTaxRate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Stock min</label>
              <input type="number" min="0" required value={edMinStock} onChange={(e) => setEdMinStock(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Stock max</label>
              <input type="number" min="1" required value={edMaxStock} onChange={(e) => setEdMaxStock(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Image produit (URL ou fichier)</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={edImageUrl.startsWith('data:') ? '' : edImageUrl}
                onChange={(e) => setEdImageUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
              <label className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-md cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Fichier
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setEdImageUrl(await readImageFileAsDataUrl(f));
                    } catch (err) {
                      setEdErr((err as Error).message);
                    }
                  }}
                  className="hidden"
                />
              </label>
              {edImageUrl && (
                <button type="button" onClick={() => setEdImageUrl('')} className="text-xs text-red-600">
                  Effacer
                </button>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={savingEdit} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {savingEdit ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={variantModalOpen}
        onClose={() => setVariantModalOpen(false)}
        title={editingVariant ? 'Modifier la variante' : 'Nouvelle variante produit'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveVariant} className="space-y-4">
          {varErr && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{varErr}</div>}
          <div>
            <label className="block text-xs font-medium mb-1">Libellé (Format / Couleur / Lot) *</label>
            <input type="text" required value={varLabel} onChange={(e) => setVarLabel(e.target.value)} placeholder="Ex: Carton 12x500g" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">SKU Variante *</label>
              <input type="text" required value={varSku} onChange={(e) => setVarSku(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Code-barres</label>
              <input type="text" value={varBarcode} onChange={(e) => setVarBarcode(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Écart prix ({product.currency}) *</label>
              <input type="number" step="0.01" required value={varPriceDelta} onChange={(e) => setVarPriceDelta(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Coût d’achat ({product.currency}) *</label>
              <input type="number" step="0.01" required value={varCostPrice} onChange={(e) => setVarCostPrice(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setVariantModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={savingVar} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {savingVar ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={archiveConfirmOpen}
        title={product.isActive ? 'Archiver le produit' : 'Réactiver le produit'}
        message={
          product.isActive
            ? `Archiver « ${product.name} » le retire de la caisse POS sans altérer les ventes existantes.`
            : `Réactiver « ${product.name} » pour la vente ?`
        }
        confirmLabel={product.isActive ? 'Archiver' : 'Réactiver'}
        danger={product.isActive}
        onConfirm={() => void handleArchiveToggle()}
        onCancel={() => setArchiveConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteVariant)}
        title="Supprimer la variante"
        message={`Confirmer la suppression de la variante « ${confirmDeleteVariant?.label} » (${confirmDeleteVariant?.sku}) ? Refusée automatiquement si elle apparaît sur une vente historique.`}
        confirmLabel="Supprimer"
        danger
        onConfirm={() => void handleDeleteVariant()}
        onCancel={() => setConfirmDeleteVariant(null)}
      />
    </div>
  );
}

export function CategoriesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const canManage = hasPermission('catalog.manage');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<{ cat: Category; mode: 'ARCHIVE' | 'DELETE' } | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['categories', activeOrganizationId],
    queryFn: () => apiClient.getCategories(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setParentId('');
    setDescription('');
    setImageUrl('');
    setErr(null);
    setModalOpen(true);
  };

  const openEdit = (c: Category) => {
    setEditing(c);
    setCode(c.code);
    setName(c.name);
    setParentId(c.parentId || '');
    setDescription(c.description || '');
    setImageUrl(c.imageUrl || '');
    setErr(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editing) {
        await apiClient.updateCategory({
          organizationId: activeOrganizationId,
          categoryId: editing.id,
          code,
          name,
          parentId: parentId || undefined,
          description: description || undefined,
          imageUrl,
        });
        notifySuccess('Catégorie mise à jour', name);
      } else {
        await apiClient.createCategory({
          organizationId: activeOrganizationId,
          code,
          name,
          parentId: parentId || undefined,
          description: description || undefined,
          imageUrl: imageUrl || undefined,
        });
        notifySuccess('Catégorie créée', name);
      }
      await queryClient.invalidateQueries({ queryKey: ['categories', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget) return;
    try {
      const res = await apiClient.deleteOrArchiveCategory({
        organizationId: activeOrganizationId,
        categoryId: confirmTarget.cat.id,
        archiveOnly: confirmTarget.mode === 'ARCHIVE',
      });
      await queryClient.invalidateQueries({ queryKey: ['categories', activeOrganizationId] });
      notifySuccess(
        confirmTarget.mode === 'DELETE'
          ? 'Catégorie supprimée'
          : res.archived
          ? 'Catégorie archivée'
          : 'Catégorie réactivée',
        confirmTarget.cat.name
      );
      setConfirmTarget(null);
    } catch (error) {
      notifyError('Action impossible', (error as ApiError).message);
      setConfirmTarget(null);
    }
  };

  const parentMap = new Map<string, Category>(data.map((c) => [c.id, c]));

  const cols: DataTableColumn<Category>[] = [
    {
      key: 'code',
      header: 'Code',
      accessor: (r) => r.code,
      render: (r) => <span className="font-mono font-semibold">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Catégorie',
      accessor: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-2.5">
          {r.imageUrl && <ProductThumbnail src={r.imageUrl} alt={r.name} sku={r.code} size="sm" />}
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {r.parentId && parentMap.get(r.parentId) ? (
                <span className="text-slate-400 font-normal">{parentMap.get(r.parentId)!.name} &gt; </span>
              ) : null}
              {r.name}
            </div>
            {r.description && <div className="text-[11px] text-slate-500 line-clamp-1">{r.description}</div>}
          </div>
        </div>
      ),
    },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => ((r.isActive ?? true) ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => (
        <StatusText
          tone={(r.isActive ?? true) ? 'success' : 'neutral'}
          label={(r.isActive ?? true) ? 'Active' : 'Archivée'}
        />
      ),
    },
    { key: 'productCount', header: 'Produits', align: 'right', accessor: (r) => r.productCount },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) =>
        canManage ? (
          <div className="inline-flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => openEdit(r)}
              title="Modifier"
              className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmTarget({ cat: r, mode: 'ARCHIVE' })}
              title={(r.isActive ?? true) ? 'Archiver' : 'Réactiver'}
              className="p-1.5 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800"
            >
              {(r.isActive ?? true) ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setConfirmTarget({ cat: r, mode: 'DELETE' })}
              title="Supprimer"
              className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.categories')}
        subtitle="Arborescence des familles commerciales pour le filtrage caisse et l’analytique."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={openCreate}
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
        title={editing ? `Modifier — ${editing.name}` : 'Nouvelle catégorie de produit'}
        subtitle="Utilisée dans la fiche produit et les filtres du Terminal POS."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Code *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="BOISSON"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
            </div>
            <div className="col-span-2">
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
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Catégorie parente (optionnel)</label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              <option value="">Aucune (niveau racine)</option>
              {data
                .filter((c) => !editing || c.id !== editing.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Image (URL ou fichier)</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={imageUrl.startsWith('data:') ? '' : imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              />
              <label className="inline-flex items-center gap-1 px-2.5 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Fichier
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setImageUrl(await readImageFileAsDataUrl(f));
                    } catch (error) {
                      setErr((error as Error).message);
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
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

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.mode === 'DELETE'
            ? 'Supprimer la catégorie'
            : (confirmTarget?.cat.isActive ?? true)
            ? 'Archiver la catégorie'
            : 'Réactiver la catégorie'
        }
        message={
          confirmTarget?.mode === 'DELETE'
            ? `Supprimer définitivement « ${confirmTarget.cat.name} » ? Refusé automatiquement si des produits ou sous-catégories en dépendent.`
            : (confirmTarget?.cat.isActive ?? true)
            ? `Archiver la catégorie « ${confirmTarget?.cat.name} » ?`
            : `Réactiver la catégorie « ${confirmTarget?.cat.name} » ?`
        }
        confirmLabel={confirmTarget?.mode === 'DELETE' ? 'Supprimer' : 'Confirmer'}
        danger={confirmTarget?.mode === 'DELETE' || Boolean(confirmTarget?.cat.isActive ?? true)}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}

export function BrandsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const canManage = hasPermission('catalog.manage');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('Haïti');
  const [description, setDescription] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<{ brand: Brand; mode: 'ARCHIVE' | 'DELETE' } | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['brands', activeOrganizationId],
    queryFn: () => apiClient.getBrands(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCountry('Haïti');
    setDescription('');
    setErr(null);
    setModalOpen(true);
  };

  const openEdit = (b: Brand) => {
    setEditing(b);
    setName(b.name);
    setCountry(b.country);
    setDescription(b.description || '');
    setErr(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editing) {
        await apiClient.updateBrand({
          organizationId: activeOrganizationId,
          brandId: editing.id,
          name,
          country,
          description: description || undefined,
        });
        notifySuccess('Marque mise à jour', name);
      } else {
        await apiClient.createBrand({
          organizationId: activeOrganizationId,
          name,
          country,
          description: description || undefined,
        });
        notifySuccess('Marque créée', name);
      }
      await queryClient.invalidateQueries({ queryKey: ['brands', activeOrganizationId] });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    try {
      const res = await apiClient.deleteOrArchiveBrand({
        organizationId: activeOrganizationId,
        brandId: confirmTarget.brand.id,
        archiveOnly: confirmTarget.mode === 'ARCHIVE',
      });
      await queryClient.invalidateQueries({ queryKey: ['brands', activeOrganizationId] });
      notifySuccess(
        confirmTarget.mode === 'DELETE'
          ? 'Marque supprimée'
          : res.archived
          ? 'Marque archivée'
          : 'Marque réactivée',
        confirmTarget.brand.name
      );
      setConfirmTarget(null);
    } catch (error) {
      notifyError('Opération impossible', (error as ApiError).message);
      setConfirmTarget(null);
    }
  };

  const cols: DataTableColumn<Brand>[] = [
    {
      key: 'name',
      header: 'Marque',
      accessor: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-semibold">{r.name}</div>
          {r.description && <div className="text-[11px] text-slate-500 line-clamp-1">{r.description}</div>}
        </div>
      ),
    },
    { key: 'country', header: 'Pays d’origine', accessor: (r) => r.country },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => ((r.isActive ?? true) ? 'ACTIVE' : 'ARCHIVED'),
      render: (r) => (
        <StatusText
          tone={(r.isActive ?? true) ? 'success' : 'neutral'}
          label={(r.isActive ?? true) ? 'Active' : 'Archivée'}
        />
      ),
    },
    { key: 'productCount', header: 'Références', align: 'right', accessor: (r) => r.productCount },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) =>
        canManage ? (
          <div className="inline-flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => openEdit(r)}
              title="Modifier"
              className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmTarget({ brand: r, mode: 'ARCHIVE' })}
              title={(r.isActive ?? true) ? 'Archiver' : 'Réactiver'}
              className="p-1.5 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800"
            >
              {(r.isActive ?? true) ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setConfirmTarget({ brand: r, mode: 'DELETE' })}
              title="Supprimer"
              className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.brands')}
        subtitle="Marques commerciales distribuées et traçabilité d’origine."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={openCreate}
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
        title={editing ? `Modifier — ${editing.name}` : 'Ajouter une marque commerciale'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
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

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.mode === 'DELETE'
            ? 'Supprimer la marque'
            : (confirmTarget?.brand.isActive ?? true)
            ? 'Archiver la marque'
            : 'Réactiver la marque'
        }
        message={
          confirmTarget?.mode === 'DELETE'
            ? `Supprimer définitivement la marque « ${confirmTarget.brand.name} » ? Refusé si des produits utilisent cette marque.`
            : (confirmTarget?.brand.isActive ?? true)
            ? `Archiver la marque « ${confirmTarget?.brand.name} » ?`
            : `Réactiver la marque « ${confirmTarget?.brand.name} » ?`
        }
        confirmLabel={confirmTarget?.mode === 'DELETE' ? 'Supprimer' : 'Confirmer'}
        danger={confirmTarget?.mode === 'DELETE' || Boolean(confirmTarget?.brand.isActive ?? true)}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}

export function VariantsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeOrganizationId, hasPermission } = useAppStore();
  const canManage = hasPermission('catalog.manage');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<{ productId: string; variant: ProductVariant } | null>(null);
  const [productId, setProductId] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [label, setLabel] = useState('');
  const [priceDelta, setPriceDelta] = useState('0.00');
  const [costPrice, setCostPrice] = useState('0.00');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ productId: string; variant: ProductVariant } | null>(null);

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', activeOrganizationId],
    queryFn: () => apiClient.getProducts(activeOrganizationId),
  });
  if (isLoading) return <LoadingState />;

  const rows = products.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      productId: p.id,
      productName: p.name,
      sku: v.sku,
      barcode: v.barcode,
      label: v.label,
      priceDelta: v.priceDelta,
      costPrice: v.costPrice,
      currency: p.currency,
      variant: v,
    }))
  );

  const openCreate = () => {
    const first = products[0];
    setEditingRow(null);
    setProductId(first?.id || '');
    setSku(first ? `${first.sku}-V${first.variants.length + 1}` : '');
    setBarcode('');
    setLabel('');
    setPriceDelta('0.00');
    setCostPrice(first?.costPrice || '100.00');
    setErr(null);
    setModalOpen(true);
  };

  const openEdit = (r: (typeof rows)[0]) => {
    setEditingRow({ productId: r.productId, variant: r.variant });
    setProductId(r.productId);
    setSku(r.sku);
    setBarcode(r.barcode);
    setLabel(r.label);
    setPriceDelta(r.priceDelta);
    setCostPrice(r.costPrice);
    setErr(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editingRow) {
        await apiClient.updateProductVariant({
          organizationId: activeOrganizationId,
          productId: editingRow.productId,
          variantId: editingRow.variant.id,
          sku,
          barcode,
          label,
          priceDelta,
          costPrice,
        });
        notifySuccess('Variante mise à jour', label);
      } else {
        await apiClient.addProductVariant({
          organizationId: activeOrganizationId,
          productId,
          sku,
          barcode,
          label,
          priceDelta,
          costPrice,
        });
        notifySuccess('Variante ajoutée', label);
      }
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await apiClient.deleteProductVariant({
        organizationId: activeOrganizationId,
        productId: confirmDelete.productId,
        variantId: confirmDelete.variant.id,
      });
      await queryClient.invalidateQueries({ queryKey: ['products', activeOrganizationId] });
      notifySuccess('Variante supprimée', confirmDelete.variant.label);
      setConfirmDelete(null);
    } catch (error) {
      notifyError('Suppression refusée', (error as ApiError).message);
      setConfirmDelete(null);
    }
  };

  const cols: DataTableColumn<(typeof rows)[0]>[] = [
    {
      key: 'productName',
      header: 'Produit parent',
      accessor: (r) => r.productName,
      render: (r) => (
        <button
          type="button"
          onClick={() => navigate(`/products/${r.productId}`)}
          className="text-left font-medium text-blue-600 hover:underline"
        >
          {r.productName}
        </button>
      ),
    },
    { key: 'label', header: 'Variante', accessor: (r) => r.label, render: (r) => <span className="font-semibold">{r.label}</span> },
    { key: 'sku', header: 'SKU Variante', accessor: (r) => r.sku, render: (r) => <span className="font-mono">{r.sku}</span> },
    { key: 'barcode', header: 'Code-barres', accessor: (r) => r.barcode, render: (r) => <span className="font-mono">{r.barcode || '—'}</span> },
    { key: 'priceDelta', header: 'Écart prix', align: 'right', accessor: (r) => Number(r.priceDelta), render: (r) => <CurrencyDisplay amount={r.priceDelta} currency={r.currency} /> },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      align: 'right',
      accessor: (r) => r.id,
      render: (r) =>
        canManage ? (
          <div className="inline-flex items-center justify-end gap-1">
            <button type="button" onClick={() => openEdit(r)} className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800" title="Modifier">
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => setConfirmDelete({ productId: r.productId, variant: r.variant })} className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800" title="Supprimer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.variants')}
        subtitle="Déclinaisons de conditionnement, formats et codes-barres associés."
        actions={
          canManage && products.length > 0 ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nouvelle variante
            </button>
          ) : undefined
        }
      />
      <DataTable data={rows} columns={cols} rowKey={(r) => r.id} exportFileName="variantes" />

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRow ? 'Modifier la variante' : 'Ajouter une variante produit'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {err && <div className="p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded">{err}</div>}
          {!editingRow && (
            <div>
              <label className="block text-xs font-medium mb-1">Produit parent *</label>
              <select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  const found = products.find((p) => p.id === e.target.value);
                  if (found) setCostPrice(found.costPrice);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Libellé *</label>
            <input type="text" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex: Pack 6 bouteilles" className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">SKU Variante *</label>
              <input type="text" required value={sku} onChange={(e) => setSku(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Code-barres</label>
              <input type="text" value={barcode} onChange={(e) => setBarcode(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Écart prix *</label>
              <input type="number" step="0.01" required value={priceDelta} onChange={(e) => setPriceDelta(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Coût d’achat *</label>
              <input type="number" step="0.01" required value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md">{t('common.cancel')}</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Supprimer la variante"
        message={`Confirmer la suppression de « ${confirmDelete?.variant.label} » ?`}
        confirmLabel="Supprimer"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(null)}
      />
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
  const [editingPromo, setEditingPromo] = useState<Promotion | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<Promotion | null>(null);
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

  const openCreateModal = () => {
    setEditingPromo(null);
    setCode('');
    setName('');
    setType('PERCENTAGE');
    setValue('10');
    setMinSubtotal('0.00');
    setValidFrom('2026-12-01');
    setValidTo('2027-03-31');
    setErr(null);
    setModalOpen(true);
  };

  const openEditModal = (promo: Promotion) => {
    setEditingPromo(promo);
    setCode(promo.code);
    setName(promo.name);
    setType(promo.type);
    setValue(promo.value);
    setMinSubtotal(promo.minSubtotal);
    setValidFrom(promo.validFrom);
    setValidTo(promo.validTo);
    setErr(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      if (editingPromo) {
        await apiClient.updatePromotion({
          organizationId: activeOrganizationId,
          promotionId: editingPromo.id,
          code,
          name,
          type,
          value,
          minSubtotal,
          validFrom,
          validTo,
        });
        notifySuccess('Promotion mise à jour', `${code} — ${name}`);
      } else {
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
        notifySuccess('Promotion activée', `${code} — ${name}`);
      }
      await queryClient.invalidateQueries({ queryKey: ['promotions', activeOrganizationId] });
      setEditingPromo(null);
      setCode('');
      setName('');
      setModalOpen(false);
    } catch (error) {
      setErr((error as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    if (!confirmToggle) return;
    try {
      await apiClient.updatePromotion({
        organizationId: activeOrganizationId,
        promotionId: confirmToggle.id,
        isActive: !confirmToggle.isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['promotions', activeOrganizationId] });
      notifySuccess(
        confirmToggle.isActive ? 'Promotion archivée' : 'Promotion réactivée',
        confirmToggle.code
      );
      setConfirmToggle(null);
    } catch (error) {
      notifyError((error as ApiError).message);
      setConfirmToggle(null);
    }
  };

  const cols: DataTableColumn<Promotion>[] = [
    { key: 'code', header: 'Code Promo', accessor: (r) => r.code, render: (r) => <span className="font-mono font-bold text-blue-600">{r.code}</span> },
    { key: 'name', header: 'Campagne', accessor: (r) => r.name },
    { key: 'type', header: 'Type', accessor: (r) => r.type },
    { key: 'value', header: 'Valeur', align: 'right', accessor: (r) => Number(r.value), render: (r) => <span className="font-mono">{r.type === 'PERCENTAGE' ? `${r.value}%` : `${r.value} ${r.currency}`}</span> },
    { key: 'validTo', header: 'Validité', accessor: (r) => `${r.validFrom} → ${r.validTo}` },
    {
      key: 'isActive',
      header: 'Statut',
      accessor: (r) => (r.isActive ? 'Active' : 'Archivée'),
      render: (r) => (
        <StatusText
          label={r.isActive ? 'Active' : 'Archivée'}
          tone={r.isActive ? 'success' : 'neutral'}
        />
      ),
    },
    ...(hasPermission('pricing.manage')
      ? [
          {
            key: 'actions',
            header: 'Actions',
            accessor: (r: Promotion) => r.code,
            render: (r: Promotion) => (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => openEditModal(r)}
                  title="Modifier la promotion"
                  aria-label={`Modifier ${r.code}`}
                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmToggle(r)}
                  title={r.isActive ? 'Archiver' : 'Réactiver'}
                  aria-label={`${r.isActive ? 'Archiver' : 'Réactiver'} ${r.code}`}
                  className={`p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 ${
                    r.isActive ? 'text-amber-600' : 'text-emerald-600'
                  }`}
                >
                  {r.isActive ? <Archive className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                </button>
              </div>
            ),
          } satisfies DataTableColumn<Promotion>,
        ]
      : []),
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
              onClick={openCreateModal}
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
        onClose={() => {
          setModalOpen(false);
          setEditingPromo(null);
        }}
        title={editingPromo ? `Modifier ${editingPromo.code}` : 'Créer un code promotionnel'}
        subtitle="Immédiatement utilisable dans la caisse POS sous réserve du montant minimum."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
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
                <option value="FIXED_AMOUNT">Montant fixe ({editingPromo?.currency || reportingCurrency})</option>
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
              <label className="block text-xs font-medium mb-1">Sous-total minimum ({editingPromo?.currency || reportingCurrency})</label>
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
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingPromo(null);
              }}
              className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60">
              {saving ? 'Enregistrement…' : t('common.save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(confirmToggle)}
        title={confirmToggle?.isActive ? 'Archiver la promotion' : 'Réactiver la promotion'}
        message={`Confirmer ${confirmToggle?.isActive ? 'l’archivage' : 'la réactivation'} du code promotionnel « ${confirmToggle?.code} » ?`}
        confirmLabel={confirmToggle?.isActive ? 'Archiver' : 'Réactiver'}
        danger={confirmToggle?.isActive}
        onConfirm={() => void handleToggleActive()}
        onCancel={() => setConfirmToggle(null)}
      />
    </div>
  );
}

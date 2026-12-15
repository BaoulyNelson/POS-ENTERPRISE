import {
  type ApiError,
  createUuid,
  djangoFetch,
  getDemoDb,
  isStrictFiniteNumeric,
  isValidImageUrlOrDataUrl,
  pushAuditLog,
  requireTenantAndPermission,
} from '@/src/services/apiCore';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  Brand,
  Category,
  CurrencyCode,
  Customer,
  CustomerPayment,
  PaymentMethod,
  Product,
  ProductVariant,
  Supplier,
  SupplierInvoice,
  SupplierPayment,
} from '@/src/types/domain';
import { addMoney, compareMoney, convertCurrency, subMoney, toDecimal } from '@/src/utils/money';

function recomputeCatalogCounts(organizationId: string): void {
  const db = getDemoDb();
  const orgProducts = db.products.filter((p) => p.organizationId === organizationId && p.isActive);
  for (const c of db.categories.filter((x) => x.organizationId === organizationId)) {
    c.productCount = orgProducts.filter((p) => p.categoryId === c.id).length;
  }
  for (const b of db.brands.filter((x) => x.organizationId === organizationId)) {
    b.productCount = orgProducts.filter((p) => p.brandId === b.id).length;
  }
}

export const crudPhase1 = {
  // === PHASE 1A: PRODUCTS & VARIANTS ===
  async updateProduct(input: {
    organizationId: string;
    productId: string;
    sku?: string;
    barcode?: string;
    name?: string;
    description?: string;
    categoryId?: string;
    brandId?: string;
    unitName?: string;
    basePrice?: string;
    costPrice?: string;
    taxRate?: string;
    minStock?: number;
    maxStock?: number;
    imageUrl?: string;
    isActive?: boolean;
  }): Promise<Product> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Product>(`/products/${encodeURIComponent(input.productId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const product = db.products.find(
      (p) => p.id === input.productId && p.organizationId === input.organizationId
    );
    if (!product) {
      throw { code: 'NOT_FOUND', message: 'Produit introuvable dans cette société.', status: 404 } satisfies ApiError;
    }

    const nextSku = (input.sku ?? product.sku).trim();
    const nextName = (input.name ?? product.name).trim();
    if (nextSku.length < 2 || nextName.length < 2) {
      throw { code: 'VALIDATION_ERROR', message: 'SKU et désignation requis (min. 2 car.).', status: 400 } satisfies ApiError;
    }
    if (
      db.products.some(
        (p) =>
          p.organizationId === input.organizationId &&
          p.id !== product.id &&
          p.sku.toLowerCase() === nextSku.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_SKU', message: `Le SKU "${nextSku}" est déjà utilisé.`, status: 409 } satisfies ApiError;
    }

    const nextBasePrice = input.basePrice ?? product.basePrice;
    const nextCostPrice = input.costPrice ?? product.costPrice;
    const nextTaxRate = input.taxRate ?? product.taxRate;
    if (
      !isStrictFiniteNumeric(nextBasePrice) ||
      toDecimal(nextBasePrice).lte(0) ||
      !isStrictFiniteNumeric(nextCostPrice) ||
      toDecimal(nextCostPrice).lte(0) ||
      !isStrictFiniteNumeric(nextTaxRate) ||
      toDecimal(nextTaxRate).lt(0)
    ) {
      throw { code: 'INVALID_PRICING', message: 'Prix de vente, coût ou taxe invalide.', status: 400 } satisfies ApiError;
    }

    const nextMin = input.minStock ?? product.minStock;
    const nextMax = input.maxStock ?? product.maxStock;
    if (nextMin < 0 || nextMax < nextMin) {
      throw { code: 'INVALID_STOCK_RULES', message: 'Seuils de stock incohérents (max >= min >= 0).', status: 400 } satisfies ApiError;
    }

    if (input.imageUrl !== undefined && !isValidImageUrlOrDataUrl(input.imageUrl)) {
      throw {
        code: 'INVALID_IMAGE',
        message: 'Image invalide : URL http(s) ou PNG/JPEG/WEBP Base64 (max 1.5 Mo) attendue.',
        status: 400,
      } satisfies ApiError;
    }

    const cat = input.categoryId
      ? db.categories.find((c) => c.id === input.categoryId && c.organizationId === input.organizationId)
      : db.categories.find((c) => c.id === product.categoryId);
    const brand = input.brandId
      ? db.brands.find((b) => b.id === input.brandId && b.organizationId === input.organizationId)
      : db.brands.find((b) => b.id === product.brandId);

    if (input.categoryId && !cat) {
      throw { code: 'NOT_FOUND', message: 'Catégorie introuvable dans cette société.', status: 404 } satisfies ApiError;
    }
    if (input.brandId && !brand) {
      throw { code: 'NOT_FOUND', message: 'Marque introuvable dans cette société.', status: 404 } satisfies ApiError;
    }

    const prevState = `${product.name} · ${product.basePrice} ${product.currency} · active=${product.isActive}`;

    product.sku = nextSku;
    product.barcode = (input.barcode ?? product.barcode).trim();
    product.name = nextName;
    product.description = (input.description ?? product.description).trim();
    if (cat) {
      product.categoryId = cat.id;
      product.categoryName = cat.name;
    }
    if (brand) {
      product.brandId = brand.id;
      product.brandName = brand.name;
    }
    product.unitName = (input.unitName ?? product.unitName).trim() || 'Unité';
    product.basePrice = toDecimal(nextBasePrice).toFixed(2);
    product.costPrice = toDecimal(nextCostPrice).toFixed(2);
    product.taxRate = toDecimal(nextTaxRate).toFixed(2);
    product.minStock = Number(nextMin);
    product.maxStock = Number(nextMax);
    if (input.imageUrl !== undefined) {
      product.imageUrl = input.imageUrl.trim() || undefined;
    }
    if (input.isActive !== undefined) {
      product.isActive = Boolean(input.isActive);
    }
    product.version += 1;

    recomputeCatalogCounts(input.organizationId);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PRODUCT_UPDATED',
      entity: 'Product',
      entityId: product.sku,
      previousState: prevState,
      newState: `${product.name} · ${product.basePrice} ${product.currency} · active=${product.isActive} (v${product.version})`,
    });

    return { ...product, variants: [...product.variants] };
  },

  async archiveProduct(input: {
    organizationId: string;
    productId: string;
    isActive: boolean;
  }): Promise<Product> {
    return crudPhase1.updateProduct({
      organizationId: input.organizationId,
      productId: input.productId,
      isActive: input.isActive,
    });
  },

  async duplicateProduct(input: { organizationId: string; productId: string }): Promise<Product> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Product>(`/products/${encodeURIComponent(input.productId)}/duplicate/`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: input.organizationId }),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const source = db.products.find(
      (p) => p.id === input.productId && p.organizationId === input.organizationId
    );
    if (!source) {
      throw { code: 'NOT_FOUND', message: 'Produit source introuvable.', status: 404 } satisfies ApiError;
    }

    let suffix = 1;
    let candidateSku = `${source.sku}-CPY`;
    while (
      db.products.some(
        (p) =>
          p.organizationId === input.organizationId &&
          p.sku.toLowerCase() === candidateSku.toLowerCase()
      )
    ) {
      suffix += 1;
      candidateSku = `${source.sku}-CPY${suffix}`;
    }

    const nowIso = new Date().toISOString();
    const copy: Product = {
      ...structuredClone(source),
      id: createUuid(),
      sku: candidateSku,
      barcode: source.barcode ? `${source.barcode.slice(0, 10)}${String(Date.now()).slice(-3)}` : '',
      name: `${source.name} (Copie)`,
      variants: [],
      isActive: true,
      version: 1,
    };
    db.products.unshift(copy);

    const wh = db.warehouses.find((w) => w.organizationId === input.organizationId);
    if (wh) {
      db.stockBalances.unshift({
        id: createUuid(),
        organizationId: input.organizationId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        warehouseName: wh.name,
        productId: copy.id,
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
        updatedAt: nowIso,
      });
    }

    recomputeCatalogCounts(input.organizationId);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'PRODUCT_DUPLICATED',
      entity: 'Product',
      entityId: copy.sku,
      previousState: source.sku,
      newState: `${copy.name} (${copy.basePrice} ${copy.currency})`,
    });

    return copy;
  },

  async addProductVariant(input: {
    organizationId: string;
    productId: string;
    sku: string;
    barcode: string;
    label: string;
    priceDelta: string;
    costPrice: string;
  }): Promise<ProductVariant> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ProductVariant>(
        `/products/${encodeURIComponent(input.productId)}/variants/`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        }
      );
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const product = db.products.find(
      (p) => p.id === input.productId && p.organizationId === input.organizationId
    );
    if (!product) {
      throw { code: 'NOT_FOUND', message: 'Produit parent introuvable.', status: 404 } satisfies ApiError;
    }

    const sku = input.sku.trim();
    const label = input.label.trim();
    if (!sku || !label) {
      throw { code: 'VALIDATION_ERROR', message: 'SKU et libellé de variante requis.', status: 400 } satisfies ApiError;
    }
    if (
      !isStrictFiniteNumeric(input.priceDelta) ||
      !isStrictFiniteNumeric(input.costPrice) ||
      toDecimal(input.costPrice).lte(0)
    ) {
      throw { code: 'INVALID_PRICING', message: 'Écart de prix ou coût d’achat invalide.', status: 400 } satisfies ApiError;
    }
    if (
      db.products.some(
        (p) =>
          p.organizationId === input.organizationId &&
          (p.sku.toLowerCase() === sku.toLowerCase() ||
            p.variants.some((v) => v.sku.toLowerCase() === sku.toLowerCase()))
      )
    ) {
      throw { code: 'DUPLICATE_SKU', message: `Le SKU variante "${sku}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    const variant: ProductVariant = {
      id: createUuid(),
      sku,
      barcode: input.barcode.trim(),
      label,
      priceDelta: toDecimal(input.priceDelta).toFixed(2),
      costPrice: toDecimal(input.costPrice).toFixed(2),
    };
    product.variants.push(variant);
    product.version += 1;

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'VARIANT_CREATED',
      entity: 'ProductVariant',
      entityId: variant.sku,
      newState: `${product.name} · ${variant.label} (+${variant.priceDelta})`,
    });
    return variant;
  },

  async updateProductVariant(input: {
    organizationId: string;
    productId: string;
    variantId: string;
    sku: string;
    barcode: string;
    label: string;
    priceDelta: string;
    costPrice: string;
  }): Promise<ProductVariant> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<ProductVariant>(
        `/products/${encodeURIComponent(input.productId)}/variants/${encodeURIComponent(input.variantId)}/`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        }
      );
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const product = db.products.find(
      (p) => p.id === input.productId && p.organizationId === input.organizationId
    );
    if (!product) {
      throw { code: 'NOT_FOUND', message: 'Produit introuvable.', status: 404 } satisfies ApiError;
    }
    const variant = product.variants.find((v) => v.id === input.variantId);
    if (!variant) {
      throw { code: 'NOT_FOUND', message: 'Variante introuvable.', status: 404 } satisfies ApiError;
    }

    const sku = input.sku.trim();
    const label = input.label.trim();
    if (!sku || !label) {
      throw { code: 'VALIDATION_ERROR', message: 'SKU et libellé requis.', status: 400 } satisfies ApiError;
    }
    if (
      !isStrictFiniteNumeric(input.priceDelta) ||
      !isStrictFiniteNumeric(input.costPrice) ||
      toDecimal(input.costPrice).lte(0)
    ) {
      throw { code: 'INVALID_PRICING', message: 'Écart de prix ou coût invalide.', status: 400 } satisfies ApiError;
    }

    variant.sku = sku;
    variant.barcode = input.barcode.trim();
    variant.label = label;
    variant.priceDelta = toDecimal(input.priceDelta).toFixed(2);
    variant.costPrice = toDecimal(input.costPrice).toFixed(2);
    product.version += 1;

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'VARIANT_UPDATED',
      entity: 'ProductVariant',
      entityId: variant.sku,
      newState: `${variant.label} (${variant.priceDelta})`,
    });
    return { ...variant };
  },

  async deleteProductVariant(input: {
    organizationId: string;
    productId: string;
    variantId: string;
  }): Promise<void> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch(
        `/products/${encodeURIComponent(input.productId)}/variants/${encodeURIComponent(input.variantId)}/`,
        { method: 'DELETE' }
      );
      return;
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const product = db.products.find(
      (p) => p.id === input.productId && p.organizationId === input.organizationId
    );
    if (!product) {
      throw { code: 'NOT_FOUND', message: 'Produit introuvable.', status: 404 } satisfies ApiError;
    }
    const idx = product.variants.findIndex((v) => v.id === input.variantId);
    if (idx === -1) {
      throw { code: 'NOT_FOUND', message: 'Variante introuvable.', status: 404 } satisfies ApiError;
    }

    const hasHistoricalSale = db.sales.some(
      (s) =>
        s.organizationId === input.organizationId &&
        s.items.some((item) => item.variantId === input.variantId)
    );
    if (hasHistoricalSale) {
      throw {
        code: 'DEPENDENCY_EXISTS',
        message: 'Variante liée à des factures historiques : suppression impossible pour préserver la traçabilité.',
        status: 409,
      } satisfies ApiError;
    }

    const [removed] = product.variants.splice(idx, 1);
    product.version += 1;
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'VARIANT_DELETED',
      entity: 'ProductVariant',
      entityId: removed.sku,
      previousState: removed.label,
    });
  },

  async bulkUpdateProducts(input: {
    organizationId: string;
    productIds: string[];
    action: 'ACTIVATE' | 'ARCHIVE' | 'SET_CATEGORY' | 'ADJUST_PRICE_PCT';
    categoryId?: string;
    pricePercent?: string;
  }): Promise<{ updatedCount: number }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<{ updatedCount: number }>('/products/bulk/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    if (input.productIds.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Aucun produit sélectionné.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    let targetCat: Category | undefined;
    if (input.action === 'SET_CATEGORY') {
      targetCat = db.categories.find(
        (c) => c.id === input.categoryId && c.organizationId === input.organizationId
      );
      if (!targetCat) {
        throw { code: 'NOT_FOUND', message: 'Catégorie cible introuvable.', status: 404 } satisfies ApiError;
      }
    }

    let pctMultiplier = toDecimal('1');
    if (input.action === 'ADJUST_PRICE_PCT') {
      if (!isStrictFiniteNumeric(input.pricePercent || '')) {
        throw { code: 'INVALID_PRICING', message: 'Pourcentage d’ajustement invalide.', status: 400 } satisfies ApiError;
      }
      const pct = toDecimal(input.pricePercent || '0');
      if (pct.lte(-90) || pct.gt(500)) {
        throw { code: 'INVALID_PRICING', message: 'Variation tarifaire autorisée entre -89% et +500%.', status: 400 } satisfies ApiError;
      }
      pctMultiplier = toDecimal('1').plus(pct.div(100));
    }

    let updatedCount = 0;
    for (const id of input.productIds) {
      const p = db.products.find(
        (x) => x.id === id && x.organizationId === input.organizationId
      );
      if (!p) continue;
      if (input.action === 'ACTIVATE') p.isActive = true;
      else if (input.action === 'ARCHIVE') p.isActive = false;
      else if (input.action === 'SET_CATEGORY' && targetCat) {
        p.categoryId = targetCat.id;
        p.categoryName = targetCat.name;
      } else if (input.action === 'ADJUST_PRICE_PCT') {
        const nextPrice = toDecimal(p.basePrice).times(pctMultiplier);
        if (nextPrice.gt(0)) {
          p.basePrice = nextPrice.toFixed(2);
        }
      }
      p.version += 1;
      updatedCount += 1;
    }

    recomputeCatalogCounts(input.organizationId);
    pushAuditLog({
      organizationId: input.organizationId,
      action: `PRODUCTS_BULK_${input.action}`,
      entity: 'Product',
      entityId: `${updatedCount} refs`,
      newState: `${updatedCount} produit(s) mis à jour`,
    });

    return { updatedCount };
  },

  async importProductsCsv(input: {
    organizationId: string;
    rows: Array<Record<string, string>>;
  }): Promise<{ totalRows: number; importedCount: number; errors: Array<{ row: number; reason: string }> }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch('/products/import/', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const org = db.organizations.find((o) => o.id === input.organizationId)!;
    const defaultCat = db.categories.find((c) => c.organizationId === input.organizationId);
    const defaultBrand = db.brands.find((b) => b.organizationId === input.organizationId);
    const defaultWh = db.warehouses.find((w) => w.organizationId === input.organizationId);
    if (!defaultCat || !defaultBrand) {
      throw { code: 'CONFIG_ERROR', message: 'Créez au moins une catégorie et une marque avant l’import.', status: 400 } satisfies ApiError;
    }

    const errors: Array<{ row: number; reason: string }> = [];
    let importedCount = 0;

    input.rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const sku = (raw.sku || '').trim();
      const name = (raw.name || '').trim();
      const barcode = (raw.barcode || '').trim();
      const basePrice = (raw.basePrice || raw.base_price || '').trim();
      const costPrice = (raw.costPrice || raw.cost_price || '').trim();
      const taxRate = (raw.taxRate || raw.tax_rate || org.defaultTaxRate).trim();

      if (!sku || !name) {
        errors.push({ row: rowNum, reason: 'SKU et nom obligatoires.' });
        return;
      }
      if (
        !isStrictFiniteNumeric(basePrice) ||
        toDecimal(basePrice).lte(0) ||
        !isStrictFiniteNumeric(costPrice) ||
        toDecimal(costPrice).lte(0)
      ) {
        errors.push({ row: rowNum, reason: `Prix ou coût invalide pour ${sku}.` });
        return;
      }
      if (
        db.products.some(
          (p) => p.organizationId === input.organizationId && p.sku.toLowerCase() === sku.toLowerCase()
        )
      ) {
        errors.push({ row: rowNum, reason: `SKU en doublon : ${sku}.` });
        return;
      }

      const cat =
        db.categories.find(
          (c) =>
            c.organizationId === input.organizationId &&
            (c.code.toLowerCase() === (raw.categoryCode || '').trim().toLowerCase() ||
              c.name.toLowerCase() === (raw.categoryCode || '').trim().toLowerCase())
        ) || defaultCat;

      const brand =
        db.brands.find(
          (b) =>
            b.organizationId === input.organizationId &&
            b.name.toLowerCase() === (raw.brandName || '').trim().toLowerCase()
        ) || defaultBrand;

      const minStock = Math.max(0, parseInt(raw.minStock || '5', 10) || 5);
      const maxStock = Math.max(minStock, parseInt(raw.maxStock || '100', 10) || 100);
      const initialStock = Math.max(0, parseInt(raw.initialStock || '0', 10) || 0);

      const prod: Product = {
        id: createUuid(),
        organizationId: input.organizationId,
        sku,
        barcode,
        name,
        description: (raw.description || '').trim(),
        categoryId: cat.id,
        categoryName: cat.name,
        brandId: brand.id,
        brandName: brand.name,
        unitName: (raw.unitName || 'Unité').trim(),
        basePrice: toDecimal(basePrice).toFixed(2),
        costPrice: toDecimal(costPrice).toFixed(2),
        taxRate: isStrictFiniteNumeric(taxRate) ? toDecimal(taxRate).toFixed(2) : org.defaultTaxRate,
        currency: org.baseCurrency,
        minStock,
        maxStock,
        trackBatches: false,
        trackSerials: false,
        variants: [],
        isActive: true,
        version: 1,
      };
      db.products.unshift(prod);
      if (defaultWh) {
        db.stockBalances.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: defaultWh.branchId,
          warehouseId: defaultWh.id,
          warehouseName: defaultWh.name,
          productId: prod.id,
          quantityOnHand: initialStock,
          quantityReserved: 0,
          quantityAvailable: initialStock,
          updatedAt: new Date().toISOString(),
        });
      }
      importedCount += 1;
    });

    recomputeCatalogCounts(input.organizationId);
    if (importedCount > 0) {
      pushAuditLog({
        organizationId: input.organizationId,
        action: 'PRODUCTS_CSV_IMPORTED',
        entity: 'Product',
        entityId: `${importedCount} refs`,
        newState: `${importedCount}/${input.rows.length} importé(s)`,
      });
    }

    return { totalRows: input.rows.length, importedCount, errors };
  },

  // === PHASE 1B: CATEGORIES & BRANDS ===
  async updateCategory(input: {
    organizationId: string;
    categoryId: string;
    code: string;
    name: string;
    parentId?: string;
    description?: string;
    imageUrl?: string;
    isActive?: boolean;
  }): Promise<Category> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Category>(`/categories/${encodeURIComponent(input.categoryId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const cat = db.categories.find(
      (c) => c.id === input.categoryId && c.organizationId === input.organizationId
    );
    if (!cat) {
      throw { code: 'NOT_FOUND', message: 'Catégorie introuvable.', status: 404 } satisfies ApiError;
    }

    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code || !name) {
      throw { code: 'VALIDATION_ERROR', message: 'Code et nom de catégorie requis.', status: 400 } satisfies ApiError;
    }
    if (input.parentId === cat.id) {
      throw { code: 'INVALID_HIERARCHY', message: 'Une catégorie ne peut pas être son propre parent.', status: 400 } satisfies ApiError;
    }
    if (input.imageUrl !== undefined && !isValidImageUrlOrDataUrl(input.imageUrl)) {
      throw { code: 'INVALID_IMAGE', message: 'URL ou image catégorie invalide.', status: 400 } satisfies ApiError;
    }
    if (
      db.categories.some(
        (c) =>
          c.organizationId === input.organizationId &&
          c.id !== cat.id &&
          (c.code.toLowerCase() === code.toLowerCase() || c.name.toLowerCase() === name.toLowerCase())
      )
    ) {
      throw { code: 'DUPLICATE_CATEGORY', message: `Le code ou nom "${name}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    cat.code = code;
    cat.name = name;
    cat.parentId = input.parentId || undefined;
    cat.description = input.description?.trim() || undefined;
    if (input.imageUrl !== undefined) cat.imageUrl = input.imageUrl.trim() || undefined;
    if (input.isActive !== undefined) cat.isActive = Boolean(input.isActive);

    for (const p of db.products.filter((x) => x.organizationId === input.organizationId && x.categoryId === cat.id)) {
      p.categoryName = cat.name;
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'CATEGORY_UPDATED',
      entity: 'Category',
      entityId: cat.code,
      newState: `${cat.name} (active=${cat.isActive ?? true})`,
    });
    return { ...cat };
  },

  async deleteOrArchiveCategory(input: {
    organizationId: string;
    categoryId: string;
    archiveOnly?: boolean;
  }): Promise<{ archived: boolean }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch(
        `/categories/${encodeURIComponent(input.categoryId)}/${input.archiveOnly ? '?archive=1' : ''}`,
        { method: 'DELETE' }
      );
      return { archived: Boolean(input.archiveOnly) };
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const idx = db.categories.findIndex(
      (c) => c.id === input.categoryId && c.organizationId === input.organizationId
    );
    if (idx === -1) {
      throw { code: 'NOT_FOUND', message: 'Catégorie introuvable.', status: 404 } satisfies ApiError;
    }
    const cat = db.categories[idx];
    const hasProducts = db.products.some(
      (p) => p.organizationId === input.organizationId && p.categoryId === cat.id
    );
    const hasChildren = db.categories.some(
      (c) => c.organizationId === input.organizationId && c.parentId === cat.id
    );

    if (input.archiveOnly) {
      cat.isActive = !(cat.isActive ?? true) ? true : false;
      pushAuditLog({
        organizationId: input.organizationId,
        action: cat.isActive ? 'CATEGORY_ACTIVATED' : 'CATEGORY_ARCHIVED',
        entity: 'Category',
        entityId: cat.code,
        newState: `active=${cat.isActive}`,
      });
      return { archived: !cat.isActive };
    }

    if (hasProducts || hasChildren) {
      throw {
        code: 'DEPENDENCY_EXISTS',
        message: 'Impossible de supprimer : des produits ou sous-catégories dépendent de cette catégorie. Utilisez l’archivage.',
        status: 409,
      } satisfies ApiError;
    }

    db.categories.splice(idx, 1);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'CATEGORY_DELETED',
      entity: 'Category',
      entityId: cat.code,
      previousState: cat.name,
    });
    return { archived: false };
  },

  async updateBrand(input: {
    organizationId: string;
    brandId: string;
    name: string;
    country: string;
    description?: string;
    isActive?: boolean;
  }): Promise<Brand> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Brand>(`/brands/${encodeURIComponent(input.brandId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const brand = db.brands.find(
      (b) => b.id === input.brandId && b.organizationId === input.organizationId
    );
    if (!brand) {
      throw { code: 'NOT_FOUND', message: 'Marque introuvable.', status: 404 } satisfies ApiError;
    }

    const name = input.name.trim();
    const country = input.country.trim();
    if (!name || !country) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom et pays d’origine requis.', status: 400 } satisfies ApiError;
    }
    if (
      db.brands.some(
        (b) =>
          b.organizationId === input.organizationId &&
          b.id !== brand.id &&
          b.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      throw { code: 'DUPLICATE_BRAND', message: `La marque "${name}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    brand.name = name;
    brand.country = country;
    brand.description = input.description?.trim() || undefined;
    if (input.isActive !== undefined) brand.isActive = Boolean(input.isActive);

    for (const p of db.products.filter((x) => x.organizationId === input.organizationId && x.brandId === brand.id)) {
      p.brandName = brand.name;
    }

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'BRAND_UPDATED',
      entity: 'Brand',
      entityId: brand.name,
      newState: `${brand.name} (${brand.country}) active=${brand.isActive ?? true}`,
    });
    return { ...brand };
  },

  async deleteOrArchiveBrand(input: {
    organizationId: string;
    brandId: string;
    archiveOnly?: boolean;
  }): Promise<{ archived: boolean }> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      await djangoFetch(
        `/brands/${encodeURIComponent(input.brandId)}/${input.archiveOnly ? '?archive=1' : ''}`,
        { method: 'DELETE' }
      );
      return { archived: Boolean(input.archiveOnly) };
    }

    requireTenantAndPermission(input.organizationId, 'catalog.manage');
    const db = getDemoDb();
    const idx = db.brands.findIndex(
      (b) => b.id === input.brandId && b.organizationId === input.organizationId
    );
    if (idx === -1) {
      throw { code: 'NOT_FOUND', message: 'Marque introuvable.', status: 404 } satisfies ApiError;
    }
    const brand = db.brands[idx];
    const hasProducts = db.products.some(
      (p) => p.organizationId === input.organizationId && p.brandId === brand.id
    );

    if (input.archiveOnly) {
      brand.isActive = !(brand.isActive ?? true) ? true : false;
      pushAuditLog({
        organizationId: input.organizationId,
        action: brand.isActive ? 'BRAND_ACTIVATED' : 'BRAND_ARCHIVED',
        entity: 'Brand',
        entityId: brand.name,
        newState: `active=${brand.isActive}`,
      });
      return { archived: !brand.isActive };
    }

    if (hasProducts) {
      throw {
        code: 'DEPENDENCY_EXISTS',
        message: 'Impossible de supprimer : des produits utilisent cette marque. Utilisez l’archivage.',
        status: 409,
      } satisfies ApiError;
    }

    db.brands.splice(idx, 1);
    pushAuditLog({
      organizationId: input.organizationId,
      action: 'BRAND_DELETED',
      entity: 'Brand',
      entityId: brand.name,
    });
    return { archived: false };
  },

  // === PHASE 1C: CUSTOMERS & RECEIVABLES ===
  async updateCustomer(input: {
    organizationId: string;
    customerId: string;
    name?: string;
    type?: Customer['type'];
    phone?: string;
    email?: string;
    address?: string;
    taxId?: string;
    creditLimit?: string;
    notes?: string;
    isActive?: boolean;
  }): Promise<Customer> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Customer>(`/customers/${encodeURIComponent(input.customerId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'customers.credit');
    const db = getDemoDb();
    const cust = db.customers.find(
      (c) => c.id === input.customerId && c.organizationId === input.organizationId
    );
    if (!cust) {
      throw { code: 'NOT_FOUND', message: 'Client introuvable dans cette société.', status: 404 } satisfies ApiError;
    }

    const nextName = (input.name ?? cust.name).trim();
    const nextPhone = (input.phone ?? cust.phone).trim();
    if (!nextName || !nextPhone) {
      throw { code: 'VALIDATION_ERROR', message: 'Nom et téléphone requis.', status: 400 } satisfies ApiError;
    }
    const nextLimit = input.creditLimit ?? cust.creditLimit;
    if (!isStrictFiniteNumeric(nextLimit) || toDecimal(nextLimit).lt(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Plafond de crédit invalide.', status: 400 } satisfies ApiError;
    }
    if (input.isActive === false && compareMoney(cust.currentBalance, '0') > 0) {
      throw {
        code: 'OPEN_BALANCE',
        message: `Impossible d’archiver : ce client possède un solde dû de ${cust.currentBalance} ${cust.currency}.`,
        status: 409,
      } satisfies ApiError;
    }

    const prevState = `${cust.name} · plafond=${cust.creditLimit} · active=${cust.isActive}`;
    cust.name = nextName;
    if (input.type) cust.type = input.type;
    cust.phone = nextPhone;
    if (input.email !== undefined) cust.email = input.email.trim();
    if (input.address !== undefined) cust.address = input.address.trim();
    if (input.taxId !== undefined) cust.taxId = input.taxId.trim() || undefined;
    cust.creditLimit = toDecimal(nextLimit).toFixed(2);
    if (input.notes !== undefined) cust.notes = input.notes.trim() || undefined;
    if (input.isActive !== undefined) cust.isActive = Boolean(input.isActive);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'CUSTOMER_UPDATED',
      entity: 'Customer',
      entityId: cust.code,
      previousState: prevState,
      newState: `${cust.name} · plafond=${cust.creditLimit} · active=${cust.isActive}`,
    });
    return { ...cust };
  },

  async getCustomerPayments(organizationId: string, customerId?: string): Promise<CustomerPayment[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      const url = customerId
        ? `/customers/${encodeURIComponent(customerId)}/payments/?organization=${encodeURIComponent(organizationId)}`
        : `/customers/payments/?organization=${encodeURIComponent(organizationId)}`;
      return djangoFetch<CustomerPayment[]>(url);
    }
    return getDemoDb()
      .customerPayments.filter(
        (p) => p.organizationId === organizationId && (!customerId || p.customerId === customerId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async recordCustomerPayment(input: {
    organizationId: string;
    customerId: string;
    amount: string;
    currency: CurrencyCode;
    method: Exclude<PaymentMethod, 'CUSTOMER_CREDIT'>;
    reference?: string;
    notes?: string;
  }): Promise<CustomerPayment> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<CustomerPayment>(
        `/customers/${encodeURIComponent(input.customerId)}/payments/`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        }
      );
    }

    requireTenantAndPermission(input.organizationId, 'customers.credit');
    if (!isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Le montant encaissé doit être strictement positif.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const cust = db.customers.find(
      (c) => c.id === input.customerId && c.organizationId === input.organizationId
    );
    if (!cust) {
      throw { code: 'NOT_FOUND', message: 'Client introuvable.', status: 404 } satisfies ApiError;
    }

    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const amountInCust = convertCurrency(input.amount, input.currency, cust.currency, rates).convertedAmount;
    if (compareMoney(amountInCust, cust.currentBalance) > 0) {
      throw {
        code: 'OVERPAYMENT',
        message: `Le règlement (${amountInCust} ${cust.currency}) dépasse la créance due (${cust.currentBalance} ${cust.currency}).`,
        status: 400,
      } satisfies ApiError;
    }

    const nowIso = new Date().toISOString();
    const normAmt = toDecimal(input.amount).toFixed(2);
    const prevBalance = cust.currentBalance;
    cust.currentBalance = subMoney(cust.currentBalance, amountInCust);

    const payment: CustomerPayment = {
      id: createUuid(),
      organizationId: input.organizationId,
      customerId: cust.id,
      customerName: cust.name,
      paymentNumber: `REG-CLI-${String(db.customerPayments.length + 101).padStart(4, '0')}`,
      amount: normAmt,
      currency: input.currency,
      amountInCustomerCurrency: amountInCust,
      method: input.method,
      reference: input.reference?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      recordedBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    db.customerPayments.unshift(payment);

    if (input.method === 'CASH') {
      const openSession = db.cashSessions.find(
        (s) =>
          s.organizationId === input.organizationId &&
          s.registerId === state.activeRegisterId &&
          s.status === 'OPEN'
      );
      if (openSession) {
        openSession.expectedBalances[input.currency] = addMoney(
          openSession.expectedBalances[input.currency] || '0.00',
          normAmt
        );
        db.cashMovements.unshift({
          id: createUuid(),
          organizationId: input.organizationId,
          branchId: openSession.branchId,
          sessionId: openSession.id,
          registerName: openSession.registerName,
          type: 'CASH_IN',
          currency: input.currency,
          amount: normAmt,
          reason: `Règlement créance ${cust.name} (${payment.paymentNumber})`,
          performedBy: state.currentUser.fullName,
          createdAt: nowIso,
        });
      }
    }

    const org = db.organizations.find((o) => o.id === input.organizationId)!;
    const baseAmt = convertCurrency(normAmt, input.currency, org.baseCurrency, rates).convertedAmount;
    db.accountingEntries.unshift({
      id: createUuid(),
      entryNumber: `ECR-REG-${String(db.accountingEntries.length + 201).padStart(4, '0')}`,
      organizationId: input.organizationId,
      journalCode: 'J-TRS',
      reference: payment.paymentNumber,
      description: `Encaissement créance client — ${cust.name}`,
      currency: org.baseCurrency,
      totalDebit: baseAmt,
      totalCredit: baseAmt,
      status: 'POSTED',
      postedAt: nowIso,
      postedBy: state.currentUser.fullName,
      lines: [
        { accountCode: '5711', accountName: `Trésorerie (${input.method})`, debit: baseAmt, credit: '0.00' },
        { accountCode: '4110', accountName: 'Clients & Créances', debit: '0.00', credit: baseAmt },
      ],
    });

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'CUSTOMER_PAYMENT_RECORDED',
      entity: 'CustomerPayment',
      entityId: payment.paymentNumber,
      previousState: `${prevBalance} ${cust.currency}`,
      newState: `${cust.currentBalance} ${cust.currency} (-${amountInCust})`,
    });
    return payment;
  },

  // === PHASE 1D: SUPPLIERS, INVOICES & PAYMENTS ===
  async updateSupplier(input: {
    organizationId: string;
    supplierId: string;
    name?: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    address?: string;
    taxId?: string;
    country?: string;
    paymentTermsDays?: number;
    notes?: string;
    isActive?: boolean;
  }): Promise<Supplier> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<Supplier>(`/suppliers/${encodeURIComponent(input.supplierId)}/`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const sup = db.suppliers.find(
      (s) => s.id === input.supplierId && s.organizationId === input.organizationId
    );
    if (!sup) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur introuvable.', status: 404 } satisfies ApiError;
    }

    const nextName = (input.name ?? sup.name).trim();
    if (!nextName) {
      throw { code: 'VALIDATION_ERROR', message: 'Raison sociale fournisseur requise.', status: 400 } satisfies ApiError;
    }
    if (input.isActive === false && compareMoney(sup.currentBalance, '0') > 0) {
      throw {
        code: 'OPEN_BALANCE',
        message: `Impossible d’archiver : un solde fournisseur de ${sup.currentBalance} ${sup.currency} reste dû.`,
        status: 409,
      } satisfies ApiError;
    }

    sup.name = nextName;
    if (input.contactPerson !== undefined) sup.contactPerson = input.contactPerson.trim();
    if (input.phone !== undefined) sup.phone = input.phone.trim();
    if (input.email !== undefined) sup.email = input.email.trim();
    if (input.address !== undefined) sup.address = input.address.trim() || undefined;
    if (input.taxId !== undefined) sup.taxId = input.taxId.trim() || undefined;
    if (input.country !== undefined) sup.country = input.country.trim();
    if (input.paymentTermsDays !== undefined) sup.paymentTermsDays = Math.max(0, Number(input.paymentTermsDays) || 0);
    if (input.notes !== undefined) sup.notes = input.notes.trim() || undefined;
    if (input.isActive !== undefined) sup.isActive = Boolean(input.isActive);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'SUPPLIER_UPDATED',
      entity: 'Supplier',
      entityId: sup.code,
      newState: `${sup.name} · active=${sup.isActive}`,
    });
    return { ...sup };
  },

  async getSupplierInvoices(organizationId: string, supplierId?: string): Promise<SupplierInvoice[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      const q = new URLSearchParams({ organization: organizationId });
      if (supplierId) q.set('supplier', supplierId);
      return djangoFetch<SupplierInvoice[]>(`/suppliers/invoices/?${q.toString()}`);
    }
    return getDemoDb()
      .supplierInvoices.filter(
        (inv) => inv.organizationId === organizationId && (!supplierId || inv.supplierId === supplierId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async createSupplierInvoice(input: {
    organizationId: string;
    supplierId: string;
    invoiceNumber: string;
    poId?: string;
    currency: CurrencyCode;
    totalAmount: string;
    invoiceDate: string;
    dueDate: string;
    notes?: string;
  }): Promise<SupplierInvoice> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<SupplierInvoice>(`/suppliers/${encodeURIComponent(input.supplierId)}/invoices/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    const db = getDemoDb();
    const sup = db.suppliers.find(
      (s) => s.id === input.supplierId && s.organizationId === input.organizationId
    );
    if (!sup) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur introuvable.', status: 404 } satisfies ApiError;
    }

    const invoiceNumber = input.invoiceNumber.trim().toUpperCase();
    if (!invoiceNumber || !isStrictFiniteNumeric(input.totalAmount) || toDecimal(input.totalAmount).lte(0)) {
      throw { code: 'VALIDATION_ERROR', message: 'Numéro de facture et montant positif requis.', status: 400 } satisfies ApiError;
    }
    if (
      db.supplierInvoices.some(
        (i) => i.organizationId === input.organizationId && i.invoiceNumber === invoiceNumber
      )
    ) {
      throw { code: 'DUPLICATE_INVOICE', message: `La facture fournisseur "${invoiceNumber}" existe déjà.`, status: 409 } satisfies ApiError;
    }

    const totalFixed = toDecimal(input.totalAmount).toFixed(2);
    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const inSupCurrency = convertCurrency(totalFixed, input.currency, sup.currency, rates).convertedAmount;
    const po = input.poId ? db.purchaseOrders.find((p) => p.id === input.poId) : undefined;

    sup.currentBalance = addMoney(sup.currentBalance, inSupCurrency);
    const inv: SupplierInvoice = {
      id: createUuid(),
      organizationId: input.organizationId,
      supplierId: sup.id,
      supplierName: sup.name,
      poId: po?.id,
      poNumber: po?.poNumber,
      invoiceNumber,
      currency: input.currency,
      totalAmount: totalFixed,
      paidAmount: '0.00',
      status: 'OPEN',
      invoiceDate: input.invoiceDate,
      dueDate: input.dueDate,
      notes: input.notes?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    db.supplierInvoices.unshift(inv);

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'SUPPLIER_INVOICE_CREATED',
      entity: 'SupplierInvoice',
      entityId: inv.invoiceNumber,
      newState: `${sup.name} · ${inv.totalAmount} ${inv.currency}`,
    });
    return inv;
  },

  async getSupplierPayments(organizationId: string, supplierId?: string): Promise<SupplierPayment[]> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      const q = new URLSearchParams({ organization: organizationId });
      if (supplierId) q.set('supplier', supplierId);
      return djangoFetch<SupplierPayment[]>(`/suppliers/payments/?${q.toString()}`);
    }
    return getDemoDb()
      .supplierPayments.filter(
        (p) => p.organizationId === organizationId && (!supplierId || p.supplierId === supplierId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async recordSupplierPayment(input: {
    organizationId: string;
    supplierId: string;
    invoiceId?: string;
    amount: string;
    currency: CurrencyCode;
    method: 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'MONCASH' | 'NATCASH';
    reference?: string;
    notes?: string;
  }): Promise<SupplierPayment> {
    const state = useAppStore.getState();
    if (state.apiMode !== 'demo') {
      return djangoFetch<SupplierPayment>(`/suppliers/${encodeURIComponent(input.supplierId)}/payments/`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    }

    requireTenantAndPermission(input.organizationId, 'purchasing.manage');
    if (!isStrictFiniteNumeric(input.amount) || toDecimal(input.amount).lte(0)) {
      throw { code: 'INVALID_AMOUNT', message: 'Montant de paiement fournisseur invalide.', status: 400 } satisfies ApiError;
    }

    const db = getDemoDb();
    const sup = db.suppliers.find(
      (s) => s.id === input.supplierId && s.organizationId === input.organizationId
    );
    if (!sup) {
      throw { code: 'NOT_FOUND', message: 'Fournisseur introuvable.', status: 404 } satisfies ApiError;
    }

    const rates = db.exchangeRates.filter((r) => r.organizationId === input.organizationId);
    const normAmt = toDecimal(input.amount).toFixed(2);
    const inSupCurrency = convertCurrency(normAmt, input.currency, sup.currency, rates).convertedAmount;
    if (compareMoney(inSupCurrency, sup.currentBalance) > 0) {
      throw {
        code: 'OVERPAYMENT',
        message: `Le paiement (${inSupCurrency} ${sup.currency}) dépasse l’encours fournisseur dû (${sup.currentBalance} ${sup.currency}).`,
        status: 400,
      } satisfies ApiError;
    }

    let invoice: SupplierInvoice | undefined;
    if (input.invoiceId) {
      invoice = db.supplierInvoices.find(
        (i) => i.id === input.invoiceId && i.supplierId === sup.id && i.organizationId === input.organizationId
      );
      if (!invoice) {
        throw { code: 'NOT_FOUND', message: 'Facture fournisseur introuvable.', status: 404 } satisfies ApiError;
      }
      const inInvCurr = convertCurrency(normAmt, input.currency, invoice.currency, rates).convertedAmount;
      const remainingInv = subMoney(invoice.totalAmount, invoice.paidAmount);
      if (compareMoney(inInvCurr, remainingInv) > 0) {
        throw {
          code: 'OVERPAYMENT',
          message: `Le montant dépasse le solde restant sur la facture (${remainingInv} ${invoice.currency}).`,
          status: 400,
        } satisfies ApiError;
      }
      invoice.paidAmount = addMoney(invoice.paidAmount, inInvCurr);
      invoice.status = compareMoney(invoice.paidAmount, invoice.totalAmount) >= 0 ? 'PAID' : 'PARTIAL';
    }

    const prevBalance = sup.currentBalance;
    sup.currentBalance = subMoney(sup.currentBalance, inSupCurrency);
    const nowIso = new Date().toISOString();

    const payment: SupplierPayment = {
      id: createUuid(),
      organizationId: input.organizationId,
      supplierId: sup.id,
      supplierName: sup.name,
      invoiceId: invoice?.id,
      invoiceNumber: invoice?.invoiceNumber,
      paymentNumber: `PAY-FRN-${String(db.supplierPayments.length + 101).padStart(4, '0')}`,
      amount: normAmt,
      currency: input.currency,
      method: input.method,
      reference: input.reference?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      recordedBy: state.currentUser.fullName,
      createdAt: nowIso,
    };
    db.supplierPayments.unshift(payment);

    const org = db.organizations.find((o) => o.id === input.organizationId)!;
    const baseAmt = convertCurrency(normAmt, input.currency, org.baseCurrency, rates).convertedAmount;
    db.accountingEntries.unshift({
      id: createUuid(),
      entryNumber: `ECR-FRN-${String(db.accountingEntries.length + 201).padStart(4, '0')}`,
      organizationId: input.organizationId,
      journalCode: 'J-ACH',
      reference: payment.paymentNumber,
      description: `Règlement fournisseur — ${sup.name}`,
      currency: org.baseCurrency,
      totalDebit: baseAmt,
      totalCredit: baseAmt,
      status: 'POSTED',
      postedAt: nowIso,
      postedBy: state.currentUser.fullName,
      lines: [
        { accountCode: '4010', accountName: 'Fournisseurs & Comptes à payer', debit: baseAmt, credit: '0.00' },
        { accountCode: '5711', accountName: `Trésorerie (${input.method})`, debit: '0.00', credit: baseAmt },
      ],
    });

    pushAuditLog({
      organizationId: input.organizationId,
      action: 'SUPPLIER_PAYMENT_RECORDED',
      entity: 'SupplierPayment',
      entityId: payment.paymentNumber,
      previousState: `${prevBalance} ${sup.currency}`,
      newState: `${sup.currentBalance} ${sup.currency}`,
    });
    return payment;
  },
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  FileText,
  Inbox,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { exportTablePdf } from '@/src/utils/tablePdf';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  accessor: (row: T) => string | number;
  render?: (row: T) => React.ReactNode;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  defaultVisible?: boolean;
  width?: string;
}

export interface DataTableBulkAction {
  label: string;
  tone?: 'default' | 'danger' | 'primary';
  onClick: (selectedIds: string[]) => void;
}

interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  onRowClick?: (row: T) => void;
  exportFileName?: string;
  toolbarExtra?: React.ReactNode;
  isLoading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  pageSize?: number;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  bulkActions?: DataTableBulkAction[];
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  searchPlaceholder,
  onRowClick,
  exportFileName,
  toolbarExtra,
  isLoading = false,
  emptyTitle,
  emptyDescription,
  emptyAction,
  pageSize = 10,
  selectable = false,
  selectedIds,
  onSelectionChange,
  bulkActions,
  onRefresh,
  isRefreshing = false,
}: DataTableProps<T>) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  const [internalSelectedIds, setInternalSelectedIds] = useState<string[]>([]);
  const colsMenuRef = useRef<HTMLDivElement>(null);

  const activeSelectedIds = selectedIds ?? internalSelectedIds;
  const setSelectedIds = (next: string[]) => {
    if (onSelectionChange) {
      onSelectionChange(next);
    } else {
      setInternalSelectedIds(next);
    }
  };

  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const c of columns) {
      initial[c.key] = c.defaultVisible !== false;
    }
    return initial;
  });

  useEffect(() => {
    if (!colsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (colsMenuRef.current && !colsMenuRef.current.contains(e.target as Node)) {
        setColsMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [colsMenuOpen]);

  const activeColumns = useMemo(
    () => columns.filter((c) => visibleCols[c.key] !== false),
    [columns, visibleCols]
  );

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data;
    return data.filter((row) =>
      columns.some((col) =>
        String(col.accessor(row) ?? '')
          .toLowerCase()
          .includes(q)
      )
    );
  }, [data, columns, search]);

  const sortedData = useMemo(() => {
    if (!sortKey) return filteredData;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return filteredData;
    return [...filteredData].sort((a, b) => {
      const av = col.accessor(a);
      const bv = col.accessor(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [filteredData, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedData = sortedData.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [exportFileName, data.length]);

  const pagedKeys = useMemo(() => pagedData.map((r) => rowKey(r)), [pagedData, rowKey]);
  const allPagedSelected =
    selectable && pagedKeys.length > 0 && pagedKeys.every((id) => activeSelectedIds.includes(id));

  const toggleSelectAllPaged = () => {
    if (allPagedSelected) {
      setSelectedIds(activeSelectedIds.filter((id) => !pagedKeys.includes(id)));
    } else {
      const merged = new Set([...activeSelectedIds, ...pagedKeys]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRowSelect = (id: string) => {
    if (activeSelectedIds.includes(id)) {
      setSelectedIds(activeSelectedIds.filter((x) => x !== id));
    } else {
      setSelectedIds([...activeSelectedIds, id]);
    }
  };

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const escapeCsvCell = (raw: string | number): string => {
    const str = String(raw ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportCsv = () => {
    const exportCols = activeColumns.filter((c) => c.key !== 'actions');
    const sourceRows =
      selectable && activeSelectedIds.length > 0
        ? sortedData.filter((r) => activeSelectedIds.includes(rowKey(r)))
        : sortedData;
    const headers = exportCols.map((c) => escapeCsvCell(c.header)).join(',');
    const rows = sourceRows.map((row) =>
      exportCols.map((c) => escapeCsvCell(c.accessor(row))).join(',')
    );
    const csv = [headers, ...rows].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${exportFileName || 'export'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const exportCols = activeColumns.filter((c) => c.key !== 'actions');
    const sourceRows =
      selectable && activeSelectedIds.length > 0
        ? sortedData.filter((r) => activeSelectedIds.includes(rowKey(r)))
        : sortedData;
    exportTablePdf({
      title: exportFileName || 'Export',
      fileName: exportFileName || 'export',
      columns: exportCols.map((c) => ({ header: c.header, align: c.align })),
      rows: sourceRows.map((row) => exportCols.map((c) => c.accessor(row))),
    });
  };

  const totalColCount = activeColumns.length + (selectable ? 1 : 0);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={searchPlaceholder || t('common.search')}
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          {toolbarExtra}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              title="Actualiser"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          )}

          <div className="relative" ref={colsMenuRef}>
            <button
              type="button"
              onClick={() => setColsMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Columns3 className="w-3.5 h-3.5" />
              {t('common.columns')}
            </button>
            {colsMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl z-30 p-2 space-y-1">
                {columns.map((col) => (
                  <label
                    key={col.key}
                    className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={visibleCols[col.key] !== false}
                      onChange={(e) =>
                        setVisibleCols((prev) => ({ ...prev, [col.key]: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span className="truncate">{col.header}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {exportFileName && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {t('common.exportCsv')}
                {selectable && activeSelectedIds.length > 0 ? ` (${activeSelectedIds.length})` : ''}
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                {t('common.exportPdf')}
                {selectable && activeSelectedIds.length > 0 ? ` (${activeSelectedIds.length})` : ''}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectable && activeSelectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-blue-50/90 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900 text-xs">
          <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
            <span>{activeSelectedIds.length} élément(s) sélectionné(s)</span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:underline"
            >
              <X className="w-3 h-3" /> Effacer
            </button>
          </div>
          {bulkActions && bulkActions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {bulkActions.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => act.onClick(activeSelectedIds)}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
                    act.tone === 'danger'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : act.tone === 'primary'
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/90 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-[12px] font-semibold text-slate-500 dark:text-slate-400">
              {selectable && (
                <th className="px-3 py-2.5 w-10 text-center">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner sur cette page"
                    checked={allPagedSelected}
                    onChange={toggleSelectAllPaged}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                </th>
              )}
              {activeColumns.map((col) => (
                <th
                  key={col.key}
                  style={col.width ? { width: col.width } : undefined}
                  className={`px-4 py-2.5 select-none whitespace-nowrap ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                  }`}
                >
                  {col.sortable !== false ? (
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
                        col.align === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{col.header}</span>
                      {sortKey === col.key ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-blue-600" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-blue-600" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-35" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  {Array.from({ length: totalColCount }).map((__, cIdx) => (
                    <td key={cIdx} className="px-4 py-3">
                      <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : pagedData.length === 0 ? (
              <tr>
                <td colSpan={totalColCount} className="px-6 py-12 text-center">
                  <Inbox className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {emptyTitle || t('common.noData')}
                  </p>
                  {emptyDescription && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {emptyDescription}
                    </p>
                  )}
                  {emptyAction && <div className="mt-4">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              pagedData.map((row) => {
                const id = rowKey(row);
                const isSelected = selectable && activeSelectedIds.includes(id);
                return (
                  <tr
                    key={id}
                    onClick={
                      onRowClick
                        ? (e) => {
                            if ((e.target as HTMLElement).closest('button,input,select,a,label')) {
                              return;
                            }
                            onRowClick(row);
                          }
                        : undefined
                    }
                    className={`h-11 transition-colors ${
                      isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                    } ${
                      onRowClick
                        ? 'cursor-pointer hover:bg-blue-50/50 dark:hover:bg-slate-800/60'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {selectable && (
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Sélectionner ligne ${id}`}
                          checked={isSelected}
                          onChange={() => toggleRowSelect(id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                      </td>
                    )}
                    {activeColumns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-2 text-slate-700 dark:text-slate-200 ${
                          col.align === 'right'
                            ? 'text-right font-mono tabular-nums'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                        }`}
                      >
                        {col.render ? col.render(row) : String(col.accessor(row))}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 text-xs text-slate-500 dark:text-slate-400">
        <div className="tabular-nums">
          {t('common.showing')}{' '}
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {sortedData.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
          </span>
          –
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {Math.min(safePage * pageSize, sortedData.length)}
          </span>{' '}
          {t('common.of')}{' '}
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {sortedData.length}
          </span>{' '}
          {t('common.results')}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.previous')}
          </button>
          <span className="px-2 tabular-nums">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.next')}
          </button>
        </div>
      </div>
    </div>
  );
}

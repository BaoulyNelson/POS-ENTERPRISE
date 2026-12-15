import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Package,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/src/store/useAppStore';
import type {
  AuditLog,
  CurrencyCode,
  PermissionCode,
  SyncStatusCode,
} from '@/src/types/domain';
import { formatDateTime, formatMoney } from '@/src/utils/money';

export function PageHeader({
  title,
  subtitle,
  actions,
  meta,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-xl md:text-2xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h1>
          {meta && (
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {meta}
            </div>
          )}
        </div>
        {subtitle && (
          <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 max-w-3xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  onClick?: () => void;
}) {
  const valueTone =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'danger'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-900 dark:text-slate-100';

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 transition-colors ${
        onClick ? 'hover:border-blue-600 dark:hover:border-blue-500' : ''
      }`}
    >
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
        {label}
      </div>
      <div className={`text-lg md:text-xl font-display font-bold mt-1.5 tabular-nums ${valueTone}`}>
        {value}
      </div>
      {hint && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate tabular-nums">
          {hint}
        </div>
      )}
    </Wrapper>
  );
}

export function ModalShell({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg ${maxWidth} w-full shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function StatusText({
  tone,
  icon,
  label,
}: {
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info';
  icon?: React.ReactNode;
  label: string;
}) {
  const toneClass =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'danger'
      ? 'text-red-700 dark:text-red-400'
      : tone === 'info'
      ? 'text-blue-700 dark:text-blue-400'
      : 'text-slate-600 dark:text-slate-400';

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${toneClass}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
}

export function CurrencyDisplay({
  amount,
  currency,
  className = '',
}: {
  amount: string | number;
  currency: CurrencyCode;
  className?: string;
}) {
  const language = useAppStore((s) => s.language);
  return (
    <span className={`font-mono tabular-nums whitespace-nowrap ${className}`}>
      {formatMoney(amount, currency, language)}
    </span>
  );
}

export function CurrencySelector({
  value,
  onChange,
  currencies = ['HTG', 'USD', 'EUR', 'DOP'],
  className = '',
}: {
  value: CurrencyCode;
  onChange: (c: CurrencyCode) => void;
  currencies?: CurrencyCode[];
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as CurrencyCode)}
      className={`px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${className}`}
    >
      {currencies.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

export function MoneyInput({
  value,
  onChange,
  currency,
  id,
  placeholder = '0.00',
  disabled = false,
}: {
  value: string;
  onChange: (val: string) => void;
  currency: CurrencyCode;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <div className="relative flex items-center">
      <input
        id={id}
        type="number"
        step="0.01"
        min="0"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pr-14 pl-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
      />
      <span className="absolute right-3 text-xs font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
        {currency}
      </span>
    </div>
  );
}

export function SyncStatusLabel({ status }: { status: SyncStatusCode }) {
  const { t } = useTranslation();
  const config: Record<
    SyncStatusCode,
    { icon: React.ReactNode; textClass: string }
  > = {
    LOCALLY_RECORDED: {
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-slate-600 dark:text-slate-400',
    },
    WAITING_SYNC: {
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-amber-700 dark:text-amber-400',
    },
    SYNCHRONIZING: {
      icon: <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />,
      textClass: 'text-blue-700 dark:text-blue-400',
    },
    SYNCHRONIZED: {
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-emerald-700 dark:text-emerald-400',
    },
    CONFLICT: {
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-amber-700 dark:text-amber-400',
    },
    REJECTED: {
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-red-700 dark:text-red-400',
    },
  };

  const item = config[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${item.textClass}`}>
      {item.icon}
      <span>{t(`sync.statuses.${status}`)}</span>
    </span>
  );
}

export function OfflineIndicator({
  onOpenSyncCenter,
}: {
  onOpenSyncCenter?: () => void;
}) {
  const { t } = useTranslation();
  const isOnline = useAppStore((s) => s.isOnline);
  const pendingCount = useAppStore((s) => s.pendingOutboxCount);
  const setSimulatedOffline = useAppStore((s) => s.setSimulatedOffline);

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onOpenSyncCenter}
        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          isOnline
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70'
            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80'
        }`}
      >
        {isOnline ? (
          <Cloud className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="hidden xl:inline">
          {isOnline ? t('sync.online') : t('sync.offline')}
        </span>
        {pendingCount > 0 && (
          <span className="font-mono tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-600 text-white">
            {pendingCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => setSimulatedOffline(isOnline)}
        title={isOnline ? t('sync.simulateOffline') : t('sync.restoreOnline')}
        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        <WifiOff className="w-3.5 h-3.5 inline" />
        <span className="hidden 2xl:inline ml-1.5">
          {isOnline ? t('sync.simulateOffline') : t('sync.restoreOnline')}
        </span>
      </button>
    </div>
  );
}

export function PermissionGuard({
  permission,
  children,
  fallback,
}: {
  permission: PermissionCode;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const hasPermission = useAppStore((s) => s.hasPermission);

  if (hasPermission(permission)) {
    return <>{children}</>;
  }

  if (fallback !== undefined) {
    return <>{fallback}</>;
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center max-w-lg mx-auto my-8">
      <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto mb-3" />
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
        {t('common.accessDenied')}
      </h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
        {t('common.accessDeniedDesc')} <span className="font-mono">({permission})</span>
      </p>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ModalShell open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{message}</p>
      <div className="flex justify-end gap-2.5 mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`px-4 py-2 text-xs font-semibold text-white rounded-md transition-colors ${
            danger
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-blue-600 hover:bg-blue-700'
          }`}
        >
          {confirmLabel || t('common.confirm')}
        </button>
      </div>
    </ModalShell>
  );
}

export function ProductThumbnail({
  src,
  alt,
  sku,
  size = 'md',
}: {
  src?: string;
  alt: string;
  sku: string;
  size?: 'sm' | 'md' | 'pos' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const sizeClass =
    size === 'sm'
      ? 'w-10 h-10'
      : size === 'lg'
      ? 'w-24 h-24'
      : size === 'pos'
      ? 'w-full h-24 sm:h-28'
      : 'w-full aspect-[4/3]';

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 border border-slate-200 dark:border-slate-700 rounded-md flex flex-col items-center justify-center p-2 text-slate-500 dark:text-slate-400 shrink-0`}
      >
        <Package className={size === 'sm' ? 'w-4 h-4' : 'w-6 h-6 mb-1'} />
        {size !== 'sm' && (
          <span className="text-[10px] font-mono truncate max-w-full">{sku}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} object-cover rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0`}
    />
  );
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
      <RefreshCw className="w-6 h-6 animate-spin text-blue-600 mb-2.5" />
      <span className="text-sm font-medium">{label || t('common.loading')}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-lg p-8 text-center max-w-lg mx-auto my-6">
      <AlertTriangle className="w-7 h-7 text-red-600 mx-auto mb-2.5" />
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        {t('common.errorTitle')}
      </p>
      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
        >
          {t('common.retry')}
        </button>
      )}
    </div>
  );
}

export function AuditTimeline({ logs }: { logs: AuditLog[] }) {
  const language = useAppStore((s) => s.language);
  if (logs.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
        Aucun événement d’audit enregistré pour cette sélection.
      </div>
    );
  }
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {logs.map((log) => (
        <div key={log.id} className="py-3.5 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {log.action}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {log.entity} #{log.entityId}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-400">{log.userName}</span>
            </div>
            {(log.previousState || log.newState || log.reason) && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {log.previousState ? `${log.previousState} → ` : ''}
                {log.newState}
                {log.reason ? ` · ${log.reason}` : ''}
              </p>
            )}
          </div>
          <div className="text-right text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            <div>{formatDateTime(log.createdAt, language)}</div>
            <div>
              {log.deviceId} · {log.correlationId}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

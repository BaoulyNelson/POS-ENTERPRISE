import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Upload } from 'lucide-react';
import { ModalShell } from '@/src/components/ui/SharedWidgets';

export interface CsvImportReport {
  totalRows: number;
  importedCount: number;
  errors: Array<{ row: number; reason: string }>;
}

function parseCsvRows(rawText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"' && normalized[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

export function CsvImportModal({
  open,
  onClose,
  title,
  subtitle,
  expectedColumns,
  templateCsv,
  templateFileName,
  onImportRows,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  expectedColumns: string[];
  templateCsv: string;
  templateFileName: string;
  onImportRows: (records: Array<Record<string, string>>) => Promise<CsvImportReport>;
}) {
  const [rawCsv, setRawCsv] = useState('');
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<CsvImportReport | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const parsed = useMemo(() => {
    if (!rawCsv.trim()) return { headers: [] as string[], records: [] as Array<Record<string, string>> };
    const matrix = parseCsvRows(rawCsv);
    if (matrix.length < 2) return { headers: matrix[0] || [], records: [] };
    const headers = matrix[0].map((h) => h.trim());
    const records = matrix.slice(1).map((cols) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      return obj;
    });
    return { headers, records };
  }, [rawCsv]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFatalError('Le fichier CSV dépasse la limite de 2 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRawCsv(String(reader.result || ''));
      setReport(null);
      setFatalError(null);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob(['\ufeff' + templateCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = templateFileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    setFatalError(null);
    if (parsed.records.length === 0) {
      setFatalError('Aucune ligne de données détectée sous l’en-tête CSV.');
      return;
    }
    const missingCols = expectedColumns.filter((c) => !parsed.headers.includes(c));
    if (missingCols.length > 0) {
      setFatalError(`Colonnes obligatoires manquantes dans l’en-tête : ${missingCols.join(', ')}`);
      return;
    }
    setImporting(true);
    try {
      const res = await onImportRows(parsed.records);
      setReport(res);
    } catch (err) {
      setFatalError((err as { message?: string }).message || 'Erreur pendant l’import CSV.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title={title} subtitle={subtitle} maxWidth="max-w-2xl">
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
          <div>
            <span className="font-semibold text-slate-700 dark:text-slate-300">Colonnes attendues : </span>
            <span className="font-mono text-blue-600 dark:text-blue-400">
              {expectedColumns.join(', ')}
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Modèle CSV
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <label className="flex items-center justify-center gap-2 px-4 py-3 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-md cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="w-4 h-4 text-blue-600" />
            <span className="font-medium">Charger un fichier .csv</span>
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
          </label>
          <div className="text-slate-500 dark:text-slate-400">
            Ou collez directement les lignes CSV ci-dessous (séparateur <code className="font-mono">,</code> ou <code className="font-mono">;</code>).
          </div>
        </div>

        <textarea
          rows={6}
          value={rawCsv}
          onChange={(e) => {
            setRawCsv(e.target.value);
            setReport(null);
            setFatalError(null);
          }}
          placeholder={templateCsv}
          className="w-full px-3 py-2 font-mono text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
        />

        {parsed.records.length > 0 && !report && (
          <div className="text-slate-600 dark:text-slate-300 font-medium">
            Aperçu détecté : <span className="font-mono font-bold">{parsed.records.length}</span> ligne(s) prête(s) à valider.
          </div>
        )}

        {fatalError && (
          <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 rounded-md flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{fatalError}</span>
          </div>
        )}

        {report && (
          <div className="space-y-2 p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md">
            <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Import terminé : {report.importedCount} / {report.totalRows} ligne(s) importée(s)
            </div>
            {report.errors.length > 0 && (
              <div className="max-h-36 overflow-y-auto space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800 text-red-600 dark:text-red-400">
                {report.errors.map((e, i) => (
                  <div key={i} className="font-mono text-[11px]">
                    Ligne {e.row} : {e.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 font-medium bg-slate-100 dark:bg-slate-800 rounded-md"
          >
            Fermer
          </button>
          <button
            type="button"
            disabled={importing || parsed.records.length === 0}
            onClick={handleImport}
            className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Validation & Import…' : 'Valider et importer'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

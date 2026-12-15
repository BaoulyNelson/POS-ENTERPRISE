import React, { useState } from 'react';
import { Building2, Upload, User as UserIcon } from 'lucide-react';
import { readImageFileAsDataUrl } from '@/src/utils/imageUpload';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  shape?: 'square' | 'circle';
  fallbackText?: string;
  placeholder?: string;
  uploadLabel?: string;
}

export function ImageUploadField({
  label,
  value,
  onChange,
  shape = 'square',
  fallbackText,
  placeholder = 'https://... ou importer un fichier',
  uploadLabel = 'Importer PNG/JPG',
}: ImageUploadFieldProps) {
  const [error, setError] = useState<string | null>(null);
  const [imgBroken, setImgBroken] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setImgBroken(false);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const containerRound = shape === 'circle' ? 'rounded-full' : 'rounded-md';
  const showImage = Boolean(value.trim()) && !imgBroken;

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
        {label}
      </label>
      <div className="flex items-start gap-3">
        {showImage ? (
          <img
            src={value}
            alt={label}
            referrerPolicy="no-referrer"
            onError={() => setImgBroken(true)}
            className={`w-16 h-16 shrink-0 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 ${containerRound} ${
              shape === 'circle' ? 'object-cover' : 'object-contain p-1'
            }`}
          />
        ) : (
          <div
            className={`w-16 h-16 shrink-0 border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ${containerRound} flex flex-col items-center justify-center text-slate-400`}
          >
            {fallbackText ? (
              <span className="text-xs font-display font-bold text-slate-500 dark:text-slate-400">
                {fallbackText.slice(0, 2).toUpperCase()}
              </span>
            ) : shape === 'circle' ? (
              <UserIcon className="w-6 h-6" />
            ) : (
              <Building2 className="w-6 h-6" />
            )}
          </div>
        )}

        <div className="flex-1 space-y-2 min-w-0">
          <input
            type="text"
            value={value.startsWith('data:') ? '' : value}
            onChange={(e) => {
              setError(null);
              setImgBroken(false);
              onChange(e.target.value);
            }}
            placeholder={value.startsWith('data:') ? 'Image importée (fichier local prêt)' : placeholder}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              {uploadLabel}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {value && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setImgBroken(false);
                  onChange('');
                }}
                className="text-[11px] text-red-600 hover:underline"
              >
                Retirer
              </button>
            )}
            <span className="text-[10px] text-slate-400">PNG, JPG, WEBP · max 1.5 Mo</span>
          </div>
          {error && <p className="text-[11px] text-red-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}

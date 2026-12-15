import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { ImageUploadField } from '@/src/components/ui/ImageUploadField';
import { ModalShell } from '@/src/components/ui/SharedWidgets';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';
import type { CurrencyCode } from '@/src/types/domain';

interface CreateOrganizationModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (orgId: string) => void;
}

export function CreateOrganizationModal({
  open,
  onClose,
  onCreated,
}: CreateOrganizationModalProps) {
  const queryClient = useQueryClient();
  const { setOrganization } = useAppStore();

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [baseCurrency, setBaseCurrency] = useState<CurrencyCode>('HTG');
  const [country, setCountry] = useState('HT');
  const [defaultTaxRate, setDefaultTaxRate] = useState('10.00');
  const [taxId, setTaxId] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [initialBranchName, setInitialBranchName] = useState('');
  const [initialBranchCity, setInitialBranchCity] = useState('Port-au-Prince');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setCode('');
    setName('');
    setLegalName('');
    setBaseCurrency('HTG');
    setCountry('HT');
    setDefaultTaxRate('10.00');
    setTaxId('');
    setPhone('');
    setEmail('');
    setLogoUrl('');
    setInitialBranchName('');
    setInitialBranchCity('Port-au-Prince');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await apiClient.createOrganization({
        code,
        name,
        legalName: legalName || name,
        baseCurrency,
        country,
        defaultTaxRate,
        taxId,
        phone,
        email,
        logoUrl,
        initialBranchName: initialBranchName || `${name.trim()} — Siège`,
        initialBranchCity,
      });
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      setOrganization(created.id, {
        branchId: created.defaultBranchId,
        registerId: created.defaultRegisterId,
        baseCurrency: created.baseCurrency,
      });
      await queryClient.invalidateQueries();
      resetForm();
      onCreated?.(created.id);
      onClose();
    } catch (err) {
      setError((err as ApiError).message || 'Erreur lors de la création de l’entreprise.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Ajouter une nouvelle entreprise"
      subtitle="Provisionne automatiquement la société, sa succursale principale, son entrepôt, sa caisse et son plan comptable."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs rounded">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Code société *</label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="EX: NORD-SA"
              className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Nom commercial *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Nord Logistics & Retail S.A."
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Raison sociale complète</label>
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder="Identique au nom commercial si vide"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Identifiant fiscal (NIF)</label>
            <input
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder="NIF-000-000-000"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Devise de base *</label>
            <select
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value as CurrencyCode)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            >
              <option value="HTG">HTG — Gourde haïtienne</option>
              <option value="USD">USD — Dollar US</option>
              <option value="EUR">EUR — Euro</option>
              <option value="DOP">DOP — Peso dominicain</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">TCA par défaut (%)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={defaultTaxRate}
              onChange={(e) => setDefaultTaxRate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Pays (Code ISO)</label>
            <input
              type="text"
              maxLength={4}
              value={country}
              onChange={(e) => setCountry(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-xs font-medium mb-1">Succursale principale</label>
            <input
              type="text"
              value={initialBranchName}
              onChange={(e) => setInitialBranchName(e.target.value)}
              placeholder="Ex: Siège Cap-Haïtien"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Ville</label>
            <input
              type="text"
              value={initialBranchCity}
              onChange={(e) => setInitialBranchCity(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Téléphone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+509 ..."
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">E-mail de direction</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="contact@entreprise.ht"
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <ImageUploadField
          label="Logo de l’entreprise (URL ou fichier)"
          value={logoUrl}
          onChange={setLogoUrl}
          shape="square"
          fallbackText={code || name}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs bg-slate-100 dark:bg-slate-800 rounded-md font-medium"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md disabled:opacity-60"
          >
            <Building2 className="w-3.5 h-3.5" />
            {submitting ? 'Création…' : 'Créer et activer l’entreprise'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

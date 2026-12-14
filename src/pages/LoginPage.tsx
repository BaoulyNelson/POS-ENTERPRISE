import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DEMO_ORGANIZATIONS, DEMO_USERS } from '@/src/data/demoSeed';
import { apiClient, type ApiError } from '@/src/services/apiClient';
import { useAppStore } from '@/src/store/useAppStore';

const loginSchema = z.object({
  email: z.string().email('Adresse e-mail invalide'),
  password: z.string().min(4, 'Mot de passe requis (min. 4 caractères)'),
  mfaCode: z.string().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite')?.trim() || '';
  const login = useAppStore((s) => s.login);
  const setOrganization = useAppStore((s) => s.setOrganization);
  const apiMode = useAppStore((s) => s.apiMode);

  const demoProfiles = apiMode === 'demo' ? apiClient.getDemoLoginProfiles() : [];
  const profiles = demoProfiles.length > 0 ? demoProfiles : DEMO_USERS;

  const [selectedUserId, setSelectedUserId] = useState(profiles[0].id);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [invitePassword, setInvitePassword] = useState('');
  const [invitePasswordConfirm, setInvitePasswordConfirm] = useState('');
  const [activatingInvite, setActivatingInvite] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: profiles[0].email,
      password: 'demo-enterprise-password',
      mfaCode: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    try {
      const { user, token } = await apiClient.authenticate(values);
      setOrganization(user.organizationId);
      login(user, token);
      navigate('/');
    } catch (err) {
      setAuthError((err as ApiError).message || 'Échec d’authentification.');
    }
  };

  const handleActivateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (invitePassword.length < 8) {
      setAuthError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (invitePassword !== invitePasswordConfirm) {
      setAuthError('Les mots de passe ne correspondent pas.');
      return;
    }
    setActivatingInvite(true);
    try {
      const { user, token } = await apiClient.acceptInvite({
        inviteToken,
        password: invitePassword,
      });
      setOrganization(user.organizationId);
      login(user, token);
      navigate('/');
    } catch (err) {
      setAuthError((err as ApiError).message || 'Lien d’invitation invalide ou expiré.');
    } finally {
      setActivatingInvite(false);
    }
  };

  const selectedUser = profiles.find((u) => u.id === selectedUserId) || profiles[0];
  const selectedOrg = DEMO_ORGANIZATIONS.find((o) => o.id === selectedUser?.organizationId);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-7 shadow-sm space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="w-10 h-10 rounded-md bg-blue-600 text-white font-display font-bold flex items-center justify-center shrink-0">
            PE
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              {t('common.appName')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {inviteToken ? 'Activation de votre compte collaborateur' : t('auth.signInSubtitle')}
            </p>
          </div>
        </div>

        {inviteToken ? (
          <form onSubmit={handleActivateInvite} className="space-y-4">
            {authError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md text-xs text-red-700 dark:text-red-300">
                {authError}
              </div>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Définissez votre mot de passe personnel pour activer votre accès et ouvrir votre session.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nouveau mot de passe (min. 8 caractères)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={invitePassword}
                onChange={(e) => setInvitePassword(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirmer le mot de passe
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={invitePasswordConfirm}
                onChange={(e) => setInvitePasswordConfirm(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md"
              />
            </div>
            <button
              type="submit"
              disabled={activatingInvite}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-md transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {activatingInvite ? 'Activation...' : 'Activer mon compte'}
            </button>
          </form>
        ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {authError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md text-xs text-red-700 dark:text-red-300">
              {authError}
            </div>
          )}

          {apiMode === 'demo' && (
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Profil de démonstration rapide
              </label>
              <select
                value={selectedUserId}
                onChange={(e) => {
                  setSelectedUserId(e.target.value);
                  const u = profiles.find((x) => x.id === e.target.value);
                  if (u) setValue('email', u.email);
                }}
                className="w-full px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100"
              >
                {profiles.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} — {u.roleName}
                  </option>
                ))}
              </select>
              {selectedOrg && (
                <div className="text-[11px] text-slate-500 font-mono">
                  Société : {selectedOrg.name} ({selectedOrg.baseCurrency})
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.emailLabel')}
            </label>
            <input
              type="email"
              {...register('email')}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.email && (
              <p className="text-xs text-red-600 mt-1">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.passwordLabel')}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                {...register('password')}
                className="w-full pl-3 pr-10 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label="Afficher ou masquer le mot de passe"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-red-600 mt-1">{errors.password.message}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.mfaLabel')}
            </label>
            <div className="relative">
              <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="123456"
                {...register('mfaCode')}
                className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-md transition-colors flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            {t('auth.signInButton')}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}

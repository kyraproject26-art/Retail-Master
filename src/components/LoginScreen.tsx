import React, { useState } from 'react';
import { Lock, User as UserIcon, Eye, EyeOff, ArrowRight, ShieldCheck } from 'lucide-react';
import type { ActiveCashierSession, User } from '../types';
import { verifyPassword } from '../lib/auth';
import { checkCashierLoginAllowed } from '../lib/sessionLock';
import { DEFAULT_APP_LOGO } from '../lib/logo';

interface Props {
  users: User[];
  storeName: string;
  logoSrc?: string;
  activeCashierSession?: ActiveCashierSession | null;
  onLoginSuccess: (user: User) => void;
}

export const LoginScreen: React.FC<Props> = ({
  users,
  storeName,
  logoSrc = DEFAULT_APP_LOGO,
  activeCashierSession = null,
  onLoginSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [imageError, setImageError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setError('Masukkan username dan password Anda.');
      return;
    }
    setSubmitting(true);
    try {
      const match = users.find((u) => u.username.toLowerCase() === cleanUser);
      if (!match) {
        setError('Akun tidak ditemukan.');
        return;
      }
      if (!match.isActive) {
        setError('Akun ini sedang dinonaktifkan oleh Admin Utama.');
        return;
      }
      const ok = await verifyPassword(match, password);
      if (!ok) {
        setError('Password yang Anda masukkan salah.');
        return;
      }
      const lockCheck = checkCashierLoginAllowed(match, activeCashierSession);
      if (!lockCheck.allowed) {
        setError(lockCheck.reason || 'Akun kasir lain sedang aktif login.');
        return;
      }
      onLoginSuccess(match);
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Form Panel */}
      <div className="flex-1 flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-20 max-w-2xl mx-auto w-full">
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-6">
            <img
              src={logoSrc}
              alt="Logo Retail Master"
              className="w-10 h-10 rounded-xl shrink-0 object-cover bg-white border border-slate-200 dark:border-slate-800"
            />
            <div>
              <span className="font-display font-bold text-xl tracking-tight text-slate-900 dark:text-white block leading-tight">
                Retail Master
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {storeName}
              </span>
            </div>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            Masuk ke Meja Kasir
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
            Sistem kasir offline-first dengan pencatatan stok, margin dua arah, kasbon pelanggan, dan buku kas terpadu.
          </p>
        </div>

        {activeCashierSession && (
          <div className="mb-4 max-w-md w-full rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
            Kasir aktif saat ini: <strong>{activeCashierSession.name}</strong> (@{activeCashierSession.username}). Akun kasir lain tidak dapat masuk sampai sesi ini logout (Admin tetap dapat masuk).
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 max-w-md w-full">
          <div>
            <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Username
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="contoh: admin atau kasir1"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password akun"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400 font-medium" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold py-2.5 px-4 text-sm transition-colors"
          >
            <span>{submitting ? 'Memverifikasi...' : 'Masuk Sekarang'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 max-w-md w-full">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>Akun awal siap uji (segera ubah password di menu Pengaturan):</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => quickFill('admin', 'admin123')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-600 dark:hover:border-teal-500 px-3.5 py-2.5 transition-colors"
            >
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                ADMINISTRATOR
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                admin / admin123
              </span>
            </button>
            <button
              type="button"
              onClick={() => quickFill('kasir1', 'kasir123')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-600 dark:hover:border-teal-500 px-3.5 py-2.5 transition-colors"
            >
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                Kasir (Siti Rahma)
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                kasir1 / kasir123
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Visual Editorial Panel */}
      <div className="hidden lg:flex lg:w-[46%] relative overflow-hidden bg-slate-900">
        {!imageError ? (
          <img
            src="/src/assets/images/login_retail_store_1798686825346.jpg"
            alt="Meja kasir modern Retail Master"
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-teal-900 via-slate-900 to-slate-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 text-white">
          <p className="text-xs font-medium tracking-wide text-teal-200 mb-2">
            Offline-First · IndexedDB · Siap Operasional Jangka Panjang
          </p>
          <h2 className="font-display text-2xl font-bold leading-snug text-balance">
            Kendali penuh satu Admin Utama untuk seluruh kasir, stok, dan arus kas toko.
          </h2>
          <p className="mt-2.5 text-sm text-slate-200/90 max-w-md leading-relaxed">
            Tetap bertransaksi cepat saat koneksi internet terputus. Sinkronkan kapan saja ke Google Sheets atau Supabase dengan API Secret Token.
          </p>
        </div>
      </div>
    </div>
  );
};

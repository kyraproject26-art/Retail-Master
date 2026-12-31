import React, { useMemo, useState } from 'react';
import { Wallet, LockOpen, Lock, UserPlus, Shield, Power, KeyRound, X, Pencil, Trash2, LogOut } from 'lucide-react';
import type { ActiveCashierSession, CashEntry, Shift, User } from '../types';
import { calculateShiftExpectedCash } from '../lib/finance';
import { canCreateAdmin } from '../lib/auth';
import { formatDateTime, formatRupiah } from '../lib/format';

interface Props {
  currentUser: User;
  users: User[];
  shifts: Shift[];
  cashEntries: CashEntry[];
  activeCashierSession: ActiveCashierSession | null;
  onOpenShift: (openingCash: number, notes?: string) => void;
  onCloseShift: (shiftId: string, actualClosingCash: number, notes?: string) => void;
  onCreateUser: (payload: { username: string; name: string; password: string }) => void;
  onEditUser: (userId: string, payload: { name: string; username: string }) => void;
  onDeleteUser: (userId: string) => void;
  onForceLogoutCashier: () => void;
  onToggleUserActive: (userId: string) => void;
  onResetUserPassword: (userId: string, newPassword: string) => void;
}

export const ShiftsAndUsersScreen: React.FC<Props> = ({
  currentUser,
  users,
  shifts,
  cashEntries,
  activeCashierSession,
  onOpenShift,
  onCloseShift,
  onCreateUser,
  onEditUser,
  onDeleteUser,
  onForceLogoutCashier,
  onToggleUserActive,
  onResetUserPassword,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const activeShift = shifts.find((s) => s.status === 'open' && s.userId === currentUser.id) ?? null;

  const [openingCash, setOpeningCash] = useState('500000');
  const [openNotes, setOpenNotes] = useState('');
  const [actualClosing, setActualClosing] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  // Create cashier user modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [userError, setUserError] = useState('');

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPass, setResetPass] = useState('');

  // Edit cashier modal
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editError, setEditError] = useState('');

  // Delete cashier confirm modal
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);

  const expectedCash = useMemo(
    () => (activeShift ? calculateShiftExpectedCash(activeShift, cashEntries) : 0),
    [activeShift, cashEntries],
  );
  const actualNum = Math.max(0, Number(actualClosing) || 0);
  const diffPreview = actualClosing === '' ? 0 : actualNum - expectedCash;

  const adminExists = !canCreateAdmin(users);

  const handleOpenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenShift(Math.max(0, Number(openingCash) || 0), openNotes.trim() || undefined);
    setOpenNotes('');
  };

  const handleCloseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    onCloseShift(activeShift.id, actualNum, closeNotes.trim() || undefined);
    setActualClosing('');
    setCloseNotes('');
  };

  const handleCreateCashier = (e: React.FormEvent) => {
    e.preventDefault();
    setUserError('');
    const uname = newUsername.trim().toLowerCase();
    if (!uname || !newName.trim() || newPassword.length < 6) {
      setUserError('Username, nama lengkap wajib diisi, dan password minimal 6 karakter.');
      return;
    }
    if (users.some((u) => u.username.toLowerCase() === uname)) {
      setUserError('Username tersebut sudah digunakan.');
      return;
    }
    onCreateUser({ username: uname, name: newName.trim(), password: newPassword });
    setShowAddUser(false);
    setNewUsername('');
    setNewName('');
    setNewPassword('');
  };

  const handleResetPassSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPass.length < 6) return;
    onResetUserPassword(resetTarget.id, resetPass);
    setResetTarget(null);
    setResetPass('');
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError('');
    const uname = editUsername.trim().toLowerCase();
    const fullName = editName.trim();
    if (!uname || !fullName) {
      setEditError('Nama lengkap dan username wajib diisi.');
      return;
    }
    if (users.some((u) => u.id !== editTarget.id && u.username.toLowerCase() === uname)) {
      setEditError('Username tersebut sudah digunakan akun lain.');
      return;
    }
    onEditUser(editTarget.id, { name: fullName, username: uname });
    setEditTarget(null);
  };

  const sortedShifts = [...shifts].sort(
    (a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime(),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
          Shift Laci Kas{isAdmin ? ' & Manajemen User' : ''}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Rekonsiliasi kas laci per petugas{isAdmin ? ' dan kendali tunggal 1 Admin Utama atas seluruh akun kasir.' : '.'}
        </p>
      </div>

      {/* Shift Control */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Wallet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              {activeShift ? 'Tutup Shift Aktif' : 'Buka Shift Baru'}
            </h2>
          </div>

          {!activeShift ? (
            <form onSubmit={handleOpenSubmit} className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Petugas: <strong className="text-slate-800 dark:text-slate-200">{currentUser.name}</strong> ({isAdmin ? 'Admin Utama' : 'Kasir'})
              </p>
              <div>
                <label htmlFor="shift-open-cash" className="block text-xs font-medium mb-1">
                  Modal Awal Laci Tunai (Rp)
                </label>
                <input
                  id="shift-open-cash"
                  type="number"
                  min={0}
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="shift-open-notes" className="block text-xs font-medium mb-1">
                  Catatan (Opsional)
                </label>
                <input
                  id="shift-open-notes"
                  value={openNotes}
                  onChange={(e) => setOpenNotes(e.target.value)}
                  placeholder="mis. Shift pagi"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
              >
                <LockOpen className="w-4 h-4" />
                <span>Buka Shift Kasir</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleCloseSubmit} className="space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Dibuka</span>
                  <span>{formatDateTime(activeShift.openedAt)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Modal Awal</span>
                  <span className="font-mono tabular-nums">{formatRupiah(activeShift.openingCash)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 font-semibold">
                  <span>Ekspektasi Tunai di Laci</span>
                  <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                    {formatRupiah(expectedCash)}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="shift-actual" className="block text-xs font-medium mb-1">
                  Hitung Uang Fisik di Laci (Rp)
                </label>
                <input
                  id="shift-actual"
                  type="number"
                  min={0}
                  required
                  value={actualClosing}
                  onChange={(e) => setActualClosing(e.target.value)}
                  placeholder={String(expectedCash)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              {actualClosing !== '' && (
                <div className="flex justify-between text-xs font-semibold">
                  <span>Selisih Kas</span>
                  <span className={`font-mono tabular-nums ${diffPreview < 0 ? 'text-red-600 dark:text-red-400' : diffPreview > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {diffPreview > 0 ? '+' : ''}
                    {formatRupiah(diffPreview)}
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="shift-close-notes" className="block text-xs font-medium mb-1">
                  Catatan Tutup Shift
                </label>
                <input
                  id="shift-close-notes"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="mis. Klop / kurang uang receh"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-sm font-semibold"
              >
                <Lock className="w-4 h-4" />
                <span>Tutup &amp; Rekap Shift</span>
              </button>
            </form>
          )}
        </div>

        {/* Shift History */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              Riwayat Shift Kasir ({sortedShifts.length})
            </h2>
          </div>
          <table className="w-full text-xs border-collapse min-w-[540px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                <th className="py-2.5 px-4">Petugas &amp; Waktu</th>
                <th className="py-2.5 px-3 text-right">Modal Awal</th>
                <th className="py-2.5 px-3 text-right">Fisik Akhir</th>
                <th className="py-2.5 px-3 text-right">Selisih</th>
                <th className="py-2.5 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sortedShifts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Belum ada riwayat shift.
                  </td>
                </tr>
              ) : (
                sortedShifts.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{s.userName}</p>
                      <p className="text-slate-500">{formatDateTime(s.openedAt)}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{formatRupiah(s.openingCash)}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {s.status === 'closed' ? formatRupiah(s.actualClosingCash ?? 0) : '-'}
                    </td>
                    <td className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${(s.cashDifference ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {s.status === 'closed' ? formatRupiah(s.cashDifference ?? 0) : '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className={s.status === 'open' ? 'text-teal-700 dark:text-teal-400 font-semibold' : 'text-slate-500'}>
                        {s.status === 'open' ? 'Aktif' : 'Selesai'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Management — Admin Utama ONLY */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                Manajemen User (1 Admin Utama + Multi Kasir)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {adminExists
                  ? 'Akun Admin Utama terkunci tunggal. Maksimal 1 akun kasir dapat login bersamaan dengan Admin.'
                  : 'Belum ada Admin Utama.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeCashierSession && (
                <button
                  type="button"
                  onClick={onForceLogoutCashier}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Paksa Logout: {activeCashierSession.name}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setUserError('');
                  setShowAddUser(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                <span>Tambah Akun Kasir</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 bg-slate-50 dark:bg-slate-950/40">
                  <th className="py-2.5 px-5">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Username</th>
                  <th className="py-2.5 px-3">Peran</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => {
                  const isLoggedInCashier = activeCashierSession?.userId === u.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{u.name}</span>
                          {isLoggedInCashier && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                              Sedang Login
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-300">{u.username}</td>
                      <td className="py-3 px-3 text-xs font-medium">
                        {u.role === 'admin' ? (
                          <span className="text-teal-700 dark:text-teal-400">Admin Utama (Tunggal)</span>
                        ) : (
                          <span className="text-slate-600 dark:text-slate-300">Kasir / Staf</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <span className={u.isActive ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-red-600 dark:text-red-400 font-medium'}>
                          {u.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {u.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditTarget(u);
                                setEditName(u.name);
                                setEditUsername(u.username);
                                setEditError('');
                              }}
                              aria-label={`Edit user ${u.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPass('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reset PW</span>
                          </button>
                          {u.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onToggleUserActive(u.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>{u.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(u)}
                                aria-label={`Hapus user ${u.name}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showAddUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateCashier} className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Tambah Akun Kasir Baru
              </h3>
              <button type="button" onClick={() => setShowAddUser(false)} aria-label="Tutup form user">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Peran otomatis ditetapkan sebagai <strong>Kasir / Staf</strong>. Sistem menjaga hanya ada 1 akun Admin Utama.
            </p>
            <div>
              <label htmlFor="u-name" className="block text-xs font-medium mb-1">Nama Lengkap *</label>
              <input id="u-name" required value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="u-username" className="block text-xs font-medium mb-1">Username *</label>
              <input id="u-username" required value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="mis. kasir3" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="u-password" className="block text-xs font-medium mb-1">Password Awal (min. 6 karakter) *</label>
              <input id="u-password" type="password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            {userError && <p className="text-xs text-red-600 dark:text-red-400">{userError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddUser(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">Buat Akun Kasir</button>
            </div>
          </form>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleResetPassSubmit} className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">Reset Password</h3>
              <button type="button" onClick={() => setResetTarget(null)} aria-label="Tutup reset password">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <p className="text-xs text-slate-500">Akun: <strong>{resetTarget.name}</strong> ({resetTarget.username})</p>
            <div>
              <label htmlFor="reset-pw" className="block text-xs font-medium mb-1">Password Baru (min. 6 karakter)</label>
              <input id="reset-pw" type="password" required minLength={6} value={resetPass} onChange={(e) => setResetPass(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">Simpan Password</button>
            </div>
          </form>
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-label="Edit Akun Kasir">
          <form onSubmit={handleEditSubmit} className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Edit Akun Kasir
              </h3>
              <button type="button" onClick={() => setEditTarget(null)} aria-label="Tutup edit kasir">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div>
              <label htmlFor="eu-name" className="block text-xs font-medium mb-1">Nama Lengkap *</label>
              <input
                id="eu-name"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="eu-username" className="block text-xs font-medium mb-1">Username *</label>
              <input
                id="eu-username"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            {editError && <p className="text-xs text-red-600 dark:text-red-400">{editError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold">Simpan Perubahan</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-label="Konfirmasi Hapus Akun Kasir">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-red-600 dark:text-red-400">
                Hapus Akun Kasir
              </h3>
              <button type="button" onClick={() => setDeleteTarget(null)} aria-label="Tutup konfirmasi hapus">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Yakin ingin menghapus akun kasir <strong>{deleteTarget.name}</strong> (<span className="font-mono">{deleteTarget.username}</span>)? Riwayat transaksi lama tetap tersimpan aman.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUser(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
              >
                Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

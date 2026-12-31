import React, { useMemo, useState } from 'react';
import { Plus, Search, Wallet, Edit3, Trash2, X } from 'lucide-react';
import type { Customer, FundSource, KasbonPayment } from '../types';
import { formatDateTime, formatRupiah } from '../lib/format';

interface Props {
  customers: Customer[];
  kasbonPayments: KasbonPayment[];
  onSaveCustomer: (data: { name: string; phone: string; address: string }, existingId?: string) => void;
  onDeleteCustomer: (id: string) => void;
  onPayKasbon: (payload: {
    customerId: string;
    amount: number;
    paymentMethod: 'tunai' | 'transfer' | 'qris';
    fundSource: FundSource;
    notes?: string;
  }) => void;
}

export const CustomersScreen: React.FC<Props> = ({
  customers,
  kasbonPayments,
  onSaveCustomer,
  onDeleteCustomer,
  onPayKasbon,
}) => {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'tunai' | 'transfer' | 'qris'>('tunai');
  const [payNotes, setPayNotes] = useState('');

  const totalDebt = useMemo(() => customers.reduce((s, c) => s + c.debtBalance, 0), [customers]);
  const debtorsCount = useMemo(() => customers.filter((c) => c.debtBalance > 0).length, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q),
    );
  }, [customers, search]);

  const openNew = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setAddress('');
    setShowForm(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setAddress(c.address);
    setShowForm(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSaveCustomer({ name: name.trim(), phone: phone.trim(), address: address.trim() }, editing?.id);
    setShowForm(false);
  };

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingCustomer) return;
    const amt = Math.min(payingCustomer.debtBalance, Math.max(0, Number(payAmount) || 0));
    if (amt <= 0) return;
    onPayKasbon({
      customerId: payingCustomer.id,
      amount: amt,
      paymentMethod: payMethod,
      fundSource: payMethod === 'tunai' ? 'kas_laci' : 'bank_qris',
      notes: payNotes.trim() || undefined,
    });
    setPayingCustomer(null);
    setPayAmount('');
    setPayNotes('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Pelanggan &amp; Buku Kasbon
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {customers.length} pelanggan · {debtorsCount} memiliki piutang aktif · Total {formatRupiah(totalDebt)}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Pelanggan</span>
        </button>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama, nomor WA, atau alamat..."
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/40">
              <th className="py-3 px-4">Pelanggan</th>
              <th className="py-3 px-3">No. WhatsApp</th>
              <th className="py-3 px-3">Alamat</th>
              <th className="py-3 px-3 text-right">Saldo Kasbon</th>
              <th className="py-3 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                  Belum ada data pelanggan yang cocok.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{c.name}</td>
                  <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-300">{c.phone || '-'}</td>
                  <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400">{c.address || '-'}</td>
                  <td className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${c.debtBalance > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {c.debtBalance > 0 ? formatRupiah(c.debtBalance) : 'Lunas'}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center justify-end gap-1.5">
                      {c.debtBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingCustomer(c);
                            setPayAmount(String(c.debtBalance));
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Bayar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        aria-label={`Edit pelanggan ${c.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomer(c.id)}
                        aria-label={`Hapus pelanggan ${c.name}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Kasbon Repayment History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            Riwayat Cicilan &amp; Pelunasan Kasbon ({kasbonPayments.length})
          </h2>
        </div>
        {kasbonPayments.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Belum ada pembayaran kasbon tercatat.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {kasbonPayments.map((kp) => (
              <div key={kp.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{kp.customerName}</p>
                  <p className="text-slate-500 mt-0.5">
                    {formatDateTime(kp.createdAt)} · {kp.paymentMethod.toUpperCase()} · Oleh {kp.userName}
                    {kp.notes ? ` · ${kp.notes}` : ''}
                  </p>
                </div>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  +{formatRupiah(kp.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                {editing ? 'Edit Pelanggan' : 'Tambah Pelanggan Baru'}
              </h3>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Tutup form pelanggan">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div>
              <label htmlFor="cust-name" className="block text-xs font-medium mb-1">Nama Pelanggan *</label>
              <input id="cust-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="cust-phone" className="block text-xs font-medium mb-1">No. WhatsApp</label>
              <input id="cust-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0812..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label htmlFor="cust-address" className="block text-xs font-medium mb-1">Alamat</label>
              <textarea id="cust-address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {payingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handlePaySubmit} className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Pelunasan / Cicilan Kasbon
              </h3>
              <button type="button" onClick={() => setPayingCustomer(null)} aria-label="Tutup modal kasbon">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3 text-xs flex justify-between">
              <span>{payingCustomer.name}</span>
              <span className="font-mono font-bold text-red-600 dark:text-red-400 tabular-nums">
                Sisa {formatRupiah(payingCustomer.debtBalance)}
              </span>
            </div>
            <div>
              <label htmlFor="pay-amount" className="block text-xs font-medium mb-1">Nominal Bayar (Rp)</label>
              <input id="pay-amount" type="number" min={1} max={payingCustomer.debtBalance} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums" />
            </div>
            <div>
              <label htmlFor="pay-method" className="block text-xs font-medium mb-1">Metode Pembayaran (otomatis masuk Buku Kas)</label>
              <select id="pay-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'tunai' | 'transfer' | 'qris')} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="tunai">Tunai (Masuk Kas Laci)</option>
                <option value="transfer">Transfer Bank (Masuk Bank/QRIS)</option>
                <option value="qris">QRIS (Masuk Bank/QRIS)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pay-notes" className="block text-xs font-medium mb-1">Catatan (Opsional)</label>
              <input id="pay-notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="mis. Cicilan ke-1" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayingCustomer(null)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">Simpan Pembayaran</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

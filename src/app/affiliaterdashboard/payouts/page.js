'use client';

import React, { useEffect, useState } from 'react';
import {
  DollarSign, Clock, AlertCircle, Plus, CreditCard, X,
  ArrowUpRight, Shield, Loader2
} from 'lucide-react';
import { fetchPayoutHistory } from '@/actions/affiliateActions';

function formatDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit' })
    : 'Not recorded';
}

function formatAmount(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return 'Not recorded';
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : 'Not recorded';
}

export default function PayoutsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [payoutHistory, setPayoutHistory] = useState([]);

  useEffect(() => {
    let active = true;
    async function loadPayoutData() {
      try {
        const data = await fetchPayoutHistory();
        if (!Array.isArray(data)) throw new Error('Invalid payout response');
        if (active) setPayoutHistory(data);
      } catch {
        if (active) setError('Unable to load withdrawal history.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadPayoutData();
    return () => { active = false; };
  }, []);

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center space-y-3">
        <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
        <p className="text-xs text-slate-500 font-medium">Fetching financial records...</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Payouts & Withdrawal Center</h1>
          <p className="text-xs text-slate-500 mt-1">
            Review payout requirements and latest 100 recorded requests; transfer status is not independently verified.
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-xs transition-all cursor-pointer self-start sm:self-auto active:scale-95"
        >
          <Plus className="w-4 h-4" /> Payout Requirements
        </button>
      </div>

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-2xl text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* 1. FINANCIAL CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        {/* Available for Withdrawal */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Available Balance</span>
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-slate-900">Not verified</p>
            <p className="text-[10px] text-slate-400 mt-2 flex items-center gap-1 font-medium">
              <Shield className="w-3.5 h-3.5 text-emerald-500" /> Withdrawals temporarily unavailable
            </p>
          </div>
        </div>

        {/* Pending Balance */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pending Balance</span>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-amber-600">Not verified</p>
            <p className="text-[10px] text-slate-400 mt-2 font-medium">Seven-day return hold after verified delivery</p>
          </div>
        </div>

        {/* Total Paid Out */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Lifetime Earnings Paid</span>
            <div className="p-2.5 bg-purple-50 text-purple-600 rounded-xl">
              <ArrowUpRight className="w-5 h-5" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-slate-900">Not verified</p>
            <p className="text-[10px] text-slate-400 mt-2 font-medium">Requires verified completed transfers</p>
          </div>
        </div>

      </div>

      {/* 2. PAYOUT HISTORY TABLE */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Withdrawal History</h3>
            <p className="text-xs text-slate-400">Recorded requests only; paid status does not establish verified transfer evidence</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-100">
                <th className="py-3.5 px-5">Reference ID</th>
                <th className="py-3.5 px-5">Date Requested</th>
                <th className="py-3.5 px-5">Payout Method</th>
                <th className="py-3.5 px-5">Recorded amount (currency unverified)</th>
                <th className="py-3.5 px-5 text-right">Recorded Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payoutHistory.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-xs font-medium">
                    {error ? 'Withdrawal history unavailable.' : 'No withdrawal history found.'}
                  </td>
                </tr>
              ) : (
                payoutHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-slate-900 font-bold uppercase">
                      PAY-{item.id.slice(0, 8)}
                    </td>
                    <td className="py-3.5 px-5 text-slate-500 font-medium">
                      {formatDate(item.created_at)}
                    </td>
                    <td className="py-3.5 px-5 font-bold text-slate-800 flex items-center gap-2 capitalize">
                      <CreditCard className="w-4 h-4 text-slate-400" /> {item.method || 'Not recorded'}
                    </td>
                    <td className="py-3.5 px-5 font-black text-slate-900 text-sm">
                      {formatAmount(item.amount)}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200">
                        {item.status || 'Unknown'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <div role="dialog" aria-modal="true" aria-labelledby="payout-title" className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-5">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h2 id="payout-title" className="text-sm font-bold text-slate-900">Payout Requirements</h2>
              <button type="button" aria-label="Close" onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-amber-800 bg-amber-50 p-3 rounded-xl">
              Withdrawal requests are unavailable until verified balances, identity and settlement controls are connected.
            </p>
            <ul className="list-disc pl-5 space-y-2 text-xs text-slate-600">
              <li>Documented minimum: PKR 1,000; activation pending.</li>
              <li>KYC and payout account: verification status unavailable.</li>
              <li>Seven-day return hold after verified delivery, subject to refund checks.</li>
              <li>Documented Friday schedule; activation pending.</li>
            </ul>
            <button type="button" onClick={() => setIsModalOpen(false)} className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs py-2.5 rounded-xl">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

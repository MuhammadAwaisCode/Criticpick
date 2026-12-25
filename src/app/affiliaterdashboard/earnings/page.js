'use client';

import React, { useEffect, useState } from 'react';
import {
  Wallet, ArrowUpRight, DollarSign, CreditCard, PieChart,
  Sparkles, Loader2, AlertCircle, X
} from 'lucide-react';
import { fetchCommissionsLog } from '@/actions/affiliateActions';

const revenueSources = [
  { name: 'Direct Product Sales' },
  { name: 'Tier-1 Network Bonus' },
  { name: 'Tier-2 Network Bonus' }
];

export default function FinancialEarningsPage() {
  const [timeRange, setTimeRange] = useState('30days');
  const [commissions, setCommissions] = useState(null);
  const [asOf, setAsOf] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadData() {
      try {
        const data = await fetchCommissionsLog();
        if (!Array.isArray(data)) throw new Error('Invalid response');
        if (active) {
          setAsOf(Date.now());
          setCommissions(data);
        }
      } catch {
        if (active) setError('Unable to load commission records.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadData();
    return () => { active = false; };
  }, []);

  const cutoff = asOf - (timeRange === '7days' ? 7 : 30) * 86400000;
  const filteredCommissions = commissions === null ? null : commissions.filter(c => {
    if (timeRange === 'all') return true;
    const timestamp = Date.parse(c.created_at);
    return Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= asOf;
  });

  const recordedCounts = filteredCommissions === null ? null : Object.fromEntries(
    ['pending', 'held', 'cleared', 'paid'].map(status => [status,
      filteredCommissions.filter(row => typeof row.status === 'string' && row.status.trim().toLowerCase() === status).length])
  );

  if (loading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center space-y-3">
        <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
        <p className="text-xs text-slate-500 font-medium">Loading financial metrics...</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Financial Earnings</h1>
          <p className="text-xs text-slate-500 mt-1">Latest 100 recorded commissions; ledger clearance and payout eligibility are not verified.</p>
        </div>
        <div className="flex items-center gap-2 bg-white border border-slate-200 p-1 rounded-xl shadow-xs self-start sm:self-auto">
          {['7days', '30days', 'all'].map(range => (
            <button key={range} type="button" onClick={() => setTimeRange(range)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${timeRange === range ? 'bg-purple-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}>
              {range === '7days' ? 'Last 7 Days' : range === '30days' ? 'Last 30 Days' : 'All Loaded'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-gradient-to-br from-purple-900 via-purple-800 to-slate-900 text-white rounded-2xl p-5 shadow-md flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] font-bold text-purple-200 uppercase tracking-wider">Available for Payout</p>
              <h2 className="text-2xl font-black mt-1">Not verified</h2>
            </div>
            <div className="p-2.5 bg-purple-700/50 border border-purple-500/30 rounded-xl"><Wallet className="w-5 h-5 text-purple-200" /></div>
          </div>
          <div className="mt-6 pt-4 border-t border-purple-700/50 flex justify-between items-center gap-2">
            <span className="text-[11px] text-purple-200">Withdrawals unavailable</span>
            <button type="button" onClick={() => setIsModalOpen(true)} className="bg-white text-purple-900 hover:bg-purple-50 font-bold text-xs px-3.5 py-1.5 rounded-lg flex items-center gap-1">
              Requirements <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Pending Balance</p>
              <h2 className="text-2xl font-black text-slate-900 mt-1">Not verified</h2>
            </div>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl"><DollarSign className="w-5 h-5" /></div>
          </div>
          <p className="text-[11px] text-slate-400 mt-4">Seven-day return hold begins after verified delivery. Clearance starts on Day 8, subject to eligibility and refund checks.</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Lifetime Payouts</p>
              <h2 className="text-2xl font-black text-slate-900 mt-1">Not verified</h2>
            </div>
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl"><CreditCard className="w-5 h-5" /></div>
          </div>
          <p className="text-[11px] text-slate-400 mt-4">Only verified completed transfers count as paid.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Revenue Stream Breakdown</h2>
              <p className="text-[11px] text-slate-500">Visible records in selected period: {filteredCommissions === null ? 'Unavailable' : filteredCommissions.length}</p>
            </div>
            <div className="p-2 bg-slate-100 text-slate-600 rounded-lg"><PieChart className="w-4 h-4" /></div>
          </div>
          <p className="text-xs text-slate-500">{recordedCounts ? `Recorded statuses: ${recordedCounts.pending} pending · ${recordedCounts.held} held · ${recordedCounts.cleared} cleared · ${recordedCounts.paid} paid.` : 'Recorded statuses unavailable.'} These counts are not verified balances. Amounts and source breakdown require verified attribution and currency data.</p>
          <div className="space-y-4 pt-2">
            {revenueSources.map(source => (
              <div key={source.name} className="space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-800">{source.name}</span>
                  <span className="text-slate-500">Not verified</span>
                </div>
                <div className="w-full bg-slate-100 h-2 rounded-full" />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-purple-50/60 border border-purple-100 rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700"><Sparkles className="w-4 h-4" /> Payout Schedule Note</div>
            <p className="text-xs text-slate-600 leading-relaxed">Documented defaults: Friday payouts, minimum PKR 1,000. Verified KYC and cleared balance required.</p>
          </div>
          <div className="bg-white p-3 rounded-xl border border-purple-200/60 space-y-1">
            <p className="text-[10px] uppercase font-bold text-slate-400">Next Scheduled Cycle</p>
            <p className="text-xs font-bold text-slate-900">Not confirmed</p>
          </div>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div role="dialog" aria-modal="true" aria-labelledby="payout-title" className="bg-white rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl relative">
            <button type="button" aria-label="Close" onClick={() => setIsModalOpen(false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            <h3 id="payout-title" className="text-lg font-bold text-slate-900">Payout Requirements</h3>
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Payout requests are unavailable until verified balances, KYC and settlement controls are connected.</span>
            </div>
            <ul className="list-disc pl-5 space-y-2 text-xs text-slate-600">
              <li>Minimum payout awaits approval.</li>
              <li>Verified identity and bound payout account.</li>
              <li>Completed return hold and refund checks.</li>
              <li>Payout schedule awaits approval.</li>
            </ul>
            <button type="button" onClick={() => setIsModalOpen(false)} className="w-full py-2 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

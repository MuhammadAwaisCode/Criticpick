'use client';

import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Search, 
  DollarSign, 
  CheckCircle2, 
  XCircle,
  Loader2,
  Copy,
  Share2
} from 'lucide-react';
import { fetchDirectReferrals, fetchAffiliateMasterReferralLink } from '@/actions/affiliateActions';

export default function DirectReferralsPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [referrals, setReferrals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [invitationLink, setInvitationLink] = useState('');
  const [invitationLoading, setInvitationLoading] = useState(true);
  const [invitationStatus, setInvitationStatus] = useState('');

  useEffect(() => {
    let active = true;

    fetchAffiliateMasterReferralLink()
      .then(link => {
        if (active) setInvitationLink(link || '');
      })
      .catch(() => {
        if (active) setInvitationLink('');
      })
      .finally(() => {
        if (active) setInvitationLoading(false);
      });

    return () => { active = false; };
  }, []);

  const copyInvitation = async () => {
    if (!invitationLink) return;

    try {
      await navigator.clipboard.writeText(invitationLink);
      setInvitationStatus('Link copied.');
    } catch {
      setInvitationStatus('Unable to copy. Select the link manually.');
    }
  };

  const shareInvitation = async () => {
    if (!invitationLink) return;

    const shareData = {
      title: 'Join My Affiliate Network',
      text: 'Register using my referral link and apply to become a Criticpick affiliate.',
      url: invitationLink
    };

    setInvitationStatus('');

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        const url = 'https://api.whatsapp.com/send?text=' +
          encodeURIComponent(shareData.text + ' ' + shareData.url);

        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setInvitationStatus('Unable to share. Use Copy instead.');
      }
    }
  };

  // Dynamic user ID handled inside Server Action
  const affiliateId = 'CURRENT_USER_ID';

  // Fetch Live Direct Referrals from Supabase
  useEffect(() => {
    let active = true;
    async function loadReferrals() {
      try {
        const data = await fetchDirectReferrals(affiliateId);
        if (!Array.isArray(data)) throw new Error('Invalid referrals');
        const formatted = data.map(item => ({
          id: item.id,
          name: item.full_name || 'Affiliate Partner',
          rank: item.rank || 'Rank not recorded',
          joinedDate: item.created_at && Number.isFinite(Date.parse(item.created_at))
            ? new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }) : '—',
          status: 'Not verified',
          totalSalesGenerated: 'Not verified',
          yourCommission: 'Not verified',
          avatar: item.full_name ? item.full_name.trim().slice(0, 2).toUpperCase() : 'AF'
        }));
        if (active) setReferrals(formatted);
      } catch {
        if (active) setError('Unable to load direct referrals.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadReferrals();
    return () => { active = false; };
  }, []);

  const filteredReferrals = referrals.filter(ref => {
    const matchesSearch = ref.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          ref.rank.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'All' || ref.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Direct Referrals</h1>
          <p className="text-xs text-slate-500 mt-1">
            Track direct partners and their monthly sales qualification. <span className="font-bold text-purple-600">1% Silver team commission is subject to eligibility.</span>
          </p>
        </div>
      </div>

      {/* QUICK INVITE BANNER */}
      <div className="bg-gradient-to-r from-purple-900 via-purple-800 to-slate-900 rounded-2xl p-5 text-white shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="bg-purple-700/60 text-purple-200 text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-purple-500/30">
              Grow Your Tier Network
            </span>
          </div>
          <h2 className="text-base font-bold">Invite Affiliates & Grow Your Team</h2>
          <p className="text-xs text-purple-200/80">
            Silver qualification and override eligibility await approval. Recruiting a partner alone earns no commission.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto bg-purple-950/60 border border-purple-700/40 p-1.5 rounded-xl">
          {invitationLink ? (
            <div className="min-w-0 w-full space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={invitationLink}
                  aria-label="Sponsor invitation link"
                  className="min-w-0 flex-1 bg-transparent text-xs text-white px-2 py-2"
                />
                <button
                  type="button"
                  onClick={copyInvitation}
                  className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={shareInvitation}
                  className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
              </div>
              {invitationStatus && (
                <p role="status" className="text-xs text-purple-200 px-2">
                  {invitationStatus}
                </p>
              )}
            </div>
          ) : (
            <p role="status" className="text-xs text-purple-200 px-3 py-2">
              {invitationLoading
                ? 'Loading invitation link...'
                : 'Sponsor invitation link unavailable.'}
            </p>
          )}
        </div>
      </div>

      {/* METRICS OVERVIEW */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Visible Directs</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{loading || error ? '—' : referrals.length}</p>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Active Partners</p>
            <p className="text-2xl font-black text-emerald-600 mt-0.5">
              — / 25
            </p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Tier Commissions</p>
            <p className="text-2xl font-black text-purple-600 mt-0.5">Not verified</p>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

      </div>

      <p className="text-xs text-slate-500">Monthly target: 25 direct partners with PKR 6,000 eligible personal sales each. Visible records may be limited by access controls; qualification and commissions are not verified.</p>

      {/* TABLE CONTROLS */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row gap-3 justify-between items-center">
        
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input 
            type="text"
            placeholder="Search by name or recorded rank..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2.5 text-slate-800 focus:outline-none focus:border-purple-600 focus:bg-white transition-all"
          />
        </div>

        <div className="flex gap-2 w-full sm:w-auto">
          {['All', 'Active', 'Inactive', 'Not verified'].map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                statusFilter === status 
                  ? 'bg-purple-600 text-white' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

      </div>

      {/* REFERRALS TABLE */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-3.5 px-4">Affiliate</th>
                <th className="py-3.5 px-4">Joined Date</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Eligible Monthly Sales (PKR)</th>
                <th className="py-3.5 px-4 text-right">Verified Commission</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center">
                    <Loader2 className="w-6 h-6 text-purple-600 animate-spin mx-auto" />
                  </td>
                </tr>
              ) : filteredReferrals.length > 0 ? (
                filteredReferrals.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                    
                    {/* User Info */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-purple-100 text-purple-700 font-bold flex items-center justify-center text-xs shrink-0 border border-purple-200">
                          {item.avatar}
                        </div>
                        <div>
                          <p className="font-bold text-slate-900">{item.name}</p>
                          <p className="text-[11px] text-slate-400">Recorded rank: {item.rank}</p>
                        </div>
                      </div>
                    </td>

                    {/* Joined Date */}
                    <td className="py-3.5 px-4 text-slate-600 font-medium">
                      {item.joinedDate}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        item.status === 'Active'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        {item.status === 'Active' ? <CheckCircle2 className="w-3 h-3" /> : item.status === 'Inactive' ? <XCircle className="w-3 h-3" /> : null}
                        {item.status}
                      </span>
                    </td>

                    {/* Generated Sales */}
                    <td className="py-3.5 px-4 text-right font-bold text-slate-800">
                      {item.totalSalesGenerated}
                    </td>

                    {/* Commission */}
                    <td className="py-3.5 px-4 text-right font-black text-emerald-600">
                      {item.yourCommission}
                    </td>

                  </tr>
                ))
              ) : null}
            </tbody>
          </table>
        </div>

        {!loading && filteredReferrals.length === 0 && (
          <div className="p-8 text-center text-slate-400 text-xs">
            {error || 'No visible direct referrals match your search.'}
          </div>
        )}
      </div>

    </div>
  );
}
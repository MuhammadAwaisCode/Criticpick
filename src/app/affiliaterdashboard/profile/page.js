'use client';

import React, { useState, useEffect } from 'react';
import { 
  User, 
  Mail, 
  Phone, 
  Globe, 
  MapPin, 
  CreditCard, 
  CheckCircle2, 
  Clock,
  AlertCircle, 
  Save,
  Loader2
} from 'lucide-react';
import { fetchAffiliateProfile, updateAffiliateProfile } from '@/actions/affiliateActions';

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const res = await fetchAffiliateProfile();
        if (!res?.id) throw new Error('Profile unavailable');
        if (active) {
          setProfile({
            fullName: res.full_name ?? '',
            email: res.email ?? '',
            phone: res.phone ?? '',
            country: res.country ?? '',
            address: res.address ?? '',
            preferredPayoutMethod: res.preferred_payout_method ?? ''
          });
        }
      } catch {
        if (active) setError('Unable to load your affiliate profile.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || !profile) return;
    setSaving(true);
    setError('');
    setSavedSuccess(false);

    try {
      const { fullName, phone, country, address } = profile;
      const res = await updateAffiliateProfile(undefined, {
        fullName, phone, country, address
      });
      if (!res?.success) throw new Error('Save failed');
      setSavedSuccess(true);
    } catch {
      setError('Unable to save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      
      {/* Page Title */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Profile & Payout Settings</h1>
        <p className="text-xs text-slate-500 mt-1">Manage your personal information, KYC verification status, and withdrawal accounts.</p>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
        <Clock className="w-5 h-5 text-amber-600 shrink-0" />
        <div>
          <h4 className="text-sm font-bold text-amber-900">KYC status not verified</h4>
          <p className="text-xs text-amber-700 mt-0.5">Verified identity and a verified payout account are required before withdrawals.</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-4 rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Save Success Alert */}
      {savedSuccess && (
        <div className="bg-purple-50 border border-purple-200 text-purple-900 text-xs font-bold p-4 rounded-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-purple-600" /> Profile information updated successfully!
        </div>
      )}

      {profile && (
      <form onSubmit={handleSubmit} className="space-y-6">
        <fieldset disabled={saving} className="space-y-6">
        {/* 1. PERSONAL DETAILS SECTION */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <User className="w-4 h-4 text-purple-600" /> Personal Information
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-slate-700">Full Name</label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={profile.fullName}
                  onChange={(e) => { setSavedSuccess(false); setProfile(prev => ({ ...prev, fullName: e.target.value })); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-800 font-medium focus:outline-none focus:border-purple-600"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="email"
                  value={profile.email}
                  disabled
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-500 font-medium cursor-not-allowed"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Phone Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={profile.phone}
                  onChange={(e) => { setSavedSuccess(false); setProfile(prev => ({ ...prev, phone: e.target.value })); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-800 font-medium focus:outline-none focus:border-purple-600"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Country</label>
              <div className="relative">
                <Globe className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={profile.country}
                  onChange={(e) => { setSavedSuccess(false); setProfile(prev => ({ ...prev, country: e.target.value })); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-800 font-medium focus:outline-none focus:border-purple-600"
                  required
                />
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="font-bold text-slate-700">Residential Address</label>
              <div className="relative">
                <MapPin className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={profile.address}
                  onChange={(e) => { setSavedSuccess(false); setProfile(prev => ({ ...prev, address: e.target.value })); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-800 font-medium focus:outline-none focus:border-purple-600"
                  required
                />
              </div>
            </div>
          </div>
        </div>

        {/* 2. PAYMENT METHODS SECTION */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-purple-600" /> Payout Method & Bank Details
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">Payout account changes are unavailable until secure verification is connected.</p>
          </div>
          <p className="text-xs text-slate-700">
            Recorded method: {profile.preferredPayoutMethod || 'Not configured'}
          </p>
          <p className="text-xs text-slate-500">Account details are not displayed or collected here.</p>
        </div>
        </fieldset>

        {/* Action Button */}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-6 py-3 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer shadow-xs disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : 'Save Profile Details'}
          </button>
        </div>
      </form>
      )}

    </div>
  );
}
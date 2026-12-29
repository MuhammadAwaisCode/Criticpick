'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { fetchAccountProfile, updateAccountProfile } from '@/actions/accountProfileActions';
import { useRouter } from 'next/navigation';

const PROFILE_TABS = [
  { key: 'overview', label: 'Account Overview', icon: 'fa-user-cog' },
  { key: 'dashboard', label: 'Customer Dashboard', icon: 'fa-gauge-high' },
  { key: 'orders', label: 'My Orders', icon: 'fa-box' },
  { key: 'wishlist', label: 'Wishlist', icon: 'fa-heart' },
  { key: 'addresses', label: 'Addresses', icon: 'fa-map-marked-alt' },
];

const REGIONS = [
  { value: 'PK', label: 'Pakistan' },
  { value: 'AE', label: 'UAE' },
  { value: 'SA', label: 'Saudi Arabia' },
];

const EMPTY_PROFILE = {
  name: '',
  email: '',
  phone: '',
  region: '',
  address: '',
};

export default function ProfilePage() {
  const router = useRouter();
  const [formValues,setFormValues] = useState(EMPTY_PROFILE);
  const [savedValues,setSavedValues] = useState(EMPTY_PROFILE);
  const [isSaving,setIsSaving] = useState(false);
  const [isLoading,setIsLoading] = useState(true);
  const [loadError,setLoadError] = useState('');
  const [saveStatus,setSaveStatus] = useState({message:'',isError:false});
  const lock = useRef(false);
  const hasUnsavedChanges = JSON.stringify(formValues)!==JSON.stringify(savedValues);
  useEffect(()=>{
    let active=true;
    const links={ '#orders':'/customerportal/orders','#wishlist':'/customerportal/wishlist','#addresses':'/customerportal/profile' };
    if (links[window.location.hash]) { router.replace(links[window.location.hash]); return; }
    (async()=>{try {const result=await fetchAccountProfile(); if(!active)return; if(!result.success){setLoadError(result.error);return;} setFormValues(result.profile);setSavedValues(result.profile);} catch {if(active)setLoadError('Unable to load profile.');} finally {if(active)setIsLoading(false);}})();
    return ()=>{active=false;};
  },[router]);
  function handleFieldChange(field,value){if(lock.current)return;setFormValues(prev=>({...prev,[field]:value}));setSaveStatus({message:'',isError:false});}
  function handleCancel(){if(lock.current)return;setFormValues(savedValues);setSaveStatus({message:'',isError:false});}
  async function handleSubmit(event){
    event.preventDefault();if(lock.current||!hasUnsavedChanges||loadError)return;
    lock.current=true;setIsSaving(true);setSaveStatus({message:'',isError:false});
    try {const {name,phone,region,address}=formValues;const result=await updateAccountProfile({name,phone,region,address});if(!result.success){setSaveStatus({message:result.error,isError:true});return;}setFormValues(result.profile);setSavedValues(result.profile);setSaveStatus({message:'Profile updated successfully.',isError:false});}
    catch {setSaveStatus({message:'Unable to save profile.',isError:true});}finally{lock.current=false;setIsSaving(false);}
  }
  const initial=(savedValues.name.trim().charAt(0)||'U').toUpperCase();
  const createdAt=savedValues.createdAt?new Date(savedValues.createdAt):null;
  const memberYear=createdAt&&!Number.isNaN(createdAt.getTime())?createdAt.getUTCFullYear():null;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-purple-900 font-bold">
        Loading profile data...
      </div>
    );
  }

  if (loadError) return <section role="alert" className="mx-auto max-w-md p-8 text-purple-900">{loadError} <Link href="/customerportal" className="underline">Customer dashboard</Link></section>;

  return (
    <div className="flex flex-col min-h-screen">
      <div className="flex-grow max-w-6xl w-full mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* LEFT COLUMN — Avatar & Tabs */}
          <aside className="bg-white/85 backdrop-blur rounded-2xl shadow-xl overflow-hidden p-6 lg:col-span-1 text-center border border-white/40">
            <div className="relative w-32 h-32 mx-auto mb-4 group">
              <div className="w-full h-full rounded-full border-4 border-purple-500 shadow-lg overflow-hidden bg-white">
                <div className="w-full h-full flex items-center justify-center text-4xl font-bold text-purple-700 bg-purple-100" aria-label="Profile initials">{initial}</div>
              </div>
            </div>

            <h3 className="text-xl font-bold text-purple-950 mb-0.5">
              {formValues.name || 'Criticpick User'}
            </h3>
            <p className="text-xs text-gray-500 mb-6">{memberYear ? `Member since ${memberYear}` : "Customer account"}</p>

            <div className="text-left border-t border-purple-100 pt-4 space-y-1">
              {PROFILE_TABS.map((tab) => {
                const active=tab.key==='overview';
                const href={overview:'/profile',dashboard:'/customerportal',orders:'/customerportal/orders',wishlist:'/customerportal/wishlist',addresses:'/customerportal/profile'}[tab.key];
                return <Link key={tab.key} href={href} aria-current={active?'page':undefined} className={`w-full px-4 py-2.5 text-sm rounded-lg flex items-center gap-3 transition-all border-l-4 ${active?'bg-gradient-to-r from-purple-600/10 to-pink-500/5 border-purple-600 text-purple-950 font-bold':'border-transparent text-gray-600 hover:bg-purple-50'}`}><i className={`fas ${tab.icon} w-5 text-center`} aria-hidden="true" />{tab.label}</Link>;
              })}
            </div>
          </aside>

          {/* RIGHT COLUMN — Profile Form */}
          <section className="bg-white/85 backdrop-blur rounded-2xl shadow-xl overflow-hidden lg:col-span-3 border border-white/40">
            <div className="h-2 bg-gradient-to-r from-purple-600 via-pink-500 to-amber-400" />
            <div className="p-6 md:p-8">
              <div className="flex items-center justify-between border-b border-purple-100 pb-4 mb-6 flex-wrap gap-3">
                <div>
                  <h2 className="text-2xl font-black text-purple-950">Profile Settings</h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Manage your account details. Shipping addresses are managed in the customer dashboard.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full">
                  <span className="w-1.5 h-1.5 bg-green-500 rounded-full" /> Email verified
                </span>
              </div>

              <form className="space-y-6" onSubmit={handleSubmit}><fieldset disabled={isSaving} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Full Name */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-name"
                      className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                        <i className="fas fa-user text-xs" />
                      </span>
                      <input
                        id="profile-name"
                        type="text"
                        value={formValues.name}
                        onChange={(e) => handleFieldChange('name', e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl border border-purple-200 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800"
                      />
                    </div>
                  </div>

                  {/* Email (Read-Only) */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-email"
                      className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-gray-400">
                        <i className="fas fa-envelope text-xs" />
                      </span>
                      <input
                        id="profile-email"
                        type="email"
                        value={formValues.email}
                        readOnly
                        className="w-full pl-9 pr-4 py-3 rounded-xl border border-gray-200 bg-gray-100/80 cursor-not-allowed outline-none text-sm text-gray-500 font-medium"
                      />
                    </div>
                  </div>

                  {/* Phone */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-phone"
                      className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                    >
                      Phone Number
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                        <i className="fas fa-phone text-xs" />
                      </span>
                      <input
                        id="profile-phone"
                        type="text"
                        value={formValues.phone}
                        onChange={(e) => handleFieldChange('phone', e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl border border-purple-200 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800"
                      />
                    </div>
                  </div>

                  {/* Region */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-region"
                      className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                    >
                      Default Region
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                        <i className="fas fa-globe text-xs" />
                      </span>
                      <select
                        id="profile-region"
                        value={formValues.region}
                        onChange={(e) => handleFieldChange('region', e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl border border-purple-200 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 appearance-none"
                      >
                        <option value="" disabled>Select region</option>
                         {formValues.region && !REGIONS.some(r=>r.value===formValues.region) && <option value={formValues.region} disabled>Existing region: {formValues.region}</option>}
                         {REGIONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <span className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-purple-400 pointer-events-none">
                        <i className="fas fa-chevron-down text-xs" />
                      </span>
                    </div>
                  </div>

                  {/* Address */}
                  <div className="space-y-1.5 md:col-span-2">
                    <label
                      htmlFor="profile-address"
                      className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                    >
                      Profile Address (not a checkout address)
                    </label>
                    <div className="relative">
                      <span className="absolute top-3.5 left-0 flex items-start pl-3.5 text-purple-400">
                        <i className="fas fa-map-marker-alt text-xs" />
                      </span>
                      <textarea
                        id="profile-address"
                        rows={3}
                        value={formValues.address}
                        onChange={(e) => handleFieldChange('address', e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl border border-purple-200 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 resize-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-purple-100 flex flex-wrap items-center gap-4 justify-end">
                  {saveStatus.message && (
                    <span
                      className={`text-xs font-bold mr-auto flex items-center gap-1.5 ${
                        saveStatus.isError ? 'text-red-600' : 'text-green-600'
                      }`}
                    >
                      <i
                        className={`fas ${
                          saveStatus.isError ? 'fa-triangle-exclamation' : 'fa-circle-check'
                        }`}
                      />
                      {saveStatus.message}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={!hasUnsavedChanges || isSaving}
                    className="px-6 py-2.5 rounded-xl border border-purple-300 font-bold text-purple-700 hover:bg-purple-50 transition text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!hasUnsavedChanges || isSaving}
                    className="px-8 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-white font-bold shadow-lg shadow-purple-600/20 hover:opacity-90 active:scale-95 transition-all text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {isSaving && <i className="fas fa-circle-notch fa-spin" />}
                    {isSaving ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </fieldset></form>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

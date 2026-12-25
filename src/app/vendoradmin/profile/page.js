'use client';
import CritipickImage from 'next/image';
import { useState, useEffect, useRef } from 'react';
import { User, Mail, Phone, ShieldCheck, KeyRound, Save, Camera, Loader2, Building2, Globe } from 'lucide-react';
import { changeVendorPassword, readVendorAvatar, requestVendorEmailChange } from '@/actions/vendorAccountSettings';
import { useVendorSection } from '@/context/useVendorSection';
import { useVendor } from '@/context/VendorContext';

export default function VendorProfilePage() {
  const { vendorData, loading, error: vendorError } = useVendor();

  return <VendorProfileContent
    key={vendorData?.id ?? 'unavailable'}
    vendorData={vendorData}
    loading={loading}
    vendorError={vendorError}
  />;
}

function VendorProfileContent({ vendorData, loading, vendorError }) {
  const contacts = useVendorSection('profile',vendorData?.id);
  const photoInput = useRef(null);
  const [avatar,setAvatar] = useState(null);
  const [uploading,setUploading] = useState(false);
  useEffect(() => {
    let active=true;
    if (vendorData?.id) readVendorAvatar().then(result=>{if(active) setAvatar(result);})
      .catch(()=>{if(active) setAvatar({error:'Profile photo storage is unavailable.'});});
    return ()=>{active=false;};
  },[vendorData?.id]);
  async function uploadPhoto(event) {
    const file=event.target.files?.[0];
    event.target.value='';
    if (!file || uploading) return;
    setUploading(true);
    try {
      if (file.size>3*1024*1024) throw Error('Profile photos must be 3 MiB or smaller.');
      const response=await fetch('/api/vendor/avatar',{method:'POST',body:file,headers:{'Content-Type':file.type}});
      const result=await response.json();
      if(!response.ok || !result.path) throw Error(result.error || 'Upload not confirmed.');
      setAvatar({success:true,path:result.path});
      notify('Profile photo saved.');
    } catch(error) {notify(error.message || 'Upload not confirmed.','error');}
    finally {setUploading(false);}
  }
  const [changing,setChanging] = useState(false);
  async function changePassword(event) {
    event.preventDefault();
    if (changing) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setChanging(true);
    try {
      const result = await changeVendorPassword(fields.get('current'),fields.get('password'),fields.get('confirmation'));
      if (!result.success) throw Error(result.error);
      notify('Password updated.');
    } catch (error) { notify(error.message || 'Password change was not confirmed.', 'error'); }
    finally { form.reset(); setChanging(false); }
  }
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const busy = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [profile, setProfile] = useState({ fullName: '', email: '', phone: '', storeName: '', country: '', city: '', avatarUrl: '', joinedDate: null, role: 'Vendor', nationalId: '' });
  useEffect(() => () => clearTimeout(timer.current), []);
  const [profileSource, setProfileSource] = useState(null);

  if (
    vendorData &&
    (profileSource?.vendor !== vendorData ||
     profileSource?.record !== contacts.record)
  ) {
    setProfileSource({
      vendor: vendorData,
      record: contacts.record
    });

    setProfile(prev => ({
      ...prev,
      fullName: contacts.record?.fields?.contactName ?? vendorData.contactName ?? '',
      email: vendorData.loginEmail ?? '',
      phone: contacts.record?.fields?.phone ?? vendorData.phone ?? '',
      storeName: vendorData.storeName ?? '',
      country: contacts.record?.fields?.country ?? vendorData.country ?? '',
      city: contacts.record?.fields?.city ?? vendorData.city ?? '',
      avatarUrl: vendorData.avatarUrl ?? '',
      joinedDate: vendorData.joinedDate ?? null
    }));
  }
  const notify = (message, type = 'success') => {
    clearTimeout(timer.current);
    setToast({ message, type });
    timer.current = setTimeout(() => setToast(null), 3500);
  };
  const initials = (profile.fullName.trim() || 'V').split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
  const date = new Date(profile.joinedDate || NaN);
  const joinedDateLabel = Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const handleProfileSubmit = async e => {
    e.preventDefault();
    if (busy.current || !vendorData) return;
    if (profile.email !== (vendorData.loginEmail ?? '')) {
      notify('Request the email change separately before saving contact details.', 'error');
      return;
    }
    busy.current = true;
    setIsSaving(true);
    try {
      const result = await contacts.save({ contactName: profile.fullName, phone: profile.phone, country: profile.country, city: profile.city });
      if (!result?.success) notify(result?.error || 'Profile was not saved.', 'error');
      else notify('Profile updated successfully!');
    } catch { notify('Profile was not saved.', 'error'); }
    finally { busy.current = false; setIsSaving(false); }
  };
  if (loading) return <div className="min-h-[400px] flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>;
  if (!vendorData) return <p role="alert" className="p-4 text-sm text-red-700">{vendorError?.message || 'Could not load vendor profile.'}</p>;

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12 relative">
      {/* Toast Portal */}
      {toast && (
        <div className="fixed top-20 right-6 z-[99999] flex flex-col gap-3 pointer-events-none">
          <div className="bg-white shadow-2xl rounded-xl px-4 py-3 flex items-center gap-3 border border-slate-200 min-w-[260px] pointer-events-auto animate-fade-in">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${toast.type === 'success' ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="text-sm font-semibold text-slate-800">{toast.message}</span>
          </div>
        </div>
      )}

      {avatar?.error && (
  <p role="alert" className="text-xs text-red-700">
    {avatar.error}
  </p>
)}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Vendor Profile</h1>
        <p className="text-sm text-gray-500">Manage your personal details, KYC status, and security settings.</p>
      </div>

      {/* Top Banner Card */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="relative">
            <div className="w-20 h-20 rounded-full bg-blue-100 border-2 border-blue-600 flex items-center justify-center text-blue-700 text-2xl font-bold overflow-hidden">
              {avatar?.path ? (
                <CritipickImage width={80} height={80} unoptimized loading="eager" src={'/api/vendor/avatar?v='+encodeURIComponent(avatar.path)} alt={profile.fullName} className="w-full h-full object-cover" />
              ) : (
                initials
              )}
            </div>
            <input hidden ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} />
            <button
              type="button"
              aria-label="Change profile photo" disabled={uploading || !avatar?.success} onClick={()=>photoInput.current?.click()}
              className="absolute bottom-0 right-0 p-1.5 bg-blue-600 text-white rounded-full hover:bg-blue-700 shadow-md transition-colors disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-gray-900">{profile.fullName || 'Vendor'}</h2>
              <span className="bg-slate-100 text-slate-600 text-xs font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> {vendorData.verificationStatus === 'verified' ? 'Verified' : 'Not verified here'}
              </span>
            </div>
            <p className="text-sm text-gray-500">{profile.role}</p>
            <p className="text-xs text-gray-400 mt-1">{vendorData.loginEmail}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto border-t md:border-t-0 pt-4 md:pt-0 border-gray-100">
          <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 text-center flex-1 md:flex-initial min-w-[120px]">
            <span className="text-xs text-gray-400 block">Account Level</span>
            <span className="text-sm font-semibold text-gray-800">Unavailable</span>
          </div>
          <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 text-center flex-1 md:flex-initial min-w-[120px]">
            <span className="text-xs text-gray-400 block">KYC Verification</span>
            <span className="text-sm font-semibold text-slate-600">{vendorData.verificationStatus === 'verified' ? 'Verified' : 'Unavailable'}</span>
          </div>
          <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 text-center flex-1 md:flex-initial min-w-[120px]">
            <span className="text-xs text-gray-400 block">Member Since</span>
            <span className="text-sm font-semibold text-gray-800">{joinedDateLabel}</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Info + Security */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left 2 Columns: Personal Details Form */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <User className="w-5 h-5 text-blue-600" /> Personal Information
            </h3>

            {contacts.record?.error && (
  <p role="alert" className="text-sm text-red-700">
    {contacts.record.error}
  </p>
)}
            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="text" 
                      value={profile.fullName}
                      disabled={isSaving || !contacts.record?.success}
                      onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="email" 
                      value={profile.email}
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-500 cursor-not-allowed"
                      disabled={isSaving}
                      onChange={event=>setProfile({...profile,email:event.target.value})}
                    />
                    {profile.email !== (vendorData.loginEmail ?? '') && <button type="button" disabled={isSaving} onClick={async()=>{
                      if (busy.current) return;
                      busy.current=true; setIsSaving(true);
                      try {
                        const result=await requestVendorEmailChange(profile.email.trim());
                        notify(result.pending ? 'Check both addresses to confirm the email change.' : result.error,result.pending ? 'success' : 'error');
                      } catch {notify('Email change request could not be confirmed.','error');}
                      finally {busy.current=false; setIsSaving(false);}
                    }}>Request email change</button>}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Phone Number</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="text" 
                      value={profile.phone}
                      disabled={isSaving || !contacts.record?.success}
                      onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">National Identity No. (CNIC/Passport)</label>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="text" 
                      value={profile.nationalId}
                      placeholder="Unavailable"
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-500 cursor-not-allowed"
                      disabled
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Country</label>
                  <div className="relative">
                    <Globe className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="text" 
                      value={profile.country}
                      disabled={isSaving || !contacts.record?.success}
                      onChange={(e) => setProfile({ ...profile, country: e.target.value })}
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">City</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 absolute left-3 top-3 text-gray-400" />
                    <input 
                      type="text" 
                      value={profile.city}
                      disabled={isSaving || !contacts.record?.success}
                      onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                      className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving || !contacts.record?.success}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-5 py-2.5 rounded-xl text-sm flex items-center gap-2 transition-all shadow-md hover:shadow-lg disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>

          {/* Identity Document Upload (KYC) */}
          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-600" /> Identity Document
            </h3>
            <p className="text-xs text-gray-500 mb-4">
              Identity document upload is unavailable until private verification storage is configured.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                 disabled
                className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-5 py-2.5 rounded-xl text-sm flex items-center gap-2 transition-all shadow-md hover:shadow-lg disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                Upload Document
              </button>
            </div>
          </div>
        </div>

        {/* Right 1 Column: Change Password */}
        <div className="space-y-6">
          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-blue-600" /> Change Password
            </h3>

            <form onSubmit={changePassword} className="space-y-4">
              <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">Confirm your current password to change it.</p>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Current Password</label>
                <input 
                  type="password" name="current" autoComplete="current-password" disabled={changing}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">New Password</label>
                <input 
                  type="password" name="password" autoComplete="new-password" disabled={changing}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Confirm New Password</label>
                <input 
                  type="password" name="confirmation" autoComplete="new-password" disabled={changing}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={changing}
                className="w-full bg-gray-900 hover:bg-black text-white font-medium py-2.5 rounded-xl text-sm transition-all shadow-md disabled:opacity-50 mt-2"
              >
                Update Password
              </button>
            </form>
          </div>
        </div>

      </div>
    </div>
  );
}
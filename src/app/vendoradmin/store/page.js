'use client';
import CritipickImage from 'next/image';

import { useState, useEffect, useRef } from 'react';
import { 
  Store, 
  Palette, 
  Globe, 
  Headphones, 
  Save, 
  Upload, 
  Image as ImageIcon, 
  Loader2,
  Clock,
  Phone,
  Mail,
  MapPin
} from 'lucide-react';
import { getExtendedStoreSettings, saveExtendedStoreSettings } from '@/actions/vendorStorePreferences';
import { useVendor } from '@/context/VendorContext';

import TaxDrafts from './TaxDrafts';
import RegisteredWarehouses from './RegisteredWarehouses';
import VendorMarketControls from './VendorMarketControls';

export default function StoreSettingsPage() {
  const { vendorData, loading: isLoadingVendor, error: vendorError } = useVendor();

  return (
    <StoreSettingsContent
      key={vendorData?.id ?? 'unavailable'}
      vendorData={vendorData}
      isLoadingVendor={isLoadingVendor}
      vendorError={vendorError}
    />
  );
}

function StoreSettingsContent({ vendorData, isLoadingVendor, vendorError }) {

  const [toast, setToast] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [revision, setRevision] = useState(null);
  const [storeError, setStoreError] = useState(null);
  const [storeLoading, setStoreLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [isUploading, setIsUploading] = useState({});
  const [assetError, setAssetError] = useState(null);
  const [assetsReady, setAssetsReady] = useState(false);
  const [assetReload, setAssetReload] = useState(0);
  const uploading = useRef(new Set());
  const assetSession = useRef(null);
  const saving = useRef(false);
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const logoInputRef = useRef(null);
  const bannerInputRef = useRef(null);
  const faviconInputRef = useRef(null);

  const notify = (message, type = 'success') => {
    setToast({ message, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const [settings, setSettings] = useState({
    // Store Branding
    storeName: '',
    slug: vendorData?.slug || '', biography:'', publishSupport:false,
    tagline: '',
    description: '',
    logoUrl: '',
    coverBannerUrl: '',
    faviconUrl: '',

    // Store Appearance
    primaryColor: '#2563eb',
    accentColor: '#f97316',
    storeTheme: 'Light',
    cardStyle: 'Standard',

    // Multi-Country & Localization
    defaultLanguage: 'English',
    timezone: 'Asia/Karachi',
    taxNumber: '',

    // Business Support Info
    supportEmail: '',
    supportPhone: '',
    whatsappNumber: '',
    businessHours: '',
    physicalAddress: '',
  });

  const [storeSource, setStoreSource] = useState({
    slug: vendorData?.slug,
    reload
  });

  if (
    storeSource.slug !== vendorData?.slug ||
    storeSource.reload !== reload
  ) {
    setStoreSource({
      slug: vendorData?.slug,
      reload
    });
    setStoreLoading(true);
    setRevision(null);
    setStoreError(null);
    setSettings(prev => ({
      ...prev,
      slug: vendorData?.slug || ''
    }));
  }

  function applyStore(record) {
    setRevision(record.revision);
    setSettings(prev => ({...prev, slug:record.slug,biography:record.biography,publishSupport:record.publishSupport,storeName:record.display_name, tagline:record.tagline, description:record.description, supportEmail:record.support_email, supportPhone:record.support_phone,...record.preferences}));
  }
  useEffect(() => {
    if (!vendorData?.id) return;
    let active = true;
    getExtendedStoreSettings().then(result => {
      if (!active) return;
      if (!result.success) setStoreError(result.error);
      else applyStore(result.settings);
    }).catch(() => { if(active) setStoreError('Could not load store settings.'); }).finally(() => { if(active) setStoreLoading(false); });
    return () => { active = false; };
  }, [vendorData?.id, vendorData?.slug, reload]);

  useEffect(() => {
    if (!vendorData?.id) return;
    const scope = {};
    assetSession.current = scope;
    uploading.current = new Set();
    fetch('/api/vendor/store-assets', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw Error('Load failed');
        const result = await response.json();
        if (!result.assets || typeof result.assets !== 'object' || Array.isArray(result.assets)) throw Error('Invalid assets');
        if (assetSession.current !== scope) return;
        setSettings(prev => ({ ...prev, logoUrl: result.assets.logo || '', coverBannerUrl: result.assets.banner || '', faviconUrl: result.assets.favicon || '' }));
        setAssetsReady(true);
      })
      .catch(() => { if (assetSession.current === scope) setAssetError('Store images could not be loaded.'); });
    return () => { if (assetSession.current === scope) assetSession.current = null; };
  }, [vendorData?.id, assetReload]);

  function retryAssets() {
    assetSession.current = null;
    setIsUploading({});
    setAssetsReady(false);
    setAssetError(null);
    setSettings(prev => ({
      ...prev,
      logoUrl: '',
      coverBannerUrl: '',
      faviconUrl: ''
    }));
    setAssetReload(n => n + 1);
  }

  const handleChange = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleImageUpload = async (e, kind) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !assetsReady || uploading.current.has(kind)) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 3145728) {
      notify('Select a JPEG, PNG or WebP image up to 3 MB.', 'error');
      return;
    }
    const scope = assetSession.current;
    const busy = uploading.current;
    busy.add(kind);
    setIsUploading(prev => ({ ...prev, [kind]: true }));
    try {
      const response = await fetch(`/api/vendor/store-assets?kind=${kind}`, {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file
      });
      const result = await response.json();
      if (assetSession.current !== scope) return;
      if (!response.ok || result.kind !== kind || typeof result.url !== 'string' || !result.url.startsWith(`/api/vendor/store-assets?kind=${kind}&v=`)) {
        notify(result.error || 'Image replacement was not confirmed.', 'error');
        return;
      }
      const field = { logo: 'logoUrl', banner: 'coverBannerUrl', favicon: 'faviconUrl' }[kind];
      setSettings(prev => ({ ...prev, [field]: result.url }));
      notify('Store image saved.');
    } catch {
      if (assetSession.current === scope) notify('Image replacement was not confirmed. Refresh before retrying.', 'error');
    } finally {
      busy.delete(kind);
      if (assetSession.current === scope) setIsUploading(prev => ({ ...prev, [kind]: false }));
    }
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving.current || !vendorData || revision === null || storeLoading) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const {primaryColor,accentColor,storeTheme,cardStyle,defaultLanguage,timezone,whatsappNumber,businessHours,physicalAddress}=settings;
      const result = await saveExtendedStoreSettings({revision, slug:settings.slug,biography:settings.biography,publishSupport:settings.publishSupport, display_name:settings.storeName, tagline:settings.tagline, description:settings.description, support_email:settings.supportEmail, support_phone:settings.supportPhone, preferences:{primaryColor,accentColor,storeTheme,cardStyle,defaultLanguage,timezone,whatsappNumber,businessHours,physicalAddress}});
      if (!result?.success) { if(result?.error?.includes("Reload"))setStoreError(result.error); notify(result?.error || 'Save not confirmed.', 'error'); }
      else { applyStore(result.settings); notify('Store settings saved.'); }
    } catch { setRevision(null); setStoreError('Save not confirmed. Reload before retrying.'); notify('Save not confirmed.', 'error'); }
    finally { saving.current = false; setIsSaving(false); }
  };

  if (isLoadingVendor || (vendorData && storeLoading)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-2" />
        <p className="text-sm text-slate-500 font-medium">Loading store settings...</p>
      </div>
    );
  }

  if (!vendorData) return <p role="alert" className="p-4 text-sm text-red-700">{vendorError?.message || "Could not load vendor settings."}</p>;

  if (storeError || revision === null) return <div className="p-4 space-y-3"><p role="alert" className="text-sm text-red-700">{storeError || 'Store settings unavailable.'}</p><button type="button" className="border rounded-lg px-3 py-2" onClick={()=>setReload(n=>n+1)}>Reload store settings</button></div>;

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-16 relative">
      {/* Toast Alert */}
      {toast && (
        <div className="fixed top-20 right-6 z-[99999] flex flex-col gap-3 pointer-events-none">
          <div className="bg-slate-900 text-white shadow-2xl rounded-xl px-4 py-3 flex items-center gap-3 border border-slate-700 text-sm font-medium animate-fade-in">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${toast.type === 'success' ? 'bg-emerald-400' : 'bg-red-400'}`} />
            {toast.message}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Store Settings & Branding</h1>
          <p className="text-sm text-slate-500">Manage your store identity, business address, and multi-currency options.</p>
        </div>
        <button
          type="submit" form="store-settings"
          disabled={isSaving}
          className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-6 py-2.5 rounded-xl text-sm flex items-center gap-2 shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Store Settings
        </button>
      </div>

      <form id="store-settings" onSubmit={handleSubmit} className="space-y-8">
        
        {/* 1. Store Branding */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-slate-900 font-bold border-b border-slate-100 pb-4">
            <Store className="w-5 h-5 text-blue-600" />
            <h2>Store Branding</h2>
          </div>
          {assetError && <p role="alert" className="text-xs text-red-700">{assetError} <button type="button" className="underline" onClick={retryAssets}>Retry</button></p>}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Store Cover Banner */}
            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-bold text-slate-700">Store Cover Banner</label>
              <div 
                onClick={() => assetsReady && !isUploading.banner && bannerInputRef.current?.click()}
                role="button" tabIndex={assetsReady && !isUploading.banner ? 0 : -1} aria-disabled={!assetsReady || !!isUploading.banner}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (assetsReady && !isUploading.banner) bannerInputRef.current?.click(); } } }
                className="h-36 border-2 border-dashed border-slate-200 hover:border-blue-500 rounded-xl flex flex-col items-center justify-center bg-slate-50 hover:bg-blue-50/30 transition-all cursor-pointer relative overflow-hidden group"
              >
                {settings.coverBannerUrl ? (
                  <CritipickImage width={1200} height={300} unoptimized loading="eager" src={settings.coverBannerUrl} alt="Cover Banner" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-4">
                    <ImageIcon className="w-7 h-7 text-slate-400 mx-auto mb-1.5" />
                    <span className="text-xs text-slate-600 font-medium block">Click to upload banner image</span>
                    <span className="text-[11px] text-slate-400">Recommended size: 1200×300px (PNG, JPG)</span>
                  </div>
                )}
                {isUploading.banner && (
                  <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex items-center justify-center">
                    <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                  </div>
                )}
              </div>
              <input ref={bannerInputRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={!assetsReady || !!isUploading.banner} className="hidden" onChange={(e) => handleImageUpload(e, 'banner')} />
            </div>

            {/* Store Logo */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">Store Logo</label>
              <div 
                onClick={() => assetsReady && !isUploading.logo && logoInputRef.current?.click()}
                role="button" tabIndex={assetsReady && !isUploading.logo ? 0 : -1} aria-disabled={!assetsReady || !!isUploading.logo}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (assetsReady && !isUploading.logo) logoInputRef.current?.click(); } } }
                className="h-36 border-2 border-dashed border-slate-200 hover:border-blue-500 rounded-xl flex flex-col items-center justify-center bg-slate-50 hover:bg-blue-50/30 transition-all cursor-pointer relative overflow-hidden p-4 text-center"
              >
                {settings.logoUrl ? (
                  <CritipickImage width={80} height={80} unoptimized loading="eager" src={settings.logoUrl} alt="Logo" className="w-20 h-20 object-contain rounded-xl" />
                ) : (
                  <div>
                    <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-sm mx-auto mb-2">
                      CP
                    </div>
                    <span className="text-xs text-slate-700 font-semibold block">Upload Logo</span>
                    <span className="text-[10px] text-slate-400">500×500px</span>
                  </div>
                )}
                {isUploading.logo && (
                  <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex items-center justify-center">
                    <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                  </div>
                )}
              </div>
              <input ref={logoInputRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={!assetsReady || !!isUploading.logo} className="hidden" onChange={(e) => handleImageUpload(e, 'logo')} />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Store Name</label>
              <input
                type="text"
                value={settings.storeName}
                 disabled={isSaving}
                onChange={(e) => handleChange('storeName', e.target.value)}
                placeholder="Criticpick Official Store"
                className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Store Custom URL Slug</label>
              <div className="flex rounded-xl border border-slate-200 overflow-hidden text-sm focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-600">
                <span className="bg-slate-50 text-slate-400 px-3 py-2 text-xs border-r border-slate-200 flex items-center">Store slug</span>
                <input
                  type="text"
                  value={settings.slug}
                  required maxLength={100} disabled={isSaving}
                  onChange={(e) => handleChange('slug', e.target.value)}
                  placeholder="criticpick-official"
                  className="w-full px-3 py-2 outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Tagline</label>
            <input
              type="text"
              value={settings.tagline}
                  disabled={isSaving}
              onChange={(e) => handleChange('tagline', e.target.value)}
              placeholder="Premium Beauty & Personal Care Products"
              className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 outline-none"
            />
          </div>

          <label className="block text-xs font-bold text-slate-700">Public biography
            <input className="block w-full border rounded-xl p-3 mt-1" maxLength={500} disabled={isSaving} value={settings.biography} onChange={e=>handleChange('biography',e.target.value)}/>
          </label>
          <label className="block text-sm"><input type="checkbox" disabled={isSaving} checked={settings.publishSupport} onChange={e=>handleChange('publishSupport',e.target.checked)}/> Publish support email, phone, WhatsApp, hours and physical address on the store page</label>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Store Biography / Description</label>
            <textarea
              rows={3}
              value={settings.description}
                  disabled={isSaving}
              onChange={(e) => handleChange('description', e.target.value)}
              placeholder="Tell your customers about your brand story, mission, and products..."
              className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 outline-none"
            />
          </div>

          {/* Favicon Upload */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
            <div>
              <span className="block text-xs font-bold text-slate-700">Store Favicon</span>
              <span className="text-[11px] text-slate-400">Small icon for browser tabs (PNG, JPEG or WebP, 32x32px)</span>
            </div>
            <div className="flex items-center gap-3">
              {settings.faviconUrl && (
                <CritipickImage width={24} height={24} unoptimized loading="eager" src={settings.faviconUrl} alt="Favicon" className="w-6 h-6 rounded border border-slate-200 object-cover" />
              )}
              <button
                type="button"
                onClick={() => assetsReady && !isUploading.favicon && faviconInputRef.current?.click()}
                disabled={!assetsReady || !!isUploading.favicon}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5"
              >
                {isUploading.favicon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Upload Favicon
              </button>
              <input ref={faviconInputRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={!assetsReady || !!isUploading.favicon} className="hidden" onChange={(e) => handleImageUpload(e, 'favicon')} />
            </div>
          </div>
        </div>

        {/* 2. Store Appearance */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-slate-900 font-bold border-b border-slate-100 pb-4">
            <Palette className="w-5 h-5 text-purple-600" />
            <h2>Store Appearance</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Primary Brand Color</label>
              <div className="flex items-center gap-2 border border-slate-200 rounded-xl p-1.5">
                <input
                  type="color"
                  value={settings.primaryColor}
                  disabled={isSaving}
                  onChange={(e) => handleChange('primaryColor', e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer border-0"
                />
                <input
                  type="text"
                  value={settings.primaryColor}
                  disabled={isSaving}
                  onChange={(e) => handleChange('primaryColor', e.target.value)}
                  className="w-full text-xs font-mono text-slate-700 outline-none uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Accent Color</label>
              <div className="flex items-center gap-2 border border-slate-200 rounded-xl p-1.5">
                <input
                  type="color"
                  value={settings.accentColor}
                  disabled={isSaving}
                  onChange={(e) => handleChange('accentColor', e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer border-0"
                />
                <input
                  type="text"
                  value={settings.accentColor}
                  disabled={isSaving}
                  onChange={(e) => handleChange('accentColor', e.target.value)}
                  className="w-full text-xs font-mono text-slate-700 outline-none uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Store Theme</label>
              <select
                value={settings.storeTheme}
                  disabled={isSaving}
                onChange={(e) => handleChange('storeTheme', e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="Light">Light</option>
                <option value="Dark">Dark</option>
                <option value="System">System Default</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Product Card Style</label>
              <select
                value={settings.cardStyle}
                  disabled={isSaving}
                onChange={(e) => handleChange('cardStyle', e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="Standard">Standard</option>
                <option value="Compact">Compact</option>
                <option value="Minimal">Minimal</option>
                <option value="Bordered">Bordered</option>
              </select>
            </div>
          </div>
        </div>

        {/* 3. Multi-Country & Localization */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-slate-900 font-bold border-b border-slate-100 pb-4">
            <Globe className="w-5 h-5 text-emerald-600" />
            <h2>Multi-Country & Localization</h2>
          </div>

          <VendorMarketControls key={vendorData.id} disabled={isSaving}>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Default Language</label>
              <select
                value={settings.defaultLanguage}
                  disabled={isSaving}
                onChange={(e) => handleChange('defaultLanguage', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="English">English</option>
                <option value="Urdu">Urdu</option>
                <option value="Arabic">Arabic</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Timezone</label>
              <select
                value={settings.timezone}
                  disabled={isSaving}
                onChange={(e) => handleChange('timezone', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="Asia/Karachi">Asia/Karachi</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
                <option value="Asia/Dubai">Asia/Dubai</option>
              </select>
            </div>

            <RegisteredWarehouses settings key={vendorData?.id} owner={vendorData?.id} />

            <TaxDrafts key={vendorData.id} owner={vendorData.id} />
          </VendorMarketControls>
        </div>

        {/* 4. Business Support Info */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-slate-900 font-bold border-b border-slate-100 pb-4">
            <Headphones className="w-5 h-5 text-amber-600" />
            <h2>Business Support Info</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Public Support Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="email"
                  value={settings.supportEmail}
                  disabled={isSaving}
                  onChange={(e) => handleChange('supportEmail', e.target.value)}
                  placeholder="support@yourbrand.com"
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Customer Support Phone</label>
              <div className="relative">
                <Phone className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={settings.supportPhone}
                  disabled={isSaving}
                  onChange={(e) => handleChange('supportPhone', e.target.value)}
                  placeholder="+923001234567"
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">WhatsApp Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 absolute left-3 top-3 text-emerald-500" />
                <input
                  type="text"
                  value={settings.whatsappNumber}
                  disabled={isSaving}
                  onChange={(e) => handleChange('whatsappNumber', e.target.value)}
                  placeholder="+923001234567"
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Business Hours</label>
              <div className="relative">
                <Clock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={settings.businessHours}
                  disabled={isSaving}
                  onChange={(e) => handleChange('businessHours', e.target.value)}
                  placeholder="Mon - Sat: 9:00 AM - 6:00 PM"
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Physical Business Address</label>
            <div className="relative">
              <MapPin className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <textarea
                rows={2}
                value={settings.physicalAddress}
                  disabled={isSaving}
                onChange={(e) => handleChange('physicalAddress', e.target.value)}
                placeholder="Enter your business contact address"
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm outline-none"
              />
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div className="flex justify-end pt-4">
          <button
            type="submit"
            disabled={isSaving}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-8 py-3 rounded-xl text-sm flex items-center gap-2 shadow-xl shadow-blue-600/20 transition-all disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Store Settings
          </button>
        </div>

      </form>
    </div>
  );
}
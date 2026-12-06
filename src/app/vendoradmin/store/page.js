'use client';

import { useState, useEffect, useRef } from 'react';
import { 
  Store, 
  Palette, 
  Globe, 
  Headphones, 
  Save, 
  Upload, 
  Image as ImageIcon, 
  Check, 
  Loader2,
  Clock,
  Phone,
  Mail,
  MapPin
} from 'lucide-react';
import { getStoreSettings, saveStoreSettings } from '@/actions/vendorOperationsActions';
import { useVendor } from '@/context/VendorContext';

const MARKET_OPTIONS = [
  'Pakistan',
  'United Kingdom',
  'European Union',
  'United States',
  'UAE',
  'Saudi Arabia',
  'Australia',
  'Canada',
  'Russia',
];

export default function StoreSettingsPage() {
  const { vendorData, loading: isLoadingVendor, error: vendorError } = useVendor();

  const [toast, setToast] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [revision, setRevision] = useState(null);
  const [storeError, setStoreError] = useState(null);
  const [storeLoading, setStoreLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const isUploading = { logo: false, banner: false, favicon: false };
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
    slug: '',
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
    primaryMarket: 'Pakistan',
    primaryCurrency: 'USD ($)',
    defaultLanguage: 'English',
    timezone: 'Asia/Karachi',
    warehouseOrigin: 'Pakistan',
    taxNumber: '',
    availableMarkets: ['Pakistan', 'United Kingdom', 'European Union'],

    // Business Support Info
    supportEmail: '',
    supportPhone: '',
    whatsappNumber: '',
    businessHours: 'Mon - Sat: 9:00 AM - 6:00 PM',
    physicalAddress: '',
  });

  function applyStore(record) {
    setRevision(record.revision);
    setSettings(prev => ({...prev, storeName:record.display_name, tagline:record.tagline, description:record.description, supportEmail:record.support_email, supportPhone:record.support_phone}));
  }
  useEffect(() => {
    if (!vendorData?.id) return;
    let active = true;
    setStoreLoading(true); setRevision(null); setStoreError(null);
    setSettings(prev => ({...prev, slug:vendorData.slug || ''}));
    getStoreSettings().then(result => {
      if (!active) return;
      if (!result.success) setStoreError(result.error);
      else applyStore(result.settings);
    }).catch(() => { if(active) setStoreError('Could not load store settings.'); }).finally(() => { if(active) setStoreLoading(false); });
    return () => { active = false; };
  }, [vendorData?.id, vendorData?.slug, reload]);

  const handleChange = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleImageUpload = (e) => {
    e.target.value = '';
    notify('Image upload requires verified vendor asset storage.', 'error');
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving.current || !vendorData || revision === null || storeLoading) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const result = await saveStoreSettings({revision, display_name:settings.storeName, tagline:settings.tagline, description:settings.description, support_email:settings.supportEmail, support_phone:settings.supportPhone});
      if (!result?.success) { setRevision(null); setStoreError(result?.error || 'Save not confirmed. Reload before retrying.'); notify(result?.error || 'Save not confirmed.', 'error'); }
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

      <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">Display name, tagline, description and public support contacts are saved together. Other controls are previews only; branding assets, localization and verified business identity are not changed.</p>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Store Settings & Branding</h1>
          <p className="text-sm text-slate-500">Manage your store identity, business address, and multi-currency options.</p>
        </div>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSaving}
          className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-6 py-2.5 rounded-xl text-sm flex items-center gap-2 shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Store Name
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        
        {/* 1. Store Branding */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="flex items-center gap-2 text-slate-900 font-bold border-b border-slate-100 pb-4">
            <Store className="w-5 h-5 text-blue-600" />
            <h2>Store Branding</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Store Cover Banner */}
            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-bold text-slate-700">Store Cover Banner</label>
              <div 
                onClick={() => notify("Image upload is unavailable.", "error")}
                className="h-36 border-2 border-dashed border-slate-200 hover:border-blue-500 rounded-xl flex flex-col items-center justify-center bg-slate-50 hover:bg-blue-50/30 transition-all cursor-pointer relative overflow-hidden group"
              >
                {settings.coverBannerUrl ? (
                  <img src={settings.coverBannerUrl} alt="Cover Banner" className="w-full h-full object-cover" />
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
              <input ref={bannerInputRef} type="file" accept="image/*" disabled className="hidden" onChange={(e) => handleImageUpload(e, 'banner')} />
            </div>

            {/* Store Logo */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">Store Logo</label>
              <div 
                onClick={() => notify("Image upload is unavailable.", "error")}
                className="h-36 border-2 border-dashed border-slate-200 hover:border-blue-500 rounded-xl flex flex-col items-center justify-center bg-slate-50 hover:bg-blue-50/30 transition-all cursor-pointer relative overflow-hidden p-4 text-center"
              >
                {settings.logoUrl ? (
                  <img src={settings.logoUrl} alt="Logo" className="w-20 h-20 object-contain rounded-xl" />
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
              <input ref={logoInputRef} type="file" accept="image/*" disabled className="hidden" onChange={(e) => handleImageUpload(e, 'logo')} />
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
                <span className="bg-slate-50 text-slate-400 px-3 py-2 text-xs border-r border-slate-200 flex items-center">criticpick.com/store/</span>
                <input
                  type="text"
                  value={settings.slug}
                  disabled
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
              <span className="text-[11px] text-slate-400">Small icon for browser tabs (PNG or ICO, 32x32px)</span>
            </div>
            <div className="flex items-center gap-3">
              {settings.faviconUrl && (
                <img src={settings.faviconUrl} alt="Favicon" className="w-6 h-6 rounded border border-slate-200 object-cover" />
              )}
              <button
                type="button"
                onClick={() => notify("Image upload is unavailable.", "error")}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-colors flex items-center gap-1.5"
              >
                {isUploading.favicon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Upload Favicon
              </button>
              <input ref={faviconInputRef} type="file" accept="image/*" disabled className="hidden" onChange={(e) => handleImageUpload(e, 'favicon')} />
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
                  disabled
                  onChange={(e) => handleChange('primaryColor', e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer border-0"
                />
                <input
                  type="text"
                  value={settings.primaryColor}
                  disabled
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
                  disabled
                  onChange={(e) => handleChange('accentColor', e.target.value)}
                  className="w-8 h-8 rounded-lg cursor-pointer border-0"
                />
                <input
                  type="text"
                  value={settings.accentColor}
                  disabled
                  onChange={(e) => handleChange('accentColor', e.target.value)}
                  className="w-full text-xs font-mono text-slate-700 outline-none uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Store Theme</label>
              <select
                value={settings.storeTheme}
                  disabled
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
                  disabled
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

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Primary Market</label>
              <select
                value={settings.primaryMarket}
                  disabled
                onChange={(e) => handleChange('primaryMarket', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                {MARKET_OPTIONS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Primary Currency</label>
              <select
                value={settings.primaryCurrency}
                  disabled
                onChange={(e) => handleChange('primaryCurrency', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="USD ($)">USD ($)</option>
                <option value="PKR (Rs)">PKR (Rs)</option>
                <option value="GBP (£)">GBP (£)</option>
                <option value="EUR (€)">EUR (€)</option>
                <option value="AED (AED)">AED (AED)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Default Language</label>
              <select
                value={settings.defaultLanguage}
                  disabled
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
                  disabled
                onChange={(e) => handleChange('timezone', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium"
              >
                <option value="Asia/Karachi">Asia/Karachi (GMT+5)</option>
                <option value="Europe/London">Europe/London (GMT+0)</option>
                <option value="America/New_York">America/New_York (GMT-5)</option>
                <option value="Asia/Dubai">Asia/Dubai (GMT+4)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Warehouse / Origin</label>
              <input
                type="text"
                value={settings.warehouseOrigin}
                  disabled
                onChange={(e) => handleChange('warehouseOrigin', e.target.value)}
                placeholder="e.g. Lahore, Pakistan"
                className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tax / VAT Number</label>
              <input
                type="text"
                value={settings.taxNumber}
                  disabled
                onChange={(e) => handleChange('taxNumber', e.target.value)}
                placeholder="e.g. STRN-9021-X"
                className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm outline-none"
              />
            </div>
          </div>

          {/* Available Markets Checkboxes */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <span className="block text-xs font-bold text-slate-900">Available Markets</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {MARKET_OPTIONS.map((market) => {
                const checked = settings.availableMarkets.includes(market);
                return (
                  <label
                    key={market}
                    aria-disabled="true"
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all select-none ${
                      checked
                        ? 'bg-blue-50 border-blue-500 text-blue-700'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${checked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'}`}>
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                    {market}
                  </label>
                );
              })}
            </div>
          </div>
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
                  placeholder="+92 300 1234567"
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
                  disabled
                  onChange={(e) => handleChange('whatsappNumber', e.target.value)}
                  placeholder="+92 300 1234567"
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
                  disabled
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
                  disabled
                onChange={(e) => handleChange('physicalAddress', e.target.value)}
                placeholder="Suite 402, Business Center, Main Boulevard, Lahore, Pakistan"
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
            Save Store Name
          </button>
        </div>

      </form>
    </div>
  );
}
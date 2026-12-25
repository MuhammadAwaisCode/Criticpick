'use client';
import CritipickImage from 'next/image';

import React, { useState, useEffect } from 'react';
import { 
  PieChart, 
  Image as ImageIcon, 
  Tag, 
  Search, 
  Copy, 
  Check, 
  Code, 
  X,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { fetchMarketingAssets } from '@/actions/marketingActions';

function safeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value, window.location.origin);
    if (url.username || url.password) return '';
    if (url.protocol === 'https:' ||
        (url.protocol === 'http:' && url.origin === window.location.origin)) {
      return url.href;
    }
  } catch {
    return '';
  }
  return '';
}

function escapeAttribute(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  })[char]);
}

function getEmbedCode(banner) {
  const target = safeUrl(banner?.targetUrl);
  const image = safeUrl(banner?.imageUrl);
  if (!target || !image) return '';
  return `<a href="${escapeAttribute(target)}" target="_blank" rel="noopener noreferrer">\n  <img src="${escapeAttribute(image)}" alt="${escapeAttribute(banner.title)}" />\n</a>`;
}

function textValue(value, fallback = 'Unavailable') {
  return typeof value === 'string' && value.trim() ? value :
    typeof value === 'number' && Number.isFinite(value) ? String(value) : fallback;
}

function reportedClicks(value) {
  if (value === null || value === undefined ||
      (typeof value !== 'number' && typeof value !== 'string') ||
      String(value).trim() === '') return 'Unavailable';
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count.toLocaleString() : 'Unavailable';
}

export default function MarketingCampaignsPage() {
  const [activeTab, setActiveTab] = useState('campaigns');
  const [copiedId, setCopiedId] = useState(null);
  const [embedModal, setEmbedModal] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copyError, setCopyError] = useState('');

  // Dynamic Data States
  const [campaignStats, setCampaignStats] = useState([]);
  const [banners, setBanners] = useState([]);
  const [coupons, setCoupons] = useState([]);

  useEffect(() => {
    let active = true;

    async function loadAssetsData() {
      try {
        const response = await fetchMarketingAssets('CURRENT_USER_ID');
        const data = response?.data;
        if (!response?.success || !data ||
            ![data.campaigns, data.banners, data.coupons].every(list =>
              Array.isArray(list) && list.every(item => item && typeof item === 'object' && !Array.isArray(item))
            )) {
          throw new Error('Invalid marketing response');
        }
        if (active) {
          setCampaignStats(data.campaigns);
          setBanners(data.banners);
          setCoupons(data.coupons);
        }
      } catch {
        if (active) setError('Unable to load promotional assets. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAssetsData();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (copiedId === null) return;
    const timer = setTimeout(() => setCopiedId(null), 2000);
    return () => clearTimeout(timer);
  }, [copiedId]);

  const handleCopy = async (text, id) => {
    setCopyError('');
    setCopiedId(null);
    try {
      if (typeof text !== 'string' || !text.trim()) throw new Error('Missing text');
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
    } catch {
      setCopyError('Unable to copy. Please try again.');
    }
  };

  const filteredCampaigns = campaignStats.filter(c =>
    textValue(c.subId, '').toLowerCase().includes(searchTerm.toLowerCase())
  );
  const embedCode = getEmbedCode(embedModal);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      
      {/* HEADER */}
      <div>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">Marketing Assets & SubID Tracking</h1>
        <p className="text-xs text-slate-500 mt-1">
          Track campaign traffic sources, grab promotional banners, and share exclusive discount codes.
        </p>
      </div>

      {/* ERROR BANNER */}
      {(error || copyError) && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span role="alert">{error || copyError}</span>
        </div>
      )}

      {/* TABS */}
      <div className="flex border-b border-slate-200 gap-6 text-xs font-bold">
        <button
          onClick={() => setActiveTab('campaigns')}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'campaigns'
              ? 'border-purple-600 text-purple-600'
              : 'border-transparent text-slate-400 hover:text-slate-700'
          }`}
        >
          <PieChart className="w-4 h-4" /> SubID Performance
        </button>

        <button
          onClick={() => setActiveTab('banners')}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'banners'
              ? 'border-purple-600 text-purple-600'
              : 'border-transparent text-slate-400 hover:text-slate-700'
          }`}
        >
          <ImageIcon className="w-4 h-4" /> Banners & Media Kit
        </button>

        <button
          onClick={() => setActiveTab('coupons')}
          className={`pb-3 flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            activeTab === 'coupons'
              ? 'border-purple-600 text-purple-600'
              : 'border-transparent text-slate-400 hover:text-slate-700'
          }`}
        >
          <Tag className="w-4 h-4" /> Assigned Promo Codes
        </button>
      </div>

      {loading ? (
        <div className="min-h-[300px] bg-white/50 rounded-2xl border border-slate-200/60 flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
          <p className="text-xs text-slate-500 font-medium">Loading promotional assets and tracking data...</p>
        </div>
      ) : error ? null : (
        <>
          {/* TAB 1: SUB-ID CAMPAIGN ANALYTICS */}
          {activeTab === 'campaigns' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex items-center justify-between">
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                  <input
                    type="text"
                    placeholder="Filter by SubID name..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-purple-600 focus:bg-white transition-all"
                  />
                </div>
                <span className="text-[11px] font-semibold text-slate-400 hidden sm:inline-block">
                  Showing {filteredCampaigns.length} tracking tags
                </span>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/70 text-slate-400 font-bold border-b border-slate-100 uppercase tracking-wider text-[10px]">
                        <th className="py-3.5 px-5">Campaign / SubID</th>
                        <th className="py-3.5 px-5">Reported Clicks</th>
                        <th className="py-3.5 px-5">Sales</th>
                        <th className="py-3.5 px-5">Conv. Rate</th>
                        <th className="py-3.5 px-5">Order Revenue</th>
                        <th className="py-3.5 px-5 text-right">Commission Earned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCampaigns.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-400 text-xs font-medium">
                            No SubID tracking records found matching your filter.
                          </td>
                        </tr>
                      ) : (
                        filteredCampaigns.map((item, index) => (
                          <tr key={`${textValue(item.subId, 'unknown')}-${index}`} className="hover:bg-slate-50/50 transition-colors">
                            <td className="py-3.5 px-5">
                              <span className="font-mono font-semibold text-purple-700 bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-100 inline-block">
                                {textValue(item.subId, 'Unknown SubID')}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 font-semibold text-slate-700">{reportedClicks(item.clicks)}</td>
                            <td className="py-3.5 px-5 font-semibold text-slate-700">Not verified</td>
                            <td className="py-3.5 px-5">
                              <span className="font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                                Not verified
                              </span>
                            </td>
                            <td className="py-3.5 px-5 font-medium text-slate-800">Not verified</td>
                            <td className="py-3.5 px-5 font-black text-emerald-600 text-right">Not verified</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: BANNERS & MEDIA KIT */}
          {activeTab === 'banners' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {banners.length === 0 ? (
                <div className="col-span-full py-12 text-center bg-white border border-slate-200/80 rounded-2xl text-slate-400 text-xs font-medium">
                  No promotional banners currently available.
                </div>
              ) : (
                banners.map((b, index) => (
                  <div key={`${textValue(b.id, 'banner')}-${index}`} className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-100">
                          {textValue(b.category)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">{textValue(b.size)}</span>
                      </div>

                      <h3 className="text-xs font-bold text-slate-900">{textValue(b.title)}</h3>

                      <div className="bg-slate-100 rounded-xl p-2 border border-slate-200/60 overflow-hidden flex items-center justify-center min-h-[120px]">
                        {safeUrl(b.imageUrl) ? (
                          <CritipickImage width={1200} height={600} unoptimized loading="eager" src={safeUrl(b.imageUrl)} alt={textValue(b.title, 'Promotional banner')} referrerPolicy="no-referrer" className="w-auto max-w-full h-auto rounded object-cover" />
                        ) : (
                          <span className="text-xs text-slate-500">Image unavailable</span>
                        )}
                      </div>
                    </div>

                    <div className="flex gap-2 pt-2">
                      <button
                        onClick={() => handleCopy(safeUrl(b.targetUrl), `${b.id}-${index}-link`)}
                        disabled={!safeUrl(b.targetUrl)}
                        className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                      >
                        {copiedId === `${b.id}-${index}-link` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} Link
                      </button>

                      <button
                        onClick={() => { setCopyError(''); setEmbedModal(b); }}
                        disabled={!getEmbedCode(b)}
                        className="flex-1 bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
                      >
                        <Code className="w-3.5 h-3.5" /> HTML Code
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: ASSIGNED PROMO CODES */}
          {activeTab === 'coupons' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {coupons.length === 0 ? (
                <div className="col-span-full py-12 text-center bg-white border border-slate-200/80 rounded-2xl text-slate-400 text-xs font-medium">
                  No discount codes returned for your account.
                </div>
              ) : (
                coupons.map((coupon, index) => (
                  <div key={`${textValue(coupon.code, 'coupon')}-${index}`} className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-3 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-100">
                          Assigned Promo Code
                        </span>
                        <span className="text-xs text-slate-400 font-medium">{textValue(coupon.usageCount)}</span>
                      </div>

                      <div className="flex items-center gap-3 my-3">
                        <span className="text-xl font-mono font-black text-slate-900 bg-slate-100 border border-slate-300 border-dashed px-4 py-2 rounded-xl">
                          {textValue(coupon.code)}
                        </span>
                        <span className="text-sm font-black text-emerald-600">{textValue(coupon.discount)}</span>
                      </div>

                      <p className="text-xs text-slate-500">{textValue(coupon.description, '')}</p>
                      <p className="text-[11px] text-slate-400 mt-1">Validity not verified.</p>
                    </div>

                    <button
                      onClick={() => handleCopy(coupon.code, `coupon-${index}`)}
                      disabled={typeof coupon.code !== 'string' || !coupon.code.trim()}
                      className="w-full bg-slate-900 hover:bg-purple-600 text-white font-semibold text-xs py-2.5 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      {copiedId === `coupon-${index}` ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-400" /> Copied Code!
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" /> Copy Promo Code
                        </>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* EMBED CODE MODAL */}
      {embedModal && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Banner HTML Embed Code</h3>
              <button onClick={() => setEmbedModal(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Copy this banner snippet. Affiliate tracking and destination approval must be verified separately.
            </p>
            {copyError && <p role="alert" className="text-xs text-rose-700">{copyError}</p>}
            <textarea
              readOnly
              rows={4}
              value={embedCode}
              className="w-full text-xs font-mono bg-slate-900 text-slate-100 p-3.5 rounded-xl border border-slate-800 focus:outline-none selection:bg-purple-500"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setEmbedModal(null)}
                className="bg-slate-100 text-slate-700 font-semibold text-xs px-4 py-2 rounded-xl hover:bg-slate-200 transition-all cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={() => handleCopy(embedCode, 'embed-code')}
                disabled={!embedCode}
                className="bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
              >
                {copiedId === 'embed-code' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} Copy Code
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
'use client';

import React, { useState, useEffect } from 'react';
import { 
  Link2, 
  Copy, 
  Check, 
  Plus, 
  ExternalLink,
  Search,
  Globe,
  Loader2
} from 'lucide-react';
import { fetchAffiliateLinks, createAffiliateLink } from '@/actions/affiliateActions';

function validHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}

function formatLink(item) {
  const affiliateUrl = validHttpUrl(item.url);
  return {
    id: item.id,
    title: item.products?.title || 'Custom Affiliate Link',
    originalUrl: affiliateUrl && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item.product_id ?? '')
      ? new URL(`/products/${item.product_id}`, affiliateUrl).href : '',
    affiliateUrl,
    clicks: Number.isSafeInteger(item.clicks) && item.clicks >= 0 ? item.clicks : '—',
    validity: item.windowStatus === 'expired' ? 'Expired by date' : item.windowStatus === 'within_window' ? 'Within 365-day window' : 'Expiry unverified',
    expires: item.expiresAt ? new Date(item.expiresAt).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: '2-digit', year: 'numeric' }) : null,
    sales: 'Not verified',
    date: item.created_at && Number.isFinite(Date.parse(item.created_at)) ? new Date(item.created_at).toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    }) : '—'
  };
}

export default function AffiliateLinksPage() {
  const [targetUrl, setTargetUrl] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [savedLinks, setSavedLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const affiliateId = 'CURRENT_USER_ID'; // Handled safely inside Server Actions

  // Load saved affiliate links from Supabase
  useEffect(() => {
    async function loadLinks() {
      setLoading(true);
      try {
        const data = await fetchAffiliateLinks(affiliateId);
        setSavedLinks(data.map(formatLink));
      } catch {
        setLoadError('Unable to load saved affiliate links.');
      } finally {
        setLoading(false);
      }
    }
    loadLinks();
  }, []);

  const handleGenerateLink = async (e) => {
    e.preventDefault();
    if (!targetUrl || isSubmitting) return;

    try {
      setIsSubmitting(true);
      
      setGeneratedLink('');
      const urlObj = new URL(targetUrl.trim(), window.location.origin);
      const productPath = urlObj.pathname.match(/^\/products\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
      if (urlObj.origin !== window.location.origin || urlObj.username || urlObj.password || !productPath) {
        alert('Enter a valid product URL from this store.');
        return;
      }

      const result = await createAffiliateLink(affiliateId, productPath[1], '');
      const link = result?.success && result.link?.id ? formatLink(result.link) : null;
      if (!link?.affiliateUrl) {
        alert(result?.error || 'Failed to generate affiliate link.');
        return;
      }

      setGeneratedLink(link.affiliateUrl);
      setSavedLinks(previous => [link, ...previous]);
      setTargetUrl('');
    } catch {
      alert('Unable to generate an affiliate link. Check the product URL and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = async (text, id) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      alert('Unable to copy the link.');
    }
  };

  const filteredLinks = savedLinks.filter(link => 
    link.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
    link.originalUrl.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      
      {/* Header */}
      <div>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">Affiliate Links</h1>
        <p className="text-xs text-slate-500 mt-1">
          Product promotion links have a 365-day validity policy from creation. Tracking and purchase attribution are not verified here.
        </p>
      </div>

      {/* Link Generator Card */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-xs">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center text-purple-600">
            <Link2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Create New Link</h2>
            <p className="text-[11px] text-slate-500">Paste a product URL from this store to generate your affiliate link.</p>
          </div>
        </div>

        <form onSubmit={handleGenerateLink} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
            <input
              type="text"
              placeholder="/products/product-id"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-purple-600 focus:bg-white transition-all font-medium"
              required
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="bg-purple-600 hover:bg-purple-700 disabled:bg-purple-400 text-white font-semibold text-xs py-3 px-6 rounded-xl flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer shrink-0"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            {isSubmitting ? 'Generating...' : 'Generate Link'}
          </button>
        </form>

        {/* Display Generated Link */}
        {generatedLink && (
          <div className="mt-4 p-4 bg-emerald-50 border border-emerald-100 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4 transition-all">
            <div className="w-full flex-1 min-w-0">
              <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Saved product promotion link (tracking not verified):</span>
              <p className="text-sm font-mono font-semibold text-emerald-900 truncate mt-0.5">{generatedLink}</p>
            </div>
            <button
              onClick={() => handleCopy(generatedLink, 'new-link')}
              className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs py-2 px-4 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs shrink-0"
            >
              {copiedId === 'new-link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} 
              {copiedId === 'new-link' ? 'Copied!' : 'Copy Link'}
            </button>
          </div>
        )}
      </div>

      {/* Saved Links Section */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        
        {/* Section Header & Search */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/50">
          <h3 className="text-sm font-bold text-slate-900">Your Generated Links</h3>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
            <input
              type="text"
              placeholder="Search links..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-purple-600 transition-all"
            />
          </div>
        </div>

        {/* Links List */}
        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-purple-600 animate-spin" />
            </div>
          ) : filteredLinks.length > 0 ? (
            filteredLinks.map((link) => (
              <div key={link.id} className="p-4 sm:p-5 hover:bg-slate-50/50 transition-colors">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  
                  {/* Link Info */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-slate-900 truncate">{link.title}</h4>
                      <span className="text-[10px] text-slate-400 font-medium px-2 py-0.5 bg-slate-100 rounded-md">
                        {link.date}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 truncate">
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      {link.originalUrl ? (
                        <a href={link.originalUrl} target="_blank" rel="noopener noreferrer" className="hover:text-purple-600 truncate transition-colors">
                          {link.originalUrl}
                        </a>
                      ) : 'URL unavailable'}
                    </div>
                    <p className="text-[11px] text-slate-500">{link.validity}{link.expires ? ` · Expires ${link.expires} UTC` : ''}</p>
                    {/* Performance Stats */}
                    <div className="flex items-center gap-3 pt-1.5">
                      <span className="text-[11px] font-semibold text-slate-600"><span className="text-purple-600 font-bold">{link.clicks}</span> Unverified clicks</span>
                      <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                      <span className="text-[11px] font-semibold text-slate-600"><span className="text-emerald-600 font-bold">{link.sales}</span> Sales</span>
                    </div>
                  </div>

                  {/* Copy Action */}
                  <div className="flex items-center gap-2 shrink-0 md:w-auto w-full">
                    <div className="flex-1 md:flex-none border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 text-[11px] font-mono text-slate-600 truncate max-w-[200px]">
                      {link.affiliateUrl || 'URL unavailable'}
                    </div>
                    <button
                      onClick={() => handleCopy(link.affiliateUrl, link.id)}
                      disabled={!link.affiliateUrl}
                      className={`p-2 rounded-lg transition-all cursor-pointer border ${
                        copiedId === link.id 
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-600' 
                          : 'bg-white border-slate-200 text-slate-500 hover:text-purple-600 hover:border-purple-200 hover:bg-purple-50'
                      }`}
                      title="Copy Affiliate Link"
                    >
                      {copiedId === link.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>

                </div>
              </div>
            ))
          ) : (
            <div className="p-8 text-center space-y-2">
              <div className="w-12 h-12 bg-slate-50 border border-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-400">
                <Link2 className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-slate-700">{loadError || 'No links found'}</p>
              <p className="text-[11px] text-slate-400">{loadError ? 'Refresh the page to retry.' : 'Create a product promotion link or try a different search term.'}</p>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
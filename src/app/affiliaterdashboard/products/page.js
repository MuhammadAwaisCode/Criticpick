'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { 
  Search, 
  Copy, 
  Check, 
  X, 
  Link as LinkIcon, 
  DollarSign, 
  Percent, 
  Tag, 
  Headphones,
  Package,
  ShoppingBag,
  Layers,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { fetchProducts, createAffiliateLink } from '@/actions/affiliateActions';

const iconMap = {
  Electronics: Headphones,
  Furniture: Package,
  Lifestyle: ShoppingBag
};

function ProductThumbnail({ product, IconComponent }) {
  const [failed, setFailed] = useState(false);

  if (product.image && !failed) {
    return (
      <Image
        src={product.image}
        alt={product.title}
        width={44}
        height={44}
        unoptimized
        onError={() => setFailed(true)}
        className="w-11 h-11 object-contain rounded-2xl bg-white"
      />
    );
  }

  return (
    <div className="p-3 bg-purple-50 text-purple-600 rounded-2xl group-hover:bg-purple-600 group-hover:text-white transition-all duration-200">
      <IconComponent className="w-5 h-5" />
    </div>
  );
}

function formatPrice(product) {
  if (product.price == null || String(product.price).trim() === '') return 'Unavailable';
  const price = Number(product.price);
  if (!Number.isFinite(price) || price < 0) return 'Unavailable';
  if (typeof product.currency === 'string' && /^[A-Z]{3}$/.test(product.currency)) {
    return `${product.currency} ${price.toFixed(2)}`;
  }
  return `${price.toFixed(2)} (currency unverified)`;
}

export default function ProductDiscoveryPage() {
  const [products, setProducts] = useState([]);
  const [next, setNext] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeModalProduct, setActiveModalProduct] = useState(null);
  const [subId, setSubId] = useState('');
  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState('');

  const [error, setError] = useState('');
  const [linkError, setLinkError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadData() {
      try {
        const data = await fetchProducts();
        if (active) { setProducts(data.products); setNext(data.next); }
      } catch {
        if (active) setError('Unable to load products. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!activeModalProduct) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [activeModalProduct]);

  const categories = ['All', ...new Set(products.map(p => p.category)
    .filter(c => typeof c === 'string' && c.trim() && c !== 'All'))];
  const query = searchTerm.trim().toLowerCase();
  const filteredProducts = products.filter(item =>
    typeof item.title === 'string' && item.title.toLowerCase().includes(query) &&
    (selectedCategory === 'All' || item.category === selectedCategory)
  );

  async function loadMore() {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchProducts(next);
      setProducts(previous => [...previous, ...page.products]);
      setNext(page.next);
      setError('');
    } catch {
      setError('Unable to load more products.');
    } finally {
      setLoadingMore(false);
    }
  }

  const openModal = product => {
    setActiveModalProduct(product);
    setSubId('');
    setGeneratedUrl('');
    setCopied(false);
    setLinkError('');
  };

  const handleGenerateLink = async () => {
    if (!activeModalProduct || generating) return;
    setGenerating(true);
    setGeneratedUrl('');
    setCopied(false);
    setLinkError('');
    try {
      const result = await createAffiliateLink(undefined, activeModalProduct.id, subId.trim());
      if (result?.success !== true || !result.link?.id || !result.link?.url) {
        throw new Error('Link not saved');
      }
      const url = new URL(result.link.url);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Invalid link');
      }
      setGeneratedUrl(url.href);
    } catch {
      setLinkError('Unable to generate a saved referral link. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedUrl) return;
    setCopied(false);
    setLinkError('');
    try {
      await navigator.clipboard.writeText(generatedUrl);
      setCopied(true);
    } catch {
      setLinkError('Unable to copy the link.');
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
      
      {/* HEADER */}
      <div>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">Product Catalog & Affiliate Generator</h1>
        <p className="text-xs text-slate-500 mt-1">
          Discover products and save promotion links. Referral tracking and purchase attribution are not active.
        </p>
      </div>

      {/* SEARCH & FILTER CONTROLS */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row gap-3 justify-between items-center">
        
        {/* Search Input */}
        <div className="relative w-full sm:w-1/2">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search products by keyword..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-purple-600 focus:bg-white transition-all"
          />
        </div>

        {/* Category Filter Pills */}
        <div className="flex gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

      </div>

      {/* PRODUCT CARDS GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredProducts.map((product) => {
          const IconComponent = Object.hasOwn(iconMap, product.category) ? iconMap[product.category] : Layers;

          return (
            <div
              key={product.id}
              className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs flex flex-col justify-between hover:shadow-md hover:border-purple-300 transition-all duration-200 group"
            >
              <div>
                {/* Badge & Icon */}
                <div className="flex items-start justify-between mb-4">
                  <ProductThumbnail
                    key={product.image || product.id}
                    product={product}
                    IconComponent={IconComponent}
                  />
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-100">
                    <Tag className="w-3 h-3 text-purple-600" /> {product.category || 'General'}
                  </span>
                </div>

                {/* Title & Price */}
                <h3 className="font-bold text-slate-900 text-sm mb-1 line-clamp-1 group-hover:text-purple-600 transition-colors">
                  {product.title}
                </h3>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-sm font-black text-slate-900">{formatPrice(product)}</span>
                </div>

                {/* Commission Breakdown */}
                <div className="bg-slate-50/80 rounded-xl p-3 grid grid-cols-2 gap-2 text-xs mb-5 border border-slate-100">
                  <div>
                    <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block mb-0.5">Rate</span>
                    <span className="font-black text-slate-800 flex items-center gap-0.5">
                      <Percent className="w-3 h-3 text-slate-400" /> Not verified
                    </span>
                  </div>
                  <div className="border-l border-slate-200/60 pl-3">
                    <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block mb-0.5">Est. Commission</span>
                    <span className="font-black text-emerald-600 flex items-center gap-0.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" /> Not verified
                    </span>
                  </div>
                </div>
              </div>

              {/* Modal Trigger CTA */}
              <button
                onClick={() => openModal(product)}
                className="w-full bg-slate-900 hover:bg-purple-600 text-white font-bold text-xs py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-xs cursor-pointer"
              >
                <LinkIcon className="w-4 h-4" /> Generate Referral Link
              </button>
            </div>
          );
        })}
      </div>
      {next && <button type="button" onClick={loadMore} disabled={loadingMore} className="rounded-xl border px-4 py-2 text-sm">
        {loadingMore ? 'Loading...' : 'Load more products'}
      </button>}

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      {!error && filteredProducts.length === 0 && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-12 text-center">
          <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No products found</p>
          <p className="text-xs text-slate-400 mt-1">Try searching with a different keyword or category.</p>
        </div>
      )}

      {/* MODAL: LINK GENERATOR */}
      {activeModalProduct && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-5 animate-in fade-in zoom-in duration-150">
            
            {/* Modal Header */}
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                  <LinkIcon className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Custom Tracking Link</h2>
                  <p className="text-[11px] text-slate-500 line-clamp-1">{activeModalProduct.title}</p>
                </div>
              </div>
              <button
                onClick={() => setActiveModalProduct(null)}
                 disabled={generating}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub ID Input */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Campaign / Sub-ID Tag (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. twitter_bio, july_promo"
                value={subId}
                disabled={generating}
                 maxLength={100}
                 onChange={e => {
                   setSubId(e.target.value);
                   setGeneratedUrl('');
                   setCopied(false);
                   setLinkError('');
                 }}
                className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-purple-600 focus:bg-white transition-all"
              />
              <p className="text-[10px] text-slate-400 mt-1">Add sub-ids to isolate and measure specific marketing channels.</p>
            </div>

            {linkError && (
              <p role="alert" className="text-xs text-rose-700">{linkError}</p>
            )}
            <button type="button" onClick={handleGenerateLink} disabled={generating || !!generatedUrl}
              className="w-full bg-purple-600 disabled:opacity-50 text-white font-bold text-xs py-2.5 rounded-xl flex items-center justify-center gap-2">
              {generating && <Loader2 className="w-4 h-4 animate-spin" />}
              {generating ? 'Generating...' : 'Generate Link'}
            </button>

            {/* Generated Link Result */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                Saved promotion link (tracking inactive)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={generating ? 'Generating...' : generatedUrl}
                  className="w-full text-xs bg-slate-100/80 text-slate-700 border border-slate-200 rounded-xl px-3.5 py-2.5 font-mono selection:bg-purple-100"
                />
                <button
                  onClick={handleCopy}
                  disabled={generating || !generatedUrl}
                  className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap flex items-center gap-1.5 shadow-xs cursor-pointer ${
                    copied 
                      ? 'bg-emerald-600 text-white' 
                      : 'bg-purple-600 hover:bg-purple-700 text-white'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" /> Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setActiveModalProduct(null)}
                 disabled={generating}
                className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl transition-all cursor-pointer"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}

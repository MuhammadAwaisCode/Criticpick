'use client';

import { useState, useMemo, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import ProductCard from '@/components/ProductCard';
import { fetchPublicStorefront } from '@/actions/storefrontActions';

const CATEGORY_FILTERS = ['All', 'Fashion', 'Beauty', 'Electronics', 'Books', 'Home', 'Sports', 'Kids', 'Health'];

const SORT_OPTIONS = [
  { value: 'featured',     label: 'Featured' },
  { value: 'price-asc',   label: 'Price: Low to High' },
  { value: 'price-desc',  label: 'Price: High to Low' },
];

const PAGE_SIZE = 12;

// ---------------------------------------------------------------------------
// Inner component — wrapped in <Suspense> for useSearchParams() support
// ---------------------------------------------------------------------------
function CategoryRoute() {
  const params = useSearchParams();
  const value = (params.get('category') || '').trim().slice(0,100);
  const category = /^(beauty|beauty & personal care)$/i.test(value) ? 'Beauty' : value || 'All';
  return <ProductsInner key={category} activeCategory={category} />;
}

function ProductsInner({ activeCategory }) {
  const searchParams     = useSearchParams();
  const router           = useRouter();

  
  const [products, setProducts]           = useState([]);
  const [loading, setLoading] = useState(true);
  const [next,setNext]=useState(null);
  const [moreBusy,setMoreBusy]=useState(false);
  const [moreError,setMoreError]=useState('');
  const [error, setError] = useState('');
  const [isSortOpen, setIsSortOpen]       = useState(false);
  const [pagination, setPagination] = useState({
    scope: null,
    count: PAGE_SIZE
  });

  useEffect(() => {
    let active = true;
    fetchPublicStorefront(null, activeCategory).then(result => {
      if (!active) return;
      if (result?.success) {setProducts(result.products);setNext(result.next);}
      else setError('Catalogue temporarily unavailable.');
    }).catch(() => { if (active) setError('Catalogue temporarily unavailable.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [activeCategory]);

  async function loadMoreRows(){
    if(!next||moreBusy)return;
    setMoreBusy(true);setMoreError('');
    try{const r=await fetchPublicStorefront(next, activeCategory);if(!r.success)throw new Error();
      setProducts(old=>{const seen=new Set(old.map(p=>p.familyKey??p.id));return [...old,...r.products.filter(p=>!seen.has(p.familyKey??p.id))];});setNext(r.next);
    }catch{setMoreError('Could not load more products. Please retry.');}finally{setMoreBusy(false);}
  }
  // ── Read URL params ──────────────────────────────────────────────────────
  const urlQuery    = (searchParams.get('q')        || '').trim().slice(0,120).toLowerCase();
  const urlCategory = (searchParams.get('category') || '').trim();
  const urlSort     = (searchParams.get('sort')     || '').trim();

  const categories = [...new Set([...CATEGORY_FILTERS, ...products.map(p => p.category).filter(name => name && !/^beauty & personal care$/i.test(name)), activeCategory])];

  const sortBy = SORT_OPTIONS.some(o => o.value === urlSort)
    ? urlSort
    : 'featured';

  const paginationScope = JSON.stringify([
    urlQuery, urlCategory, sortBy
  ]);

  if (pagination.scope !== paginationScope) {
    setPagination({ scope: paginationScope, count: PAGE_SIZE });
  }

  const visibleCount = pagination.scope === paginationScope
    ? pagination.count
    : PAGE_SIZE;

  // ── 2. Filter + search + sort on dynamic products ──────────────────────
  const filteredProducts = useMemo(() => {
    let list = products;

    // Free-text search
    if (urlQuery) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(urlQuery) ||
          (p.brand || '').toLowerCase().includes(urlQuery) ||
          p.category.toLowerCase().includes(urlQuery),
      );
    }

    // Sort
    const sorted = [...list];
    const sameCurrency = new Set(sorted.map(p => p.currency)).size <= 1;
    switch (sortBy) {
      case 'price-asc':    if (sameCurrency) sorted.sort((a, b) => a.price - b.price);             break;
      case 'price-desc':   if (sameCurrency) sorted.sort((a, b) => b.price - a.price);             break;
      default: break;
    }
    return sorted;
  }, [products, urlQuery, sortBy]);

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const hasMore         = visibleCount < filteredProducts.length;
  const currentSortLabel = SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? 'Featured';

  function handleCategorySelect(category) {
    const params = new URLSearchParams();
    if (urlQuery) params.set('q', urlQuery);
    if (category !== 'All') params.set('category', category);
    if (sortBy !== 'featured') params.set('sort', sortBy);
    const qs = params.toString();
    router.push(`/products${qs ? `?${qs}` : ''}`);
  }

  function handleSortSelect(value) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === 'featured') params.delete('sort'); else params.set('sort', value);
    router.push(`/products${params.size ? `?${params}` : ''}`);
    setIsSortOpen(false);
  }

  const pageTitle = urlQuery
    ? `Results for "${urlQuery}"${activeCategory !== 'All' ? ` in ${activeCategory}` : ''}`
    : activeCategory === 'All'
    ? 'All Products'
    : activeCategory;

  return (
    <div className="bg-stone-50 min-h-[calc(100vh-100px)] pb-10 overflow-x-hidden">
      {/* ── PAGE HEADER ── */}
      <div className="w-full max-w-screen-xl mx-auto px-3 sm:px-4 pt-4 sm:pt-6">
        <nav className="text-xs text-purple-900/70 mb-3 overflow-x-auto whitespace-nowrap scrollbar-hide" aria-label="Breadcrumb">
          <Link href="/" className="hover:underline">Home</Link>
          <span className="mx-1.5">/</span>
          {urlQuery && (
            <>
              <Link href="/products" className="hover:underline">All Products</Link>
              <span className="mx-1.5">/</span>
            </>
          )}
          <span className="font-bold">{pageTitle}</span>
        </nav>

        <div className="bg-white border border-stone-200 rounded-lg shadow-sm p-4 sm:p-5 mb-4">
          <h1 className="text-xl sm:text-2xl font-black text-purple-900 mb-1 break-words">
            {pageTitle}
          </h1>
          {urlQuery ? (
            <p className="text-sm text-stone-600">
              {loading ? 'Loading results' : error ? 'Results unavailable' : `${filteredProducts.length} loaded result${filteredProducts.length !== 1 ? 's' : ''}`}
              — <button
                  type="button"
                  onClick={() => router.push('/products')}
                  className="text-purple-600 font-bold hover:underline"
                >
                  Clear search
                </button>
            </p>
          ) : (
            <p className="text-sm text-stone-600">
              Browse available listings. Search and sorting apply to the loaded catalogue preview.
            </p>
          )}
        </div>
      </div>

      {/* ── CATEGORY FILTER CHIPS ── */}
      <div className="w-full max-w-screen-xl mx-auto px-3 sm:px-4 mb-4">
        <div className="flex gap-2 overflow-x-auto whitespace-nowrap scrollbar-hide pb-1 -mx-1 px-1">
          {categories.map((category) => {
            const isActive = category === activeCategory;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleCategorySelect(category)}
                className={`shrink-0 text-xs font-bold px-3.5 sm:px-4 py-2 rounded-full border transition-colors ${
                  isActive
                    ? 'bg-purple-800 text-white border-transparent shadow'
                    : 'bg-white/80 text-purple-700 border-purple-200 hover:bg-purple-50'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── RESULTS BAR ── */}
      <div className="w-full max-w-screen-xl mx-auto px-3 sm:px-4 mb-4">
        <div className="bg-white border border-stone-200 rounded-lg p-3 flex items-center justify-between flex-wrap gap-2 sm:gap-3">
          <span className="text-sm text-stone-600">
            {loading ? 'Loading products...' : error ? 'Catalogue unavailable' : `${filteredProducts.length.toLocaleString()} loaded result${filteredProducts.length === 1 ? '' : 's'}`}
            {urlQuery && (
              <span className="ml-1 text-purple-700 font-bold">
                for &ldquo;{urlQuery}&rdquo;
              </span>
            )}
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSortOpen((prev) => !prev)}
              className="flex items-center gap-1 border border-purple-200 text-xs font-bold text-purple-700 px-3 py-1.5 rounded-lg hover:bg-purple-50 whitespace-nowrap"
              aria-haspopup="true"
              aria-expanded={isSortOpen}
            >
              Sort: {currentSortLabel} <i className="fas fa-caret-down text-[10px]" />
            </button>

            {isSortOpen && (
              <ul className="absolute right-0 top-full mt-1 bg-white shadow-xl rounded-xl border border-purple-100 w-44 sm:w-48 py-1 z-20 text-xs max-w-[calc(100vw-2rem)]">
                {SORT_OPTIONS.map((option) => (
                  <li key={option.value}>
                    <button
                      type="button"
                      onClick={() => handleSortSelect(option.value)}
                      className={`w-full text-left px-4 py-2 hover:bg-purple-50 ${
                        option.value === sortBy ? 'font-bold text-purple-700' : 'text-gray-700'
                      }`}
                    >
                      {option.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* ── PRODUCT GRID / LOADING / EMPTY STATE ── */}
      <div className="w-full max-w-screen-xl mx-auto px-3 sm:px-4">
        {loading ? (
          <div className="bg-white border border-stone-200 rounded-lg shadow-sm p-12 text-center">
            <div className="w-10 h-10 border-4 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs font-bold text-purple-900">Loading available products...</p>
          </div>
        ) : error ? (
          <p role="alert" className="bg-white/80 rounded-2xl p-8 text-center text-sm text-purple-900">{error}</p>
        ) : visibleProducts.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {visibleProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="bg-white border border-stone-200 rounded-lg shadow-sm p-6 sm:p-10 text-center">
            <i className="fas fa-search text-4xl text-purple-300 mb-3" />
            <p className="text-sm font-bold text-gray-700 mb-1">
              {urlQuery
                ? `No matching loaded products for "${urlQuery}"`
                : 'No matching products in the loaded catalogue.'}
            </p>
            <p className="text-sm text-stone-600 mb-4">Try a different search term or browse another category.</p>
            <button
              type="button"
              onClick={() => router.push('/products')}
              className="mt-2 text-xs font-bold text-white bg-purple-800 px-5 py-2 rounded-full hover:opacity-90 transition"
            >
              View all products
            </button>
          </div>
        )}

        {moreError&&<p role="alert" className="text-center text-red-700 mt-3">{moreError}</p>}
        {next&&!loading&&<div className="text-center mt-4"><button type="button" disabled={moreBusy} onClick={loadMoreRows} className="bg-white text-purple-700 border border-purple-200 rounded-full px-5 py-2 text-xs font-bold">{moreBusy?'Loading…':'Load next catalogue page'}</button></div>}
        {hasMore && !loading && (
          <div className="flex justify-center mt-6">
            <button
              type="button"
              onClick={() => setPagination(prev => ({
                  scope: paginationScope,
                  count: (prev.scope === paginationScope
                    ? prev.count : PAGE_SIZE) + PAGE_SIZE
                }))}
              className="bg-purple-800 text-white font-bold text-sm px-8 py-2.5 rounded-full shadow hover:opacity-90 transition"
            >
              Load More Products
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-stone-50 min-h-screen flex items-center justify-center">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-purple-900 font-bold text-sm">Loading products…</p>
          </div>
        </div>
      }
    >
      <CategoryRoute />
    </Suspense>
  );
}

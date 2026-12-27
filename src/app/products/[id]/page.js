'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { FiCheckCircle, FiAlertCircle, FiChevronDown, FiExternalLink, FiHeart, FiMinus, FiPlus, FiShoppingCart, FiTruck, FiRotateCcw, FiShield } from 'react-icons/fi';
import ProductGallery from '@/components/ProductGallery';
import ProductViewingBanner from '@/components/ProductViewingBanner';
import ProductReviews from '@/components/ProductReviews';
import { addCustomerWishlistItem } from '@/actions/customerActions';
import { useUser } from '@/context/UserContext';
import { useCart } from '@/context/CartContext';
import { fetchPublicProduct } from '@/actions/storefrontActions';
import { productPrice } from '@/lib/storefront-navigation';
import { MAX_QUANTITY } from '@/lib/cart-draft';
import { galleryFor } from '@/lib/product-family.mjs';
import { descriptionSections, descriptionOverview, productGalleryImages } from '@/lib/product-description.mjs';

const primary = 'rounded-lg bg-purple-800 px-4 py-3 text-sm font-bold text-white hover:bg-purple-900 disabled:opacity-50';
const secondary = 'rounded-lg border border-purple-800 px-4 py-3 text-sm font-bold text-purple-800 hover:bg-purple-50 disabled:opacity-50';

export default function ProductDetailPage() {
  const params = useParams();
  const productId = typeof params?.id === 'string' ? params.id : '';
  return <ProductDetails key={productId} productId={productId} />;
}

function DetailsAccordion({ product }) {
  const sections = descriptionSections(product.description);
  const specifications = [product.category && ['Category', product.category], product.sku && ['SKU', product.sku], product.label && ['Option', product.label]].filter(Boolean);
  return (
    <section className="mt-5 space-y-2">
      <h2 className="text-xl font-extrabold text-slate-950">Product details</h2>
      {!sections.length && <p className="text-sm text-slate-600">Description unavailable.</p>}
      {sections.map(({ label, body }, index) => (
        <details key={index} open={index === 0} className="group overflow-hidden rounded-md border border-stone-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-slate-900 group-open:bg-purple-50 [&::-webkit-details-marker]:hidden">
            {label}<FiChevronDown aria-hidden="true" className="shrink-0 group-open:rotate-180" />
          </summary>
          <p dir="auto" className="whitespace-pre-line break-words px-3 py-3 text-sm leading-relaxed text-slate-700">{body}</p>
        </details>
      ))}
      {specifications.length > 0 && <details className="group overflow-hidden rounded-md border border-stone-200">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-bold group-open:bg-purple-50 [&::-webkit-details-marker]:hidden">
          {sections.some(s => s.label === 'Specifications') ? 'Product identifiers' : 'Specifications'}<FiChevronDown className="group-open:rotate-180" aria-hidden="true" />
        </summary>
        <dl className="divide-y px-3 text-sm">{specifications.map(([k,v]) => <div key={k} className="flex flex-wrap justify-between gap-2 py-2"><dt className="font-medium">{k}</dt><dd className="break-words text-slate-600">{v}</dd></div>)}</dl>
      </details>}
    </section>
  );
}

function ProductDetails({ productId }) {
  const { addToCart, isHydrated } = useCart();
  const { role } = useUser();
  const router = useRouter();
  const [base, setBase] = useState(null);
  const [choice, choose] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState('');
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [savedId, setSavedId] = useState(null);
  const wishlistLock = useRef(false);
  const currentId = useRef(null);

  useEffect(() => {
    let active = true;
    fetchPublicProduct(productId).then(result => {
      if (!active) return;
      if (result?.success) setBase(result.product);
      else setError('Product details temporarily unavailable.');
    }).catch(() => { if (active) setError('Product details temporarily unavailable.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId]);

  const options = base?.options ?? [];
  const selected = choice ?? options.find(x => x.id === productId);
  // Retain detail metadata for the base option if its family response omits it.
  const product = selected ? {
    ...(selected.id === base.id ? base : {}),
    ...selected,
    seller: base.seller,
    title: selected.name
  } : base && { ...base, title: base.name };
  const title = product ? (options.length ? product.name.split(' / ')[0] : product.name) : '';
  const originalPrice = product?.originalPrice;
  const savings = Number.isFinite(originalPrice) && originalPrice > product?.price
    ? Math.round((originalPrice - product.price) * 100) / 100 : 0;
  const discount = savings ? Math.round(savings / originalPrice * 100) : 0;
  const overview = product ? descriptionOverview(product.description) : '';
  const beauty = ['Hair Color', 'Hair Care', 'Beauty & Personal Care'].includes(product?.category);
  useEffect(() => { currentId.current = product?.id ?? null; }, [product?.id]);

  function add(checkout = false) {
    if (!product || !isHydrated || product.inStock !== true) return;
    const result = addToCart(product, quantity);
    if (checkout && result.success && result.persisted) { router.push('/checkout'); return; }
    setNotice(result.success ? (result.persisted ? 'Added to local cart. Price and stock must be verified at checkout.' : 'Added for this session only. Browser storage unavailable.') : result.error);
  }

  async function saveWishlist() {
    if (wishlistLock.current || !product || role !== 'customer') return;
    const id = product.id;
    wishlistLock.current = true;
    setWishlistBusy(true);
    try {
      const result = await addCustomerWishlistItem(id);
      if (currentId.current !== id) return;
      if (result?.success === true) setSavedId(id);
      setNotice(result?.success === true ? 'Saved to wishlist.' : result?.error || 'Wishlist save not confirmed.');
    } catch { if (currentId.current === id) setNotice('Wishlist save not confirmed.'); }
    finally { wishlistLock.current = false; setWishlistBusy(false); }
  }

  if (loading) return <div className="grid min-h-[55vh] place-content-center bg-stone-50 text-center"><div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-purple-700 border-t-transparent"/><p role="status" className="text-sm font-semibold text-slate-600">Loading product details…</p></div>;
  if (!base || base.id !== productId) return <div className="min-h-[55vh] bg-stone-50 p-8 text-center"><h1 className="text-xl font-bold">{error ? 'Product unavailable' : 'Product not found'}</h1><p className="my-4 text-sm text-slate-600">{error || 'This item is not available in the public catalogue.'}</p><Link href="/products" className={primary}>Back to Products</Link></div>;

  const canBuy = isHydrated && product.inStock === true;
  return (
    <main className="min-h-screen bg-stone-50 px-3 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-5">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-600 sm:text-sm">
          <Link href="/" className="hover:text-purple-800">Home</Link><span>/</span>
          <Link href="/products" className="hover:text-purple-800">Products</Link>
          {beauty && <><span>/</span><Link href="/products?category=Beauty" className="hover:text-purple-800">Beauty</Link></>}
          {product.category && product.category !== 'Beauty & Personal Care' && <><span>/</span><Link href={'/products?category=' + encodeURIComponent(product.category)} className="hover:text-purple-800">{product.category}</Link></>}
          <span>/</span><span aria-current="page" className="font-semibold text-purple-800">{title}</span>
        </nav>
        <div className="flex flex-col gap-5 rounded-xl border border-stone-200 bg-white p-3 sm:p-5 lg:grid lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)] lg:gap-6">
          <div className="contents lg:block">
            <div className="order-1 min-w-0">
              <ProductGallery key={product.id} images={[...new Set([...productGalleryImages(product), ...galleryFor(base, options)])]} title={product.title} videoId={product.youtubeVideoId} />
            </div>
            <div className="order-3 min-w-0"><DetailsAccordion key={product.id} product={product} /></div>
          </div>

          <div className="order-2 min-w-0 space-y-4 lg:border-l lg:border-stone-200 lg:pl-6">
            {product.category && <p className="text-sm font-bold text-purple-800">{product.category}</p>}
            <h1 className="break-words text-2xl font-extrabold leading-tight text-slate-950 md:text-3xl">{title}</h1>
            {product.seller && <p className="text-sm text-slate-700">Sold by{' '}
              {product.seller.slug ? <Link className="inline-flex items-center gap-1 font-bold text-purple-800 hover:underline" href={'/store/' + product.seller.slug}>{product.seller.name}<FiExternalLink aria-hidden="true"/></Link> : <strong>{product.seller.name}</strong>}
            </p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
              <strong className="text-2xl font-extrabold text-slate-950 sm:text-3xl">{productPrice(product.price, product.currency)}</strong>
              {savings > 0 && <>
                <del className="text-base font-semibold text-slate-500">{productPrice(originalPrice, product.currency)}</del>
                {discount > 0 && <span className="rounded-full bg-red-700 px-2.5 py-1 text-xs font-bold text-white">{discount}% OFF</span>}
                <span className="rounded-md bg-pink-50 px-2.5 py-1 text-xs font-bold text-pink-800">You save {productPrice(savings, product.currency)}</span>
              </>}
              <span className={'inline-flex items-center gap-1 text-sm font-bold ' + (product.inStock ? 'text-green-700' : 'text-red-700')}>{product.inStock ? <FiCheckCircle/> : <FiAlertCircle/>}{product.inStock ? 'In stock' : 'Out of stock'}</span>
            </div>
            <ProductViewingBanner />
            {options.length > 0 && <section aria-label="Product options">
              <p className="mb-2 text-sm font-bold text-slate-900" aria-live="polite">Select {product.category === 'Hair Color' ? 'shade' : 'option'}: {product.label}</p>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-6 xl:grid-cols-8">
                {options.map(item => <button type="button" key={item.id} aria-pressed={item.id === product.id} title={item.label} onClick={() => { choose(item); setQuantity(1); setNotice(''); }} className="flex min-w-0 flex-col items-center rounded-lg border border-stone-200 bg-white p-1.5 text-center text-[11px] leading-tight hover:border-purple-400 aria-pressed:border-purple-700 aria-pressed:ring-1 aria-pressed:ring-purple-700">
                  <Image width={64} height={64} unoptimized loading="lazy" src={item.image} alt="" className="mb-1 h-12 w-full object-contain"/>
                  <span className="w-full break-words font-semibold">{item.label}</span>
                  {!item.inStock && <span className="mt-1 text-[10px] font-semibold text-red-700">Out of stock</span>}
                </button>)}
              </div>
              {product.sku && <p className="mt-2 text-xs text-slate-500">SKU: {product.sku}</p>}
            </section>}
            {overview && <section><h2 className="mb-1 text-xl font-extrabold text-slate-950">Product overview</h2><p dir="auto" className="break-words text-sm leading-relaxed text-slate-700">{overview}</p></section>}
            <section className="space-y-4 rounded-xl border border-stone-200 p-3 sm:p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <p className="mb-1 text-sm font-bold text-slate-900">Quantity</p>
                  <div className="flex items-center overflow-hidden rounded-md border border-stone-300">
                    <button type="button" aria-label="Decrease quantity" disabled={quantity === 1} onClick={() => setQuantity(q => Math.max(1,q-1))} className="p-2 disabled:opacity-40"><FiMinus/></button>
                    <span className="min-w-[2.5rem] border-x border-stone-200 px-2 py-1.5 text-center text-sm font-bold">{quantity}</span>
                    <button type="button" aria-label="Increase quantity" disabled={quantity >= MAX_QUANTITY || !product.inStock} onClick={() => setQuantity(q => Math.min(MAX_QUANTITY,q+1))} className="p-2 disabled:opacity-40"><FiPlus/></button>
                  </div>
                </div>
                <div className="grid min-w-[180px] flex-1 grid-cols-2 gap-2">
                  <button type="button" disabled={!canBuy} onClick={() => add()} className={primary + ' flex items-center justify-center gap-1'}><FiShoppingCart aria-hidden="true"/>Add to Cart</button>
                  <button type="button" disabled={!canBuy} onClick={() => add(true)} className={secondary}>Buy Now</button>
                </div>
              </div>
              {role === 'customer' && <button type="button" onClick={saveWishlist} disabled={wishlistBusy || savedId === product.id} className="mx-auto flex items-center gap-2 text-sm font-bold text-purple-800 disabled:opacity-60"><FiHeart fill={savedId === product.id ? 'currentColor' : 'none'} className="text-xl"/>{savedId === product.id ? 'Saved to Wishlist' : 'Save to Wishlist'}</button>}
              {role === 'guest' && <Link href="/signin/customer" className="flex items-center justify-center gap-2 text-sm font-bold text-purple-800"><FiHeart className="text-xl"/>Sign in to save to wishlist</Link>}
              {notice && <p role="status" className="text-sm text-slate-700">{notice}</p>}
            </section>
            <div className="grid grid-cols-3 gap-2 text-center text-xs text-slate-600">
              {[[FiTruck,'Shipping policy','/shipping-policy'],[FiRotateCcw,'Return policy','/return-policy'],[FiShield,'Payment security','/payment-security']].map(([Icon,label,href]) => <Link key={href} href={href} className="flex flex-col items-center gap-1 rounded-lg bg-stone-50 p-2 hover:text-purple-800"><Icon className="text-lg text-purple-800"/>{label}</Link>)}
            </div>
          </div>
        </div>
        <ProductReviews key={product.id} productId={product.id}/>
      </div>
    </main>
  );
}

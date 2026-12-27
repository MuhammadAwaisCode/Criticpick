'use client';
import {galleryFor,heroFor} from '@/lib/product-family.mjs';
import {useRouter} from 'next/navigation';
import CritipickImage from 'next/image';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { 
  FiShoppingBag, 
  FiMinus, 
  FiPlus, 
  FiTruck, 
  FiShield, 
  FiRotateCcw, 
  FiCheck 
} from 'react-icons/fi';
import { addCustomerWishlistItem } from '@/actions/customerActions';
import { useUser } from '@/context/UserContext';
import { useCart } from '@/context/CartContext';
import { fetchPublicProduct } from '@/actions/storefrontActions';
import { productPrice } from '@/lib/storefront-navigation';
import { MAX_QUANTITY } from '@/lib/cart-draft';

export default function ProductDetailPage() {
  const params = useParams();
  const productId = typeof params?.id === 'string' ? params.id : '';

  return <ProductDetails key={productId} productId={productId} />;
}

function ProductDetails({ productId }) {
  const { addToCart, isHydrated } = useCart();

  const { role }=useUser();
  const wishlistLock=useRef(false);
  const [wishlistBusy,setWishlistBusy]=useState(false);
  const router=useRouter();
  const [choice,choose]=useState(null);
  const [base, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState(-1);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  const [failedImage, setFailedImage] = useState(null);
  useEffect(() => {
    let active = true;
    fetchPublicProduct(typeof productId === 'string' ? productId : '').then(result => {
      if (!active) return;
      if (result?.success) setProduct(result.product ? { ...result.product, title:result.product.name } : null);
      else setError('Product details temporarily unavailable.');
    }).catch(() => { if (active) setError('Product details temporarily unavailable.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId]);
  const options=base?.options??[];
  const selected=choice??options.find(x=>x.id===productId);
  const product=selected?{...selected,title:selected.name,seller:base.seller}:base;
  const gallery=base?galleryFor(base,options):[];
  const hero=product?heroFor(product,gallery,selectedImage):null;
  const handleAddToCart = (checkout=false) => {
    if (!product || !isHydrated || product.inStock !== true) return;
    const result = addToCart(product,quantity);
    if(checkout && result.success && result.persisted){router.push('/checkout');return;}
    setNotice(result.success ? (result.persisted ? 'Added to local cart. Price and stock must be verified at checkout.' : 'Added for this session only. Browser storage unavailable.') : result.error);
  };

  async function handleWishlist() {
    if(wishlistLock.current||!product||role!=='customer')return;
    wishlistLock.current=true;setWishlistBusy(true);
    try {const r=await addCustomerWishlistItem(product.id);setNotice(r.success?'Saved to wishlist.':r.error||'Wishlist save not confirmed.');}
    catch {setNotice('Wishlist save not confirmed.');}
    finally {wishlistLock.current=false;setWishlistBusy(false);}
  }

  // ── Loading Skeleton State ──
  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 py-12 px-4 flex flex-col items-center justify-center">
        <div className="w-12 h-12 border-4 border-purple-600 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-slate-600 text-sm font-semibold">Loading product details...</p>
      </div>
    );
  }

  // ── Product Not Found State ──
  if (!base || base.id !== productId) {
    return (
      <div className="min-h-screen bg-stone-50 py-16 px-4 text-center">
        <div className="max-w-md mx-auto bg-white p-8 rounded-2xl border border-slate-200 shadow-sm">
          <h2 className="text-xl font-bold text-slate-800 mb-2">{error ? 'Product unavailable' : 'Product Not Found'}</h2>
          <p className="text-slate-500 text-xs mb-6">{error || 'This item is not available in the public catalogue.'}</p>
          <Link
            href="/products"
            className="inline-block bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs px-6 py-2.5 rounded-full transition"
          >
            Back to Products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Breadcrumb Navigation */}
        <nav className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
          <Link href="/" className="hover:text-purple-600 transition">Home</Link>
          <span>/</span>
          <Link href="/products" className="hover:text-purple-600 transition">Products</Link>
          <span>/</span>
          <span className="text-slate-900 font-medium truncate max-w-xs">{product.title}</span>
        </nav>

        {/* Product Layout Grid */}
        <div className="bg-white rounded-lg border border-stone-200 p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-8 shadow-sm">
          
          {/* Gallery Section */}
          <div className="min-w-0 space-y-4">
            <div className="aspect-square bg-slate-100 rounded-2xl overflow-hidden border border-slate-200/60 relative">
              {hero && failedImage !== hero ? (
                <button type="button" onClick={() => setZoom(v => !v)} aria-label={zoom ? 'Zoom out' : 'Zoom image'} aria-pressed={zoom} className="w-full h-full overflow-hidden cursor-zoom-in">
                  <CritipickImage width={800} height={800} unoptimized loading="eager" src={hero} alt={product.title} onError={() => setFailedImage(hero)} className={`w-full h-full object-contain transition-transform ${zoom ? 'scale-150' : ''}`} />
                </button>
              ) : <div className="h-full flex items-center justify-center text-sm text-slate-500">Image unavailable</div>}

            </div>

            {/* Thumbnails */}
            {gallery.length >= (options.length ? 1 : 2) && (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {gallery.map((img, idx) => (
                  <button
                    key={idx}
                    aria-label={`Show product image ${idx + 1}`} aria-pressed={selectedImage === idx}
                    onClick={() => { setSelectedImage(idx); setZoom(false); }}
                    className={`w-20 h-20 rounded-xl overflow-hidden border-2 shrink-0 transition ${
                      selectedImage === idx ? 'border-purple-600 ring-2 ring-purple-100' : 'border-slate-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <CritipickImage width={80} height={80} unoptimized loading="eager" src={img} alt={`thumbnail-${idx}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details Section */}
          <div className="flex flex-col justify-between space-y-6">
            <div className="min-w-0 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-purple-600 bg-purple-50 px-3 py-1 rounded-md">
                  {product.category || 'Product'}
                </span>
                {product.inStock && (
                  <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-md flex items-center gap-1">
                    <FiCheck /> In Stock
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
                {product.title}
              </h1>

              <p className="text-xs text-slate-500">{product.status}</p>

              {product.seller && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>Sold by:</span>
                  <span className="font-semibold break-words">
                    {product.seller.name}
                  </span>
                  {product.seller.slug && (
                    <Link
                      href={'/store/' + product.seller.slug}
                      className="font-semibold text-purple-700 hover:underline"
                    >
                      Visit Store →
                    </Link>
                  )}
                </div>
              )}

               {options.length>0 && (
                <div>
                  <p aria-live="polite" className="text-sm font-semibold mb-3">{product.label} · {product.sku}</p>
                  <div className="flex gap-2 flex-wrap">
                    {options.map(item=>(
                      <button key={item.id} type="button" aria-pressed={item.id===product.id}

                        onClick={()=>{choose(item);setSelectedImage(-1);setQuantity(1);setFailedImage(null);setNotice('');setZoom(false);}}
                        className="border rounded-lg p-2 text-xs max-w-32 break-words aria-pressed:ring-2 aria-pressed:ring-purple-600 disabled:opacity-50">
                        <CritipickImage width={48} height={48} unoptimized src={item.image} alt="" className="mx-auto object-contain h-12" />
                        {item.label}{!item.inStock?' · Sold out':''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* Price */}
              <div className="flex items-baseline gap-3 pt-2">
                <span className="text-3xl font-extrabold text-slate-900">
                  {productPrice(product.price, product.currency)}
                </span>
                {product.originalPrice && (
                  <span className="text-base text-slate-400 line-through">
                    {productPrice(product.originalPrice, product.currency)}
                  </span>
                )}
              </div>

              <div className="space-y-4 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-4">
                {(product.description || 'Description unavailable.').trim()
                  .split(/\r?\n(?:[ \t]*\r?\n)+/).filter(Boolean).map((block, index) => {
                    const [first, ...lines] = block.split(/\r?\n/);
                    const heading = /^[A-Z][A-Z0-9 &'’/–-]{2,79}$/.test(first.trim())
                      || /^(How to use|Box contents|Ingredients|Warnings|Storage|Frequently asked questions|اکثر پوچھے گئے سوالات اور استعمال)$/i.test(first.trim());

                    return (
                      <div key={index} className="space-y-1.5">
                        {heading && (
                          <h2 dir="auto" className="text-base font-semibold text-slate-900">
                            {first}
                          </h2>
                        )}

                        {(!heading || lines.length > 0) && (
                          <p dir="auto" className="whitespace-pre-line break-words">
                            {heading ? lines.join('\n') : block}
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>

              {/* Quantity Selection */}
              <div className="pt-2">
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wide block mb-2">
                  Quantity
                </label>
                <div className="flex items-center gap-4">
                  <div className="flex items-center border border-slate-200 rounded-xl bg-stone-50">
                    <button
                      aria-label="Decrease quantity" onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="p-2.5 text-slate-600 hover:text-purple-600 transition"
                    >
                      <FiMinus className="w-4 h-4" />
                    </button>
                    <span className="px-4 text-sm font-semibold text-slate-900">{quantity}</span>
                    <button
                      aria-label="Increase quantity" onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))} disabled={quantity >= MAX_QUANTITY || product.inStock !== true}
                      className="p-2.5 text-slate-600 hover:text-purple-600 transition"
                    >
                      <FiPlus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="grid grid-cols-1 gap-3">
                <button type="button" onClick={()=>handleAddToCart()} disabled={!isHydrated || product.inStock !== true} className="w-full py-3.5 px-4 rounded-xl font-semibold flex items-center justify-center gap-2 shadow-md bg-purple-800 text-white disabled:opacity-50">
                  <FiShoppingBag className="w-5 h-5" /> Add to Cart
                </button>
                {options.length>0 && <button type="button" disabled={!isHydrated||!product.inStock}
                  onClick={()=>handleAddToCart(true)} className="w-full rounded-xl border border-purple-800 text-purple-800 py-3 disabled:opacity-50">Buy now · Review cart</button>}
                {role==='customer'&&<button type="button" onClick={handleWishlist} disabled={wishlistBusy} className="w-full py-3 border border-purple-200 rounded-xl text-purple-700 font-semibold disabled:opacity-50">Save to Wishlist</button>}

              </div>

              {notice && <p role="status" className="text-xs text-slate-600">{notice}</p>}

              {/* Policy information */}
              <div className="grid grid-cols-3 gap-2 pt-4 border-t border-slate-100 text-center">
                <div className="p-2 rounded-xl bg-slate-50 text-slate-600 flex flex-col items-center gap-1 text-[11px] font-medium">
                  <FiTruck className="w-4 h-4 text-purple-600" /> <Link href="/shipping-policy">Shipping policy</Link>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 text-slate-600 flex flex-col items-center gap-1 text-[11px] font-medium">
                  <FiRotateCcw className="w-4 h-4 text-purple-600" /> <Link href="/return-policy">Return policy</Link>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 text-slate-600 flex flex-col items-center gap-1 text-[11px] font-medium">
                  <FiShield className="w-4 h-4 text-purple-600" /> <Link href="/payment-security">Payment security</Link>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
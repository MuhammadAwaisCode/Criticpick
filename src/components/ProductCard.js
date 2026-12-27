'use client';
import CritipickImage from 'next/image';

import { useState } from 'react';
import Link from 'next/link';
import { productPrice, safeProductImage } from '@/lib/storefront-navigation';

import Rating from './Rating';
import { FiHeart } from 'react-icons/fi';
import { useUser } from '@/context/UserContext';
import { addCustomerWishlistItem } from '@/actions/customerActions';

function Wishlist({ id }) {
  const { role, loading } = useUser();
  const [state, setState] = useState('idle');
  const style = 'grid h-8 w-8 place-items-center rounded-lg bg-white text-lg text-purple-800 shadow-md hover:bg-purple-50';
  if (loading) return null;
  if (role === 'guest') return (
    <Link href="/signin/customer" aria-label="Sign in to save to wishlist" className={style}>
      <FiHeart aria-hidden="true" />
    </Link>
  );
  if (role !== 'customer') return null;

  async function save() {
    if (state === 'saving' || state === 'saved') return;
    setState('saving');
    try {
      const result = await addCustomerWishlistItem(id);
      setState(result?.success === true ? 'saved' : 'error');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="relative">
      <button type="button" className={style} onClick={save}
        disabled={state === 'saving' || state === 'saved'}
        aria-label={state === 'saved' ? 'Saved to wishlist' : 'Save to wishlist'}>
        <FiHeart aria-hidden="true" fill={state === 'saved' ? 'currentColor' : 'none'} />
      </button>
      <span role="status" className={state === 'error'
        ? 'absolute right-0 top-9 w-28 rounded bg-white p-1 text-xs text-red-700 shadow' : 'sr-only'}>
        {state === 'error' ? 'Save unconfirmed. Retry.' : state === 'saved' ? 'Saved to wishlist' : ''}
      </span>
    </div>
  );
}

export default function ProductCard({ product, compact = false }) {
  const [failedImage, setFailedImage] = useState(null);
  const image = safeProductImage(product.image, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const price = productPrice(product.price, product.currency);
  const productHref = `/products/${encodeURIComponent(String(product.id))}`;
  const original = productPrice(product.originalPrice, product.currency);
  const hasDiscount = price !== 'Price unavailable' && original !== 'Price unavailable' && Number(product.originalPrice) > Number(product.price);
  const discount = hasDiscount ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
  const stock = typeof product.inStock === 'boolean' ? product.inStock
    : product.status === 'In Stock' ? true : product.status === 'Out of Stock' ? false : null;
  const title = product.familyKey ? product.name.split(' / ')[0] : product.name;

  return (
    <article className={`product-card relative flex min-w-0 flex-col rounded-xl border border-stone-200 bg-white p-2.5 shadow-sm sm:p-3 ${compact ? 'w-[168px] shrink-0 snap-start sm:w-[212px]' : 'w-full'}`}>
      <div className="relative mb-2">
        <div className="absolute right-0 top-0 z-10">
          <Wishlist key={product.id} id={product.id} />
        </div>
        <Link href={productHref} className="block overflow-hidden pt-10" aria-label={product.name}>
          {discount > 0 && (
            <span className="absolute left-0 top-0 z-10 grid h-10 w-10 place-items-center rounded-full bg-yellow-300 text-xs font-extrabold text-black">
              -{discount}%
            </span>
          )}
          {image && failedImage !== image ? (
            <CritipickImage width={400} height={400} unoptimized src={image} alt={product.name}
              loading="lazy" decoding="async" onError={() => setFailedImage(image)}
              className="aspect-[6/5] h-auto w-full object-contain scale-150 relative z-0" />
          ) : (
            <div className="grid aspect-[6/5] place-items-center text-xs text-slate-500">Image unavailable</div>
          )}
        </Link>
      </div>
      {product.brand && <p className="truncate text-xs font-bold text-purple-700">{product.brand}</p>}
      <Link href={productHref} title={product.name}
        className="line-clamp-2 min-h-[2.5em] break-words text-sm font-extrabold leading-tight text-slate-950 hover:text-purple-800 sm:text-base">
        {title}
      </Link>
      <Rating productId={product.familyKey || product.id} />
      <div className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-2">
        {hasDiscount && <del className="text-xs font-semibold text-gray-500">{original}</del>}
        <strong className="text-base font-extrabold text-purple-800">{price}</strong>
      </div>
      <p className={`mb-2 mt-1 flex items-center gap-1 text-xs font-semibold ${stock === null ? 'text-gray-600' : stock ? 'text-green-700' : 'text-red-700'}`}>
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
        {stock === null ? 'Availability unverified' : stock ? 'In stock' : 'Out of stock'}
      </p>
      <Link href={productHref} className="w-full text-xs font-bold py-2 rounded-xl transition shadow-sm flex items-center justify-center gap-1 bg-purple-800 text-white hover:opacity-90">View Product</Link>
    </article>
  );
}

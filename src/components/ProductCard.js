'use client';
import CritipickImage from 'next/image';

import { useState } from 'react';
import Link from 'next/link';
import { productPrice, safeProductImage } from '@/lib/storefront-navigation';

// Cart and wishlist mutations remain disabled until their contracts are reviewed.
export default function ProductCard({ product, compact = false }) {
  const [failedImage, setFailedImage] = useState(null);
  const image = safeProductImage(product.image, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const price = productPrice(product.price, product.currency);
  const productHref = `/products/${encodeURIComponent(String(product.id))}`;
  const original = productPrice(product.originalPrice, product.currency);
  const hasDiscount = price !== 'Price unavailable' && original !== 'Price unavailable' && Number(product.originalPrice) > Number(product.price);
  const rating = product.rating;
  const reviewCount = product.reviewCount;
  const rated = typeof rating === 'number' && Number.isFinite(rating) && rating >= 0 && rating <= 5 && Number.isInteger(reviewCount) && reviewCount > 0;
  return (
    <div className={`product-card relative bg-white rounded-lg overflow-hidden border border-stone-200 shadow-sm max-w-full ${compact ? 'w-[140px] sm:w-[170px] shrink-0 snap-start' : 'w-full'}`}>
      {hasDiscount && <span className="absolute top-2 left-2 z-10 text-white text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500">-{Math.round((1 - Number(product.price) / Number(product.originalPrice)) * 100)}%</span>}
      <Link href={productHref} className="block">
        {image && failedImage !== image ? <CritipickImage width={400} height={400} unoptimized src={image} alt={product.name} loading="lazy" decoding="async" onError={() => setFailedImage(image)} className={`w-full object-cover ${compact ? 'h-[100px] sm:h-[130px]' : 'h-[120px] sm:h-[140px] md:h-[160px]'}`} /> : <div className={`bg-purple-50 flex items-center justify-center text-xs text-gray-500 ${compact ? 'h-[100px] sm:h-[130px]' : 'h-[120px] sm:h-[140px] md:h-[160px]'}`}>Image unavailable</div>}
        <div className="p-2.5 sm:p-3 pb-0">
          {product.brand && <p className="text-[10px] text-purple-500 font-bold uppercase mb-0.5 truncate">{product.brand}</p>}
          <p className="text-xs sm:text-sm font-bold text-gray-800 leading-snug mb-1.5 line-clamp-2 min-h-[2.2em] break-words">{product.name}</p>
          {rated ? <p className="text-[10px] text-gray-600 mb-1.5"><span aria-hidden="true" className="text-yellow-500">{Array.from({ length: 5 }, (_, i) => i < Math.round(rating) ? '★' : '☆').join('')}</span> {rating.toFixed(1)} ({reviewCount.toLocaleString()})</p> : null}
        </div>
      </Link>
      <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3">
        <div className="flex items-center flex-wrap gap-1 mb-2"><span className="text-stone-900 font-extrabold text-sm">{price}</span>{hasDiscount && <span className="text-gray-400 text-[10px] line-through">{original}</span>}</div>
        <p className="text-[10px] text-gray-600 mb-2">{product.status === 'In Stock' || product.status === 'Out of Stock' ? product.status : 'Availability unverified'}</p>
        <Link href={productHref} className="w-full text-xs font-bold py-2 rounded-xl transition shadow-sm flex items-center justify-center gap-1 bg-purple-800 text-white hover:opacity-90">View Product</Link>
      </div>
    </div>
  );
}

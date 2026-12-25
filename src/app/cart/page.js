'use client';
import CritipickImage from 'next/image';

import { useState } from 'react';
import Link from 'next/link';
import { FiTrash2, FiMinus, FiPlus, FiArrowLeft, FiShield, FiTruck, FiShoppingBag } from 'react-icons/fi';
import { HiOutlineShoppingBag } from 'react-icons/hi2';
import { useCart } from '@/context/CartContext';
import { useUser } from '@/context/UserContext';
import { MAX_QUANTITY } from '@/lib/cart-draft';
import { productPrice } from '@/lib/storefront-navigation';
import CartDraftSummary from '@/components/CartDraftSummary';

export default function CartPage() {
  const { cartItems, updateQuantity, removeFromCart, cartCount, totalsByCurrency, isHydrated } = useCart();
  const { loading } = useUser();
  const [notice, setNotice] = useState('');

  function mutate(action) {
    const result = action();
    setNotice(!result?.success ? result?.error || 'Cart change failed.' : result.persisted === false ? 'Cart updated for this session only; browser storage is unavailable.' : '');
  }

  return (
    <div className="min-h-screen bg-stone-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-3">
            <FiShoppingBag className="text-purple-600" /> Shopping Cart
            <span className="text-sm font-medium text-slate-500 bg-slate-100 px-3 py-1 rounded-full">{isHydrated ? `${cartCount} items` : '—'}</span>
          </h1>
        </div>
        {notice && <p role="status" className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">{notice}</p>}
        {!isHydrated ? (
          <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-sm text-slate-600">{loading ? 'Checking your cart session…' : 'Cart unavailable for this account or while session verification completes.'}</div>
        ) : cartItems.length === 0 ? (
          <div className="bg-white rounded-lg border border-stone-200 p-6 sm:p-10 text-center max-w-md mx-auto shadow-sm">
            <div className="w-20 h-20 bg-purple-50 text-purple-600 rounded-full flex items-center justify-center mx-auto mb-4"><HiOutlineShoppingBag className="w-10 h-10" /></div>
            <h2 className="text-xl font-bold text-slate-800 mb-2">Your cart is empty</h2>
            <p className="text-slate-500 text-sm mb-6">Looks like you haven&apos;t added any products to your cart yet.</p>
            <Link href="/products" className="inline-flex items-center gap-2 bg-purple-800 text-white font-medium px-6 py-3 rounded-xl hover:opacity-95 transition shadow-sm"><FiArrowLeft /> Start Shopping</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
            <div className="min-w-0 lg:col-span-2 space-y-4">
              {cartItems.map(item => (
                <div key={item.id} className="bg-white rounded-lg border border-stone-200 p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 transition hover:border-purple-200 shadow-sm">
                  <div className="flex items-center gap-4 w-full sm:w-auto min-w-0">
                    {item.image ? <CritipickImage width={96} height={96} unoptimized src={item.image} alt={item.name} loading="lazy" className="w-20 h-20 sm:w-24 sm:h-24 object-cover rounded-xl bg-slate-100 border border-slate-100 shrink-0" /> : <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-slate-100 flex items-center justify-center shrink-0" aria-label="Image unavailable"><FiShoppingBag className="text-slate-400" /></div>}
                    <div className="flex-1 min-w-0">
                      <Link href={`/products/${encodeURIComponent(item.id)}`} className="font-semibold text-slate-800 text-base mt-1 line-clamp-1 hover:text-purple-600">{item.name}</Link>
                      <p className="text-sm font-bold text-slate-900 mt-1">{productPrice(item.price,item.currency)}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between w-full sm:w-auto sm:space-x-6 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                    <div className="flex items-center border border-slate-200 rounded-xl bg-stone-50">
                      <button type="button" aria-label={`Decrease quantity of ${item.name}`} disabled={item.quantity <= 1} onClick={() => mutate(() => updateQuantity(item.id,item.quantity-1))} className="p-2 text-slate-600 hover:text-purple-600 transition disabled:opacity-40"><FiMinus className="w-3.5 h-3.5" /></button>
                      <span className="px-3 text-sm font-semibold text-slate-800">{item.quantity}</span>
                      <button type="button" aria-label={`Increase quantity of ${item.name}`} disabled={item.quantity >= MAX_QUANTITY} onClick={() => mutate(() => updateQuantity(item.id,item.quantity+1))} className="p-2 text-slate-600 hover:text-purple-600 transition disabled:opacity-40"><FiPlus className="w-3.5 h-3.5" /></button>
                    </div>
                    <div className="text-right flex items-center gap-4 sm:flex-col sm:items-end sm:gap-1">
                      <p className="text-sm font-bold text-slate-900">{productPrice(item.price*item.quantity,item.currency)}</p>
                      <button type="button" onClick={() => mutate(() => removeFromCart(item.id))} className="text-slate-400 hover:text-red-500 p-1 transition" aria-label={`Remove ${item.name}`} title="Remove item"><FiTrash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-lg border border-stone-200 p-6 h-fit lg:sticky lg:top-6 shadow-sm space-y-6">
              <h2 className="text-lg font-bold text-slate-900 pb-3 border-b border-slate-100">Order Summary</h2>
              <CartDraftSummary totalsByCurrency={totalsByCurrency} />
              <Link href="/checkout" className="w-full block text-center bg-purple-800 hover:bg-purple-900 text-white font-semibold py-3.5 px-4 rounded-xl shadow-md transition">Review Checkout</Link>
              <div className="pt-2 space-y-2 border-t border-slate-100">
                <div className="flex items-center gap-2 text-xs text-slate-500"><FiTruck className="text-purple-600 w-4 h-4" /> Delivery options checked at checkout</div>
                <div className="flex items-center gap-2 text-xs text-slate-500"><FiShield className="text-emerald-600 w-4 h-4" /> Order placement requires server verification</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

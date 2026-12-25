'use client';
import CritipickImage from 'next/image';

import Link from 'next/link';
import { FiArrowLeft, FiLock, FiShoppingBag } from 'react-icons/fi';
import { useCart } from '@/context/CartContext';
import { useUser } from '@/context/UserContext';
import { productPrice } from '@/lib/storefront-navigation';
import CartDraftSummary from '@/components/CartDraftSummary';
import CheckoutForm from './CheckoutForm';

export default function CheckoutPage() {
  const { cartItems, totalsByCurrency, isHydrated } = useCart();
  const { loading, user, role } = useUser();

  return (
    <div className="min-h-screen bg-stone-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/cart" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-purple-600 transition"><FiArrowLeft /> Back to Cart</Link>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500"><FiLock /> Checkout</div>
        </div>
        {!isHydrated ? (
          <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-sm text-slate-600">{loading ? 'Checking your cart session…' : 'Cart session unavailable.'}</div>
        ) : role !== 'customer' || !user?.id ? (
          <div className="bg-white rounded-lg border p-8 text-center"><p>Sign in as a customer to check out.</p><Link href="/signin/customer" className="text-purple-700 underline">Customer sign in</Link></div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
            <div className="lg:col-span-2"><CheckoutForm key={user.id} customerId={user.id} cartItems={cartItems}/></div>
            <div className="space-y-6">
              <div className="bg-white rounded-lg border border-stone-200 p-6 shadow-sm space-y-6 lg:sticky lg:top-6">
                <h2 className="text-lg font-bold text-slate-900 pb-3 border-b border-slate-100">Order Summary</h2>
                <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                  {cartItems.map(item => <div key={item.id} className="flex items-center gap-3">
                    {item.image ? <CritipickImage width={48} height={48} unoptimized src={item.image} alt={item.name} loading="lazy" className="w-12 h-12 object-cover rounded-lg border" /> : <div className="w-12 h-12 bg-slate-100 rounded-lg flex items-center justify-center shrink-0" aria-label="Image unavailable"><FiShoppingBag className="text-slate-400" /></div>}
                    <div className="flex-1 min-w-0"><p className="text-xs font-semibold text-slate-800 truncate">{item.name}</p><p className="text-xs text-slate-500">Qty: {item.quantity}</p></div>
                    <p className="text-xs font-bold text-slate-900">{productPrice(item.price*item.quantity,item.currency)}</p>
                  </div>)}
                </div>
                <CartDraftSummary totalsByCurrency={totalsByCurrency} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

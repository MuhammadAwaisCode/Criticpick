'use client';

import { useCart } from '@/context/CartContext';
import React from 'react';
import { FiTrash2, FiShoppingCart } from 'react-icons/fi';
import { removeCustomerWishlistItem, getCustomerWishlistProduct } from '@/actions/customerActions';
import { formatAmount, useCustomerSection } from '@/lib/customer-portal';

export default function WishlistPage() {
  const { addOwnedWishlistProduct } = useCart();
  const { rows: wishlist, setRows: setWishlist, loading, loadError, feedback, busy, runMutation } = useCustomerSection('wishlist');
  const handleRemoveFromWishlist = id => runMutation(() => removeCustomerWishlistItem(id), () => setWishlist(prev => prev.filter(w => w.id !== id)), 'Removed from wishlist.');
  const handleAddToCart = productId => runMutation(async () => {
    const result = await getCustomerWishlistProduct(productId);
    return result.success ? addOwnedWishlistProduct(result.customerId, result.product) : result;
  }, null, 'Product added to your local cart. Price and stock will be checked at checkout.');
  if (loading) return <p role="status">Loading wishlist...</p>;
  if (loadError || wishlist === null) return <p role="alert">{loadError || 'Unable to load wishlist.'}</p>;
  return (
    <div className="animate-fade-in">
      {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-red-600" : "text-green-700"}>{feedback.message}</p>}
      {wishlist === null ? <p role="alert">Unable to load wishlist.</p> : wishlist.length === 0 ? (
        <div className="text-center py-20 text-slate-400">
          <p className="text-lg font-semibold">Your wishlist is empty.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {wishlist.map((item) => (
            <div key={item.id} className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all group">
              <div className="h-48 bg-slate-100 relative">
                <div className="w-full h-full flex items-center justify-center text-slate-300 font-medium">Image unavailable</div>
                <button 
                  aria-label={`Remove ${item.name} from wishlist`} disabled={busy}
                  onClick={() => handleRemoveFromWishlist(item.id)}
                  className="absolute top-3 right-3 p-2 bg-white rounded-full text-slate-400 hover:text-red-500 shadow-sm opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all"
                >
                  <FiTrash2 size={18} />
                </button>
              </div>
              <div className="p-3 sm:p-5">
                <h3 className="font-bold text-slate-900 text-lg line-clamp-1">{item.name}</h3>
                <p className="text-green-700 font-bold mt-1">{formatAmount(item.price)}</p>
                <button 
                  disabled={busy || !item.inStock}
                  onClick={() => handleAddToCart(item.productId)}
                  className={`mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-sm transition-colors ${
                    item.inStock ? 'bg-purple-800 text-white hover:bg-purple-900' : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <FiShoppingCart /> {item.inStock ? 'Add to Cart' : 'Out of Stock'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

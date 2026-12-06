'use client';

import { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useUser } from './UserContext';
import { cartScope, restoreCart, addDraft, validQuantity, draftTotals } from '@/lib/cart-draft';

const CartContext = createContext(undefined);
const storageKey = scope => `critipick_cart_v2:${scope}`;
const unavailable = () => ({ success:false, error:'Cart is not ready.' });

export function CartProvider({ children }) {
  const { user, role, loading } = useUser();
  const scope = cartScope(user, role, loading);
  const [snapshot, setSnapshot] = useState({ scope:null, items:[] });
  const current = useRef(snapshot);
  useEffect(() => {
    let items = [];
    if (scope) { try { items = restoreCart(localStorage.getItem(storageKey(scope))); } catch {} }
    const next = { scope, items };
    current.current = next;
    setSnapshot(next);
  }, [scope]);
  const isHydrated = Boolean(scope && snapshot.scope === scope);
  const cartItems = useMemo(() => isHydrated ? snapshot.items : [], [isHydrated,snapshot]);
  const commit = useCallback(items => {
    if (!scope || current.current.scope !== scope) return unavailable();
    const next = { scope, items };
    let persisted = true;
    try { localStorage.setItem(storageKey(scope), JSON.stringify(items)); } catch { persisted = false; }
    current.current = next; setSnapshot(next);
    return { success:true, persisted };
  }, [scope]);
  const addToCart = useCallback((product, quantity = 1) => {
    if (!scope || current.current.scope !== scope) return unavailable();
    const result = addDraft(current.current.items,product,quantity);
    return result.success ? commit(result.items) : result;
  }, [scope,commit]);
  const addOwnedWishlistProduct = useCallback((customerId, product) => {
    if (scope !== `customer:${customerId}` || current.current.scope !== scope) return unavailable();
    return addToCart(product, 1);
  }, [scope,addToCart]);
  const removeFromCart = useCallback(id => commit(current.current.items.filter(item => item.id !== id)), [commit]);
  const updateQuantity = useCallback((id,quantity) => validQuantity(quantity) && current.current.items.some(item => item.id === id)
    ? commit(current.current.items.map(item => item.id === id ? { ...item, quantity } : item))
    : { success:false, error:'Invalid item or quantity.' }, [commit]);
  const clearCart = useCallback(() => commit([]), [commit]);
  const cartCount = useMemo(() => cartItems.reduce((n,item) => n+item.quantity,0), [cartItems]);
  const { totals, cartTotal } = useMemo(() => draftTotals(cartItems), [cartItems]);
  const value = useMemo(() => ({ cartItems, addToCart, addOwnedWishlistProduct, removeFromCart, updateQuantity, clearCart, cartCount, cartTotal, totalsByCurrency:totals, isHydrated, isLocalDraft:true }), [cartItems,addToCart,addOwnedWishlistProduct,removeFromCart,updateQuantity,clearCart,cartCount,cartTotal,totals,isHydrated]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used within a CartProvider');
  return context;
}

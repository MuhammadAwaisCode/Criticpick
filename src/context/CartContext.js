'use client';

import { createContext, useContext, useCallback, useMemo, useSyncExternalStore } from 'react';
import { useUser } from './UserContext';
import { cartScope, restoreCart, addDraft, validQuantity, draftTotals } from '@/lib/cart-draft';

const CartContext = createContext(undefined);
const storageKey = scope => `critipick_cart_v2:${scope}`;
const unavailable = () => ({ success:false, error:'Cart is not ready.' });

const empty = { scope:null, items:[] };
const serverSnapshot = () => empty;

function createCartStore(scope) {
  let snapshot = empty;
  const listeners = new Set();

  return {
    subscribe(listener) {
      listeners.add(listener);

      if (scope && snapshot === empty) {
        let items = [];

        try {
          items = restoreCart(
            localStorage.getItem(storageKey(scope))
          );
        } catch {}

        snapshot = { scope, items };
      }

      return () => {
        listeners.delete(listener);
      };
    },

    read: () => snapshot,

    active: () => Boolean(
      scope &&
      listeners.size &&
      snapshot.scope === scope
    ),

    publish(next) {
      snapshot = next;
      listeners.forEach(listener => listener());
    }
  };
}

export function CartProvider({ children }) {
  const { user, role, loading } = useUser();
  const scope = cartScope(user, role, loading);
  const store = useMemo(
    () => createCartStore(scope),
    [scope]
  );

  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.read,
    serverSnapshot
  );
  const isHydrated = Boolean(scope && snapshot.scope === scope);
  const cartItems = useMemo(() => isHydrated ? snapshot.items : [], [isHydrated,snapshot]);
  const commit = useCallback(items => {
    if (!scope || !store.active()) return unavailable();
    const next = { scope, items };
    let persisted = true;
    try { localStorage.setItem(storageKey(scope), JSON.stringify(items)); } catch { persisted = false; }
    store.publish(next);
    return { success:true, persisted };
  }, [scope,store]);
  const addToCart = useCallback((product, quantity = 1) => {
    if (!scope || !store.active()) return unavailable();
    const result = addDraft(store.read().items,product,quantity);
    return result.success ? commit(result.items) : result;
  }, [scope,commit,store]);
  const addOwnedWishlistProduct = useCallback((customerId, product) => {
    if (scope !== `customer:${customerId}` || !store.active()) return unavailable();
    return addToCart(product, 1);
  }, [scope,addToCart,store]);
  const removeFromCart = useCallback(id => commit(store.read().items.filter(item => item.id !== id)), [commit,store]);
  const updateQuantity = useCallback((id,quantity) => validQuantity(quantity) && store.read().items.some(item => item.id === id)
    ? commit(store.read().items.map(item => item.id === id ? { ...item, quantity } : item))
    : { success:false, error:'Invalid item or quantity.' }, [commit,store]);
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

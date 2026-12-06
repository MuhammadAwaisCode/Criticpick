'use client';

import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';

const VendorDataContext = createContext(null);

export const statusFlow = ['Pending', 'Processing', 'Dispatched', 'Shipped'];
export const statusColor = {
  Pending: 'bg-yellow-100 text-yellow-700',
  Processing: 'bg-blue-100 text-blue-600',
  Dispatched: 'bg-purple-100 text-purple-600',
  Shipped: 'bg-green-100 text-green-600'
};
export const titles = {
  overview: 'Seller Overview', engine: 'Product Engine',
  orders: 'Order Pipeline', inventory: 'Inventory Matrix'
};

export const fmt = (value, currency) => {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && !value.trim()) || !Number.isFinite(Number(value))) return '—';
  if (!['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'CAD', 'AUD', 'RUB'].includes(currency)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(value));
};

export const stockBadge = (stock) => {
  if (!Number.isSafeInteger(stock) || stock < 0) return { label: 'Unavailable', color: 'bg-slate-100 text-slate-600' };
  if (stock === 0) return { label: 'Out of Stock', color: 'bg-red-100 text-red-600' };
  if (stock <= 10) return { label: 'Low Stock', color: 'bg-yellow-100 text-yellow-700' };
  return { label: 'In Stock', color: 'bg-green-100 text-green-600' };
};

export function VendorDataProvider({ children }) {
  // No synthetic records. Until ownership and persistence are verified, data is unavailable.
  const [inventory] = useState([]);
  const [orders] = useState([]);
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Set());
  const nextId = useRef(0);

  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    timers.current.clear();
  }, []);

  const triggerToast = useCallback((message, type = 'info') => {
    const id = ++nextId.current;
    setToasts(prev => [...prev, { id, message, type }]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
    timers.current.add(timer);
  }, []);

  const unavailable = useCallback((error) => {
    triggerToast(error, 'error');
    return { success: false, error };
  }, [triggerToast]);

  const handleUpdateOrderStatus = useCallback(() =>
    unavailable('Order updates require verified vendor ownership and fulfillment integration.'), [unavailable]);
  const handleAdjustInventoryStock = useCallback(() =>
    unavailable('Stock adjustments require verified inventory ownership and atomic persistence.'), [unavailable]);
  const publishProduct = useCallback(() =>
    unavailable('Product publishing requires secure product, variant and inventory persistence.'), [unavailable]);

  const value = useMemo(() => ({
    inventory, orders, toasts, inventoryAvailable: false, ordersAvailable: false,
    triggerToast, showToast: triggerToast, handleUpdateOrderStatus, handleAdjustInventoryStock, publishProduct
  }), [inventory, orders, toasts, triggerToast, handleUpdateOrderStatus, handleAdjustInventoryStock, publishProduct]);

  return <VendorDataContext.Provider value={value}>{children}</VendorDataContext.Provider>;
}

export function useVendorData() {
  const ctx = useContext(VendorDataContext);
  if (!ctx) throw new Error('useVendorData() must be called within a <VendorDataProvider>');
  return ctx;
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchCustomerSection } from '@/actions/customerActions';

export const MILESTONES = ['Order Placed', 'Shipped', 'Customs Clearance', 'Out for Delivery', 'Delivered'];
const formatDate = (iso) => iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : 'Unavailable';
const safeCourierUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
};
export const formatAmount = (value, currency) => value != null && String(value).trim() && Number.isFinite(Number(value))
  ? `${/^[A-Z]{3}$/.test(currency || "") ? currency + " " : ""}${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${/^[A-Z]{3}$/.test(currency || "") ? "" : " (currency unverified)"}` : 'Unavailable';
const trackingStep = (order) => {
  const step = Number(order.current_step);
  const status = String(order.status || '').trim().toLowerCase();
  if (['cancelled', 'canceled', 'returned', 'refunded', 'failed', 'disputed'].includes(status)) return 0;
  if (!Number.isInteger(step) || step < 1 || step > MILESTONES.length) return 0;
  if (step === MILESTONES.length && status !== 'delivered') return 0;
  return step;
};

export const mapOrder = o => {
  const domestic = o.payment_method === 'cod'
    && o.destination_country === 'PK';

  const step = trackingStep(o);

  return ({
    currency: o.currency,
    domestic,
    milestones: domestic
      ? ['Order Placed', 'Shipped', 'Out for Delivery', 'Delivered']
      : MILESTONES,
  id: o.id, number: o.order_number || o.id,
  product: (o.order_items || []).map(it => `${it.product_name}${it.quantity > 1 ? ` x${it.quantity}` : ''}`).join(', '),
  total: o.total, tracking: o.tracking_number, courier: o.courier_name,
  courierUrl: safeCourierUrl(o.courier_url), currentStep: domestic && step >= 3 ? step - 1 : step,
  status: o.status, placedDate: formatDate(o.placed_at),
});
};
export const mapWishlist = w => ({ id: w.id, productId: w.product_id,
  name: w.products?.name || 'Product unavailable', price: w.products?.price,
  inStock: w.products?.in_stock === true });
export const mapAddress = a => ({ id: a.id, name: a.name, countryLabel: a.country_label,
  street: a.street, city: a.city, state: a.state, postal: a.postal, phone: a.phone, isDefault: a.is_default === true });

const mappers = { orders: mapOrder, wishlist: mapWishlist, addresses: mapAddress };

export function useCustomerSection(section) {
  const [rows, setRows] = useState(null);
  const [currency, setCurrency] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const result = await fetchCustomerSection(section);
        if (cancelled) return;
        if (!result.success || !Array.isArray(result.rows)) {
          setLoadError(result.error || 'Unable to load this section.');
          return;
        }
        setRows(result.rows.map(mappers[section]));
        setCurrency(result.currency || '');
      } catch { if (!cancelled) setLoadError('Unable to load this section.'); }
      finally { if (!cancelled) setLoading(false); }
    }
    load();
    return () => { cancelled = true; };
  }, [section]);
  async function runMutation(action, onSuccess, message) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await action();
      if (!result.success) { setFeedback({ error: true, message: result.error || 'Unable to complete the request.' }); return; }
      onSuccess?.(result);
      if (message) setFeedback({ error: false, message });
    } catch { setFeedback({ error: true, message: 'Unable to complete the request.' }); }
    finally { lock.current = false; setBusy(false); }
  }
  return { rows, setRows, currency, setCurrency, loading, loadError, feedback, setFeedback, busy, runMutation };
}

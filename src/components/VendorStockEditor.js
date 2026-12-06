'use client';
import { useState, useEffect, useRef } from 'react';
import { getVendorInventory, saveVendorInventory } from '@/actions/vendorInventoryActions';
import { parseQuantity } from '@/lib/vendor-inventory-input';

export default function VendorStockEditor({ productId, onSaved }) {
  const [snapshot, setSnapshot] = useState(null);
  const [stock, setStock] = useState('');
  const [threshold, setThreshold] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  function apply(i) {
    setSnapshot(i); setStock(i.inventory_exists ? String(i.stock) : ''); setThreshold(i.inventory_exists ? String(i.low_stock_threshold) : '');
  }
  async function load() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage(''); setSnapshot(null);
    const g = generation.current;
    try {
      const r = await getVendorInventory(productId);
      if (g !== generation.current) return;
      if (r.success) apply(r.inventory); else setMessage(r.error);
    } catch { if (g === generation.current) setMessage('Inventory unavailable. Reload to retry.'); }
    finally { if (g === generation.current) { lock.current = false; setBusy(false); } }
  }
  useEffect(() => () => { generation.current++; lock.current = false; }, []);
  async function save() {
    if (lock.current || !snapshot) return;
    const s = parseQuantity(stock), t = parseQuantity(threshold);
    if (s === null || t === null || s < (snapshot.reserved_quantity ?? 0)) { setMessage('Enter whole nonnegative quantities. Total stock must cover reservations.'); return; }
    lock.current = true; setBusy(true); setMessage('');
    const g = generation.current;
    try {
      const r = await saveVendorInventory(productId, snapshot, s, t);
      if (g !== generation.current) return;
      if (r.success) { apply(r.inventory); onSaved?.(r.inventory); setMessage(r.changed ? 'Stock adjustment confirmed.' : 'Stock unchanged.'); }
      else { setSnapshot(null); setMessage(r.error); }
    } catch { if (g === generation.current) { setSnapshot(null); setMessage('Save not confirmed. Reload before retrying.'); } }
    finally { if (g === generation.current) { lock.current = false; setBusy(false); } }
  }
  return <div className="space-y-3 text-sm">
    <button type="button" onClick={load} disabled={busy} className="border rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50">{busy ? 'Working…' : snapshot ? 'Reload stock' : 'Load current stock'}</button>
    {snapshot && <>
      <p className="text-xs text-slate-600">{snapshot.inventory_exists ? `Reserved: ${snapshot.reserved_quantity} · Available: ${snapshot.available_quantity}` : 'No inventory record yet. Enter initial stock and low-stock threshold.'}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Total stock<input inputMode="numeric" value={stock} onChange={e => setStock(e.target.value)} disabled={busy} className="block w-full border rounded-lg p-2" /></label>
        <label className="text-xs">Low-stock threshold<input inputMode="numeric" value={threshold} onChange={e => setThreshold(e.target.value)} disabled={busy} className="block w-full border rounded-lg p-2" /></label>
      </div>
      <button type="button" onClick={save} disabled={busy} className="bg-purple-800 text-white rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50">Save stock</button>
    </>}
    {message && <p role="status" className="text-xs text-slate-700">{message}</p>}
  </div>;
}

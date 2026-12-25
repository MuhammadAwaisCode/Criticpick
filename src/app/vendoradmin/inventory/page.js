'use client';
import { useState, useRef, useEffect } from 'react';
import { listVendorInventory, listVendorStockHistory } from '@/actions/vendorInventoryActions';
import VendorStockEditor from '@/components/VendorStockEditor';

export default function InventoryMatrixPage() {
  const [products, setProducts] = useState(null);
  const [search, setSearch] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState(null);
  const request = useRef(0);
  const historyRequest = useRef(0);
  async function load(cursor = null, term = '') {
    const id = ++request.current;
    setBusy(true); setError(''); setSelected(null); setHistory(null); historyRequest.current++;
    try {
      const r = await listVendorInventory(cursor, term);
      if (id !== request.current) return;
      if (!r.success) { setProducts(null); setNext(null); setError(r.error); return; }
      setProducts(r.products); setNext(r.next); setActiveSearch(term);
    } catch { if (id === request.current) { setProducts(null); setNext(null); setError('Inventory could not be loaded.'); } }
    finally { if (id === request.current) setBusy(false); }
  }
  useEffect(() => {
    const id = ++request.current;

    async function initialize() {
      try {
        const r = await listVendorInventory(null, '');
        if (id !== request.current) return;

        if (!r.success) {
          setProducts(null);
          setNext(null);
          setError(r.error);
          return;
        }

        setProducts(r.products);
        setNext(r.next);
        setActiveSearch('');
      } catch {
        if (id === request.current) {
          setProducts(null);
          setNext(null);
          setError('Inventory could not be loaded.');
        }
      } finally {
        if (id === request.current) setBusy(false);
      }
    }

    initialize();

    return () => {
      request.current += 1;
      historyRequest.current += 1;
    };
  }, []);
  async function logs(productId) {
    const id = ++historyRequest.current; setHistory({ loading: true });
    try { const result = await listVendorStockHistory(productId); if (id === historyRequest.current) setHistory(result); }
    catch { if (id === historyRequest.current) setHistory({ success: false, error: 'History unavailable.' }); }
  }
  function select(product) { setSelected(product); setHistory(null); historyRequest.current++; }
  return <div className="p-4 sm:p-8 max-w-5xl mx-auto space-y-6">
    <h1 className="text-lg font-black text-slate-900">Inventory Matrix</h1>
    <p className="text-xs text-slate-600">PKR catalogue. Stock changes are recorded atomically. Available stock excludes reservations. List values are snapshots; reload after changes.</p>
    <form onSubmit={e => { e.preventDefault(); load(null, search); }} className="flex flex-wrap gap-2">
      <input aria-label="Search product titles" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder="Search product titles" className="border rounded-xl px-3 py-2 text-sm" />
      <button disabled={busy} className="border rounded-xl px-3 py-2 text-sm">Search / refresh</button>
    </form>
    {busy && <p role="status">Loading inventory…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!busy && products?.length === 0 && <p className="text-sm text-slate-500">No matching products.</p>}
    {!busy && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{products?.map(p => {
      const i = p.inventory;
      const status = !i.inventory_exists ? 'Not initialized' : i.available_quantity === 0 ? 'Out of stock' : i.available_quantity <= i.low_stock_threshold ? 'Low stock' : 'In stock';
      return <article key={p.id} className="bg-white border rounded-2xl p-4 space-y-2">
        <h2 className="font-bold text-sm break-words">{p.title}</h2><p className="text-xs text-slate-500 break-words">{p.sku || 'No SKU'} · {p.is_approved ? 'Approved' : 'Draft'}</p>
        <p className="text-xs font-semibold">{status}</p><p className="text-xs">Total: {i.stock ?? '—'} · Reserved: {i.reserved_quantity ?? '—'} · Available: {i.available_quantity}</p>
        <button type="button" onClick={() => select(p)} className="border rounded-lg px-3 py-2 text-xs">Manage stock</button>
      </article>;
    })}</div>}
    {!busy && products && <div className="flex gap-2"><button type="button" onClick={() => load(null, activeSearch)} className="border rounded-lg px-3 py-2 text-xs">First page</button><button type="button" disabled={!next} onClick={() => load(next, activeSearch)} className="border rounded-lg px-3 py-2 text-xs disabled:opacity-40">Next page</button></div>}
    {selected && <section className="bg-white border rounded-2xl p-4 space-y-3">
      <h2 className="font-bold">{selected.title}</h2>
      <VendorStockEditor key={selected.id} productId={selected.id} onSaved={inventory => { setProducts(old => old?.map(p => p.id === inventory.product_id ? { ...p, inventory } : p)); setHistory(null); historyRequest.current++; }} />
      <button type="button" onClick={() => logs(selected.id)} className="border rounded-lg px-3 py-2 text-xs">Load adjustment history</button>
      {history?.loading && <p role="status" className="text-xs">Loading history…</p>}
      {history?.success === false && <p role="alert" className="text-xs text-red-700">{history.error}</p>}
      {history?.success && <div className="space-y-2 text-xs"><p>Latest 50 manual stock adjustments (not order reservations).</p>{history.entries.length === 0 && <p>No adjustments found.</p>}{history.entries.map(row => <div key={row.id} className="border rounded-lg p-2"><p>{new Date(row.created_at).toLocaleString()}</p><p>Total: {row.old_stock ?? 'New'} → {row.new_stock}; reserved: {row.reserved_quantity}</p><p>Threshold: {row.old_low_stock_threshold ?? 'New'} → {row.new_low_stock_threshold}</p></div>)}</div>}
    </section>}
  </div>;
}

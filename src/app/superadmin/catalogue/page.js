'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { listCatalogueCategories, createCatalogueCategory } from '@/actions/vendorCatalogueActions';

export default function CatalogueAdministration() {
  const [categories, setCategories] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function load() {
    setCategories(await listCatalogueCategories());
  }
  useEffect(() => {
    let active = true;

    listCatalogueCategories()
      .then(result => { if (active) setCategories(result); })
      .catch(() => {
        if (active) setCategories({
          success:false,
          error:'Unable to load records.'
        });
      });

    return () => { active = false; };
  }, []);
  async function execute(operation, successMessage) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try { const result = await operation(); setMessage(result.success ? successMessage : result.error); await load(); }
    catch { setMessage('Operation not confirmed. Reload before retrying.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <main className="max-w-4xl mx-auto p-6 space-y-6">
    <Link href="/superadmin" className="underline text-sm">Back to administration</Link>
    <h1 className="text-xl font-bold">Catalogue administration</h1>
    <Link href="/superadmin/vendor-verification" className="inline-block rounded-lg bg-purple-800 px-4 py-2 text-white text-sm">Vendor verification centre</Link>
    <Link href="/superadmin/product-publication" className="inline-block rounded-lg bg-purple-800 px-4 py-2 text-white text-sm">Product publication centre</Link>
    <Link href="/superadmin/order-cases" className="inline-block rounded-lg bg-purple-800 px-4 py-2 text-white text-sm">Order case review</Link>
    {message && <p role="status" className="border rounded p-3 text-sm">{message}</p>}
    
    <section className="border rounded-xl p-4 space-y-3"><h2 className="font-bold">Create category</h2>
      {!categories ? <p>Loading…</p> : !categories.success ? <p role="alert">{categories.error}</p> : <form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); execute(() => createCatalogueCategory({name:String(data.get('name')),slug:String(data.get('slug')),parentId:data.get('parentId') || null}),'Category created.'); }}>
        <fieldset disabled={busy} className="space-y-3"><label className="block text-sm">Name<input name="name" required maxLength={100} className="block w-full border rounded p-2"/></label><label className="block text-sm">Slug<input name="slug" required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" className="block w-full border rounded p-2"/></label><label className="block text-sm">Parent category<select name="parentId" className="block w-full border rounded p-2"><option value="">None</option>{categories.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><button className="bg-slate-900 text-white rounded px-3 py-2" type="submit">Create category</button></fieldset>
        <p className="mt-3 text-sm">Active categories: {categories.categories.length}{categories.categories.length === 1000 ? ' (first 1,000)' : ''}</p>
      </form>}
    </section>
  </main>;
}

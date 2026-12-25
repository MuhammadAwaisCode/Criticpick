import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { validParcelContext } from '@/lib/postex-parcel-preparation.mjs';
import { savePackedParcel, saveCarrierDraft } from './parcel-actions';

export default async function PostexParcelPreparation({requestId,failed=false}) {
  let context=null;
  try {
    const db=await createClient();
    const {data,error}=await db.rpc('cp_admin_postex_parcel_context',{p_request:requestId});
    if (!error && validParcelContext(data,requestId)) context=data;
  } catch { /* No form is displayed without a database-authorized snapshot. */ }

  if (!context) return <section className="border rounded-lg p-4">
    <h2 className="font-semibold">Parcel preparation</h2>
    <p className="text-sm">Measurement configuration unavailable.</p>
  </section>;

  const m=context.measurement;
  const edit=context.canEdit && !context.bookingEnabled && (m?.revision??0)<2147483647;
  const configure=context.canConfigure && !context.bookingEnabled && context.policyRevision<2147483647;
  return <section className="border rounded-lg p-4 space-y-4">
    <h2 className="font-semibold">Parcel preparation</h2>
    {failed && <p role="alert" className="text-sm text-red-700">Changes were not saved. Reload and check the measurement, access or revision.</p>}
    <div className="space-y-2">
      <p className="text-sm">{m
        ? 'Saved packed weight: '+m.weightGrams+' g · Pieces: '+m.pieces
        : 'No physical parcel measurement saved.'}</p>
      {edit && <form action={savePackedParcel} className="space-y-3">
        <input type="hidden" name="request" value={requestId}/>
        <input type="hidden" name="revision" value={m?.revision??0}/>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-sm flex flex-col gap-1">Packed weight (grams)
            <input type="number" name="weightGrams" required min="1" max="2147483647" step="1" defaultValue={m?.weightGrams??''} className="border rounded px-3 py-2"/>
          </label>
          <label className="text-sm flex flex-col gap-1">Physical package pieces
            <input type="number" name="pieces" required min="1" max="99" step="1" defaultValue={m?.pieces??''} className="border rounded px-3 py-2"/>
          </label>
        </div>
        <p className="text-xs text-slate-600">Enter the actual packed parcel measurement, not the catalogue weight or ordered quantity.</p>
        <button className="rounded bg-gray-900 text-white px-4 py-2" type="submit">Save parcel measurements</button>
      </form>}
      {!edit && <p className="text-sm">Measurement editing is not available for this request.</p>}
    </div>
    <div className="border-t pt-3 space-y-2">
      <h3 className="font-semibold text-sm">Carrier parameters — draft</h3>
      <p className="text-sm">Weight unit: {context.weightUnit??'Not configured'} · Invoice division: {context.invoiceDivision??'Not configured'} · Revision: {context.policyRevision}</p>
      {configure && <form action={saveCarrierDraft} className="space-y-3">
        <input type="hidden" name="request" value={requestId}/>
        <input type="hidden" name="policyRevision" value={context.policyRevision}/>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-sm flex flex-col gap-1">Carrier weight unit
            <select name="weightUnit" required defaultValue={context.weightUnit??''} className="border rounded px-3 py-2">
              <option value="" disabled>Choose unit</option><option value="kg">Kilograms</option><option value="g">Grams</option>
            </select>
          </label>
          <label className="text-sm flex flex-col gap-1">Invoice division
            <select name="invoiceDivision" required defaultValue={context.invoiceDivision===null?'':String(context.invoiceDivision)} className="border rounded px-3 py-2">
              <option value="" disabled>Choose API value</option><option value="0">0</option><option value="1">1</option>
            </select>
          </label>
        </div>
        <button className="rounded bg-gray-900 text-white px-4 py-2" type="submit">Save carrier draft</button>
      </form>}
      <p className="text-xs text-slate-600">Draft settings do not confirm the merchant contract, enable booking or create a shipment.</p>
    </div>
  </section>;
}

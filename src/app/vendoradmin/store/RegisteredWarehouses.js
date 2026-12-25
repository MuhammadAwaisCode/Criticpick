'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { changeWarehouse, destinationMarkets, readWarehousePage, warehouseCountries, warehousePhone } from '@/lib/vendor-warehouses.mjs';

const contactFields = [['warehouse_name','Warehouse name',150],['contact_name','Contact person',150],['contact_phone','Contact phone',32]];
const addressFields = [['address_line_1','Physical address',255],['address_line_2','Address line 2',255],['city','City',100],['state','State / province',100],['postal_code','Postal code',20]];
const names = new Intl.DisplayNames(['en'],{type:'region'});
const control = 'block w-full mt-1 rounded-lg border p-2';
const button = 'rounded-lg border px-3 py-2 text-sm disabled:opacity-50';

export default function WarehouseManager({owner,settings=false}) {
  return (
    <WarehouseContent
      key={owner ?? 'unavailable'}
      owner={owner}
      settings={settings}
    />
  );
}

function WarehouseContent({owner,settings}) {
  const [client] = useState(createClient);
  const [page,setPage] = useState(null);
  const [offset,setOffset] = useState(0);
  const [reload,setReload] = useState(0);
  const [edit,setEdit] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [status,setStatus] = useState('');
  const pending = useRef(null);
  const [hasPendingRegistration, setHasPendingRegistration] = useState(false);
  const locked = useRef(false);
  useEffect(()=>{
    let current=true;
    readWarehousePage(client,owner,offset).then(data=>{if(current)setPage(data);})
      .catch(e=>{if(current)setError(e.message);});
    return ()=>{current=false;};
  },[client,owner,offset,reload]);
  function resetPage() {
    setPage(null);
    setEdit(null);
    setError('');
  }

  function refresh() {
    resetPage();
    setReload(x => x + 1);
  }

  function movePage(nextOffset) {
    if (locked.current) return;
    resetPage();
    setOffset(nextOffset);
  }
  async function submit(op,id,values={},form=null){
    if(locked.current||!page)return;
    locked.current=true;setBusy(true);setError('');setStatus('');
    try{
      if(op==='register'){
        const signature=JSON.stringify(values);
        if(pending.current && pending.current.signature!==signature) throw new Error('Retry the original registration or check the warehouse list before starting a new registration.');
        pending.current??={signature,id:crypto.randomUUID()}; id=pending.current.id;
        setHasPendingRegistration(true);
      }
      await changeWarehouse(client,owner,op,id,page.revision,values);
      if(op==='register'){pending.current=null;setHasPendingRegistration(false);form?.reset();}
      setStatus('Warehouse change confirmed.');refresh();
    }catch(e){setError(e.message);}
    finally{locked.current=false;setBusy(false);}
  }
  function save(event){
    event.preventDefault();
    const form=event.currentTarget, data=new FormData(form), values={};
    const fields=edit?contactFields:[...contactFields,...addressFields,['country_code']];
    for(const [key] of fields)values[key]=String(data.get(key)||'').trim()||null;
    try{values.contact_phone=warehousePhone(values.contact_phone,edit?.country_code||values.country_code);}
    catch(e){setStatus('');setError(e.message);return;}
    if(edit)values.requested_markets=data.getAll('requested_markets');
    submit(edit?'edit':'register',edit?.id,values,form);
  }
  const primary=page?.primary;
  return <section className="space-y-3">
    <h2 className="font-bold">{settings?'Warehouse / Origin':'Registered warehouses'}</h2>
    {page && <p className="text-sm">Primary warehouse · {primary?[primary.warehouse_name,primary.city,names.of(primary.country_code)].join(', '):'None selected'}</p>}
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    {status&&<p role="status">{status}</p>}
    {!page&&!error&&<p role="status">Loading warehouses…</p>}
    {page?.rows.length===0&&<p>No warehouses on this page.</p>}
    {page?.rows.map(row=><article key={row.id} className="border-t py-3 space-y-1 text-sm">
      <h3 className="font-semibold">{row.warehouse_name}</h3>
      <p>{[settings?null:row.address_line_1,settings?null:row.address_line_2,row.city,settings?null:row.state,settings?null:row.postal_code,names.of(row.country_code)].filter(Boolean).join(', ')}</p>
      {!settings&&<><p>{row.contact_name} · {row.contact_phone}</p><p>Requested destinations · {row.requested_markets?.join(', ')||'None'}</p></>}
      <p>{row.is_active?'Active':'Inactive'}</p>
      <div className="flex flex-wrap gap-2">
        {row.is_active&&primary?.id!==row.id&&<button type="button" className={button} disabled={busy} onClick={()=>submit('primary',row.id)}>Set as primary</button>}
        {!settings&&<><button type="button" className={button} disabled={busy} onClick={()=>setEdit(row)}>Edit details</button>
        <button type="button" className={button} disabled={busy} onClick={()=>submit(row.is_active?'deactivate':'activate',row.id)}>{row.is_active?'Deactivate':'Activate'}</button></>}
      </div>
    </article>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy} onClick={refresh}>Refresh</button>
      {offset>0&&<button type="button" className={button} disabled={busy} onClick={()=>movePage(offset-50)}>Previous</button>}
      {page?.rows.length===50&&<button type="button" className={button} disabled={busy} onClick={()=>movePage(offset+50)}>Next</button>}
      {settings&&<Link className={button} href="/vendoradmin/shipping">Manage warehouses</Link>}
    </div>
    {!settings&&<form key={edit?.id||'new'} onSubmit={save} className="rounded-xl border p-4 space-y-3">
      <h2 className="font-bold">{edit?'Edit management details':'Register warehouse'}</h2>
      <fieldset disabled={!page||busy} className="grid gap-3 sm:grid-cols-2">
        {(edit?contactFields:[...contactFields,...addressFields]).map(([key,label,max])=><label key={key}>{label}<input className={control} name={key} defaultValue={edit?.[key]||''} required={!['address_line_2','postal_code','state'].includes(key)} maxLength={max}/></label>)}
        {edit?<><p>Existing dispatch records retain their original contact and address. Register a replacement warehouse for a physical move.</p>
          <fieldset><legend>Requested destination markets</legend><p className="text-xs">Requests require separate fulfillment verification.</p>{destinationMarkets.map(code=><label key={code} className="inline-block mr-3"><input type="checkbox" name="requested_markets" value={code} defaultChecked={edit.requested_markets?.includes(code)}/> {names.of(code)}</label>)}</fieldset>
          <button type="button" className={button} onClick={()=>setEdit(null)}>Cancel editing</button></>:
          <label>Warehouse country<select className={control} name="country_code" defaultValue="PK">{warehouseCountries.map(code=><option key={code} value={code}>{names.of(code)}</option>)}</select></label>}
        <button className={button}>{edit?'Save details':'Register warehouse'}</button>
      </fieldset>
      {!edit&&hasPendingRegistration&&<button type="button" disabled={busy} className={button} onClick={()=>{if(locked.current)return;pending.current=null;setHasPendingRegistration(false);setError('');refresh();}}>Start a new registration after checking the list</button>}
    </form>}
  </section>;
}


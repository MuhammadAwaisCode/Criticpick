'use client';

import {useEffect,useRef,useState} from 'react';
import {
  getDraftVariants,
  saveDraftVariants
} from '@/actions/vendorVariantActions';

export default function VendorVariantEditor({productId}){
  const [rows,setRows]=useState([]);
  const [revision,setRevision]=useState(null);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const lock=useRef(false);

  function accept(result){
    setRows(result.variants);
    setRevision(result.revision);
  }

  useEffect(()=>{
    let active=true;

    getDraftVariants(productId).then(result=>{
      if(!active)return;

      if(result.success){
        accept(result);
      }else{
        setError(result.error);
      }
    }).catch(()=>{
      if(active)setError('Could not load variants.');
    }).finally(()=>{
      if(active)setBusy(false);
    });

    return()=>{active=false;};
  },[productId]);

  async function run(operation){
    if(lock.current)return;

    lock.current=true;
    setBusy(true);
    setError('');
    setMessage('');

    try{
      await operation();
    }catch{
      setError(
        'Operation not confirmed. Reload saved variants.'
      );
    }finally{
      lock.current=false;
      setBusy(false);
    }
  }

  async function reload(){
    if(!window.confirm(
      'Reload saved variants and discard unsaved edits?'
    ))return;

    await run(async()=>{
      const result=await getDraftVariants(productId);

      if(result.success){
        accept(result);
        setMessage('Saved variants loaded.');
      }else{
        setError(result.error);
      }
    });
  }

  async function save(){
    if(revision===null)return;

    await run(async()=>{
      const result=await saveDraftVariants(
        productId,revision,rows
      );

      if(result.success){
        accept(result);
        setMessage('Variant matrix saved and verified.');
      }else{
        setError(result.error);
      }
    });
  }

  const update=(id,key,value)=>{
    setRows(previous=>previous.map(row=>
      row.id===id?{...row,[key]:value}:row
    ));
  };

  const append=()=>{
    if(rows.length>=100)return;

    setRows(previous=>[
      ...previous,
      {
        id:crypto.randomUUID(),
        dimension:'',
        palette:'',
        sku:'',
        stock:'0',
        price:''
      }
    ]);
  };

  return (
    <section className="bg-white border rounded-2xl p-6 space-y-4">
      <h2 className="font-bold">Product Variant Matrix</h2>

      <p className="text-xs text-amber-800">
        Variant quantities are draft stock, not sellable stock.
        Products with variants cannot be published until
        variant checkout is supported.
      </p>

      {error&&(
        <p role="alert" className="text-red-700 text-sm">
          {error}
        </p>
      )}

      {message&&(
        <p role="status" className="text-green-700 text-sm">
          {message}
        </p>
      )}

      <fieldset disabled={busy||revision===null}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th>Dimension / Size</th>
                <th>Color / Palette</th>
                <th>Variant SKU</th>
                <th>Variant Price (PKR)</th>
                <th>Draft Stock</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {rows.map(row=>(
                <tr key={row.id} className="border-b">
                  {['dimension','palette','sku','price','stock'].map(key=>(
                    <td key={key} className="p-1">
                      <input
                        aria-label={key==='price'?'Optional variant price in PKR':key}
                        value={row[key]??''}
                        onChange={event=>update(
                          row.id,key,event.target.value
                        )}
                        maxLength={key==='stock'?10:key==='price'?11:100}
                        inputMode={key==='stock'?'numeric':key==='price'?'decimal':'text'}
                        placeholder={key==='price'?'Main price':undefined}
                        className="w-full min-w-20 border rounded p-2"
                      />
                    </td>
                  ))}

                  <td>
                    <button
                      type="button"
                      className="text-red-700 text-xs"
                      onClick={()=>setRows(previous=>
                        previous.filter(item=>item.id!==row.id)
                      )}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!rows.length&&(
          <p className="text-sm text-gray-500 py-3">
            No variants configured.
          </p>
        )}

        <div className="flex gap-3 mt-4 flex-wrap">
          <button
            type="button"
            disabled={rows.length>=100}
            onClick={append}
            className="border rounded-lg px-3 py-2 text-sm"
          >
            Add variant
          </button>

          <button
            type="button"
            onClick={save}
            className="bg-slate-900 text-white rounded-lg px-4 py-2 text-sm"
          >
            Save variants
          </button>
        </div>
      </fieldset>

      <button
        type="button"
        disabled={busy}
        onClick={reload}
        className="text-xs underline disabled:opacity-50"
      >
        Reload saved variants
      </button>

      {busy&&(
        <p className="text-xs">Processing variants...</p>
      )}
    </section>
  );
}

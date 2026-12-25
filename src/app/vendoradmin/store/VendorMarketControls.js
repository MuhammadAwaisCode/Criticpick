'use client';
import {useEffect,useRef,useState} from 'react';
import {getVendorMarketSettings,changeVendorMarket,changeVendorPrimaryMarket} from '@/actions/vendorMarketSettings';
import {marketOrder} from '@/services/vendor/market-settings.mjs';
const labels={not_requested:'Not requested',requested:'Pending review',approved:'Approved for preparation',rejected:'Rejected',withdrawn:'Withdrawn',suspended:'Suspended'};
const fieldClass='w-full px-3 py-2 border border-slate-200 rounded-xl text-sm outline-none bg-white font-medium disabled:opacity-60';
export default function VendorMarketControls({children,disabled=false}) {
  const [snapshot,setSnapshot]=useState(null);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(true);
  const [reload,setReload]=useState(0);
  const scope=useRef(null);
  const lock=useRef(true);
  useEffect(()=>{
    const token={}; scope.current=token; lock.current=true;
    getVendorMarketSettings().then(result=>{
      if(scope.current!==token)return;
      if(result?.success)setSnapshot(result.settings);
      else setError(result?.error||'Could not load market settings.');
    }).catch(()=>{if(scope.current===token)setError('Could not load market settings.');})
      .finally(()=>{if(scope.current===token){lock.current=false;setBusy(false);}});
    return ()=>{if(scope.current===token)scope.current=null;};
  },[reload]);
  function reloadMarkets() {
    if (lock.current || disabled) return;

    lock.current=true;
    scope.current=null;
    setBusy(true);
    setError('');
    setMessage('');
    setSnapshot(null);
    setReload(n=>n+1);
  }

  async function change(action,successMessage) {
    if(lock.current||disabled||!snapshot||error)return;
    const token=scope.current;
    lock.current=true;setBusy(true);setMessage('');
    try {
      const result=await action();
      if(scope.current!==token)return;
      if(!result?.success){setError(result?.error||'Change not confirmed. Reload before retrying.');return;}
      setSnapshot(result.settings);setMessage(successMessage);
    } catch {if(scope.current===token)setError('Change not confirmed. Reload before retrying.');}
    finally{if(scope.current===token){lock.current=false;setBusy(false);}}
  }
  const blocked=disabled||busy||!!error||!snapshot;
  const markets=snapshot?marketOrder.map(code=>snapshot.markets.find(m=>m.code===code)):[];
  return <>
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
      <div>
        <label htmlFor="primary-market" className="block text-xs font-bold text-slate-700 mb-1">Primary Market</label>
        <select id="primary-market" className={fieldClass} value={snapshot?.primaryMarket||''} disabled={blocked} onChange={e=>{
          const code=e.target.value;
          if(code===snapshot?.primaryMarket)return;
          change(()=>changeVendorPrimaryMarket(code,snapshot.revision),'Primary market and currency saved.');
        }}>
          {!snapshot&&<option value="">{busy?'Loading…':'Unavailable'}</option>}
          {markets.map(m=><option key={m.code} value={m.code} disabled={m.code!=='PK'&&m.state!=='approved'}>{m.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="primary-currency" className="block text-xs font-bold text-slate-700 mb-1">Primary Currency</label>
        <select id="primary-currency" className={fieldClass} value={snapshot?.primaryCurrency||''} disabled>
          <option value={snapshot?.primaryCurrency||''}>{snapshot?.primaryCurrency||(busy?'Loading…':'Unavailable')}</option>
        </select>
        <p className="text-[11px] text-slate-500 mt-1">Derived from primary market; does not change product prices or payouts.</p>
      </div>
      {children}
    </div>
    <div className="pt-4 border-t border-slate-100 space-y-3" aria-busy={busy}>
      <span className="block text-xs font-bold text-slate-900">Available Markets</span>
      <p className="text-xs text-slate-500">Select a market to request access. Requests and primary market changes save immediately. Approval permits listing preparation, not live selling. Pakistan is the default preference, not an automatic approval.</p>
      {error&&<div role="alert" className="text-xs text-red-700 space-y-2"><p>{error}</p><button type="button" disabled={busy||disabled} className="border rounded-lg px-3 py-2" onClick={reloadMarkets}>Reload markets</button></div>}
      {busy&&<p role="status" className="text-xs text-slate-500">Updating market settings…</p>}
      {message&&!error&&<p role="status" className="text-xs text-emerald-700">{message}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
        {markets.map(m=>{
          const checked=['requested','approved'].includes(m.state);
          return <label key={m.code} className={`flex items-start gap-2 p-2.5 rounded-xl border text-xs font-semibold select-none ${checked?'bg-blue-50 border-blue-500 text-blue-700':'bg-slate-50 border-slate-200 text-slate-600'} ${blocked||m.state==='suspended'?'opacity-60 cursor-not-allowed':'cursor-pointer'}`}>
            <input type="checkbox" className="mt-0.5 accent-blue-600 shrink-0" checked={checked} disabled={blocked||m.state==='suspended'} onChange={e=>{
              const request=e.target.checked;
              if(!request&&m.state==='approved'&&!window.confirm('Withdraw approved market access? A new approval will be needed to restore it.'))return;
              change(()=>changeVendorMarket(m.code,m.state,request),request?'Market request saved. Check its review status below.':'Market access withdrawn.');
            }}/>
            <span>{m.name}<span className="block font-normal text-[11px] mt-1">{labels[m.state]}</span>{!m.commerceEnabled&&<span className="block font-normal text-[10px] mt-1">Commerce locked</span>}</span>
          </label>;
        })}
      </div>
    </div>
  </>;
}

'use client';
import { useEffect,useState } from 'react';
import { fetchCustomerWallet } from '@/actions/customerActions';

const amount=n=>`PKR ${Math.floor(n/100).toLocaleString('en-PK')}.${String(n%100).padStart(2,'0')}`;
const date=v=>v?new Date(v).toLocaleString('en-PK',{timeZone:'Asia/Karachi'}):'Not recorded';
export default function CustomerWallet(){
 const [cursors,setCursors]=useState([null]),[revision,setRevision]=useState(0),[result,setResult]=useState(null);
 const cursor=cursors[cursors.length-1];
 useEffect(()=>{let active=true;(async()=>{try{
  const response=await fetchCustomerWallet(cursor);
  if(active)setResult({cursor,revision,response});
 }catch{if(active)setResult({cursor,revision,response:{success:false,error:'Wallet records could not be verified.'}});}})();return()=>{active=false;};},[cursor,revision]);
 const current=result?.cursor===cursor&&result?.revision===revision;
 const data=current&&result.response.success?result.response.statement:null;
 return <section className="space-y-4"><header className="flex flex-wrap justify-between items-center gap-3"><div><h2 className="text-lg font-bold">Criticpick Wallet</h2><p className="text-sm text-slate-500">Recorded cashback, not a withdrawal account.</p></div><button type="button" disabled={!current} onClick={()=>setRevision(n=>n+1)} className="border rounded-lg px-4 py-2 text-sm disabled:opacity-50">Refresh</button></header>
 {!current&&<p role="status">Loading wallet records…</p>}
 {current&&!data&&<p role="alert" className="text-sm text-slate-600">{result.response.error}</p>}
 {data&&<><div className="grid sm:grid-cols-3 gap-3">{[['Available','available'],['Pending cashback','pending'],['Total used','used']].map(([label,key])=><div key={key} className="bg-white rounded-xl border p-4"><p className="text-sm text-slate-500">{label}</p><p className="text-xl font-bold break-all">{amount(data.totals[key])}</p>{key==='available'&&data.nextExpiryAt&&<p className="text-xs text-red-700">Next expiry: {date(data.nextExpiryAt)} PKT</p>}</div>)}</div>
 <p className="text-sm text-slate-600">Held: {amount(data.totals.held)} · Expired: {amount(data.totals.expired)} · Reversed: {amount(data.totals.reversed)}</p>
 <p className="text-xs text-slate-500">As of {date(data.asOf)} PKT. Checkout redemption is not enabled.</p>
 <div className="bg-white rounded-xl border overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{['Order','Recorded','Earned','Remaining','Used / expired / reversed','Status','Expiry'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{data.rows.length===0?<tr><td colSpan={7} className="p-4">{cursor===null?'No cashback records.':'No further records.'}</td></tr>:data.rows.map(row=><tr key={row.id} className="border-t"><td className="p-3 break-all">{row.orderId}</td><td className="p-3">{date(row.createdAt)}</td><td className="p-3">{amount(row.earned)}</td><td className="p-3">{amount(row.remaining)}</td><td className="p-3">{amount(row.used)} / {amount(row.expired)} / {amount(row.reversed)}</td><td className="p-3 capitalize">{row.status}</td><td className="p-3">{date(row.expiresAt)}</td></tr>)}</tbody></table></div>
 <div className="flex items-center gap-3"><button type="button" disabled={cursors.length===1} onClick={()=>setCursors(c=>c.slice(0,-1))} className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50">Previous</button><span className="text-sm">Page {cursors.length}</span><button type="button" disabled={!data.next} onClick={()=>setCursors(c=>[...c,data.next])} className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50">Next</button></div></>}
 </section>;
}
